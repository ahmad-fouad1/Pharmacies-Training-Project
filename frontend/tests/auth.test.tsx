import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, useAuth } from '../src/contexts/AuthContext';
import { AUTH_UNAUTHORIZED_EVENT } from '../src/lib/events';
import CreateAccountPage from '../src/pages/auth/CreateAccountPage';
import SignInPage from '../src/pages/auth/SignInPage';
import {
  ApiError,
  TOKEN_KEY,
  api,
  clearToken,
  getToken,
  normalizeEgyptianPhoneInput,
  normalizeLoginIdentifier,
  normalizePasswordInput,
  setToken,
} from '../src/services/api/client';
import { arabicMessageForCode } from '../src/services/api/errorMessages.ar';

vi.mock('../src/services/notifications', () => ({
  initializePushNotifications: vi.fn().mockResolvedValue(undefined),
  unregisterPushNotifications: vi.fn(),
}));

function AuthProbe() {
  const { user, loading } = useAuth();
  if (loading) return <div>loading</div>;
  return <div>{user ? `user:${user.name}` : 'signed-out'}</div>;
}

describe('normalizeLoginIdentifier & input canonicalization', () => {
  it('handles plain phone numbers', () => {
    expect(normalizeLoginIdentifier('01012345678')).toEqual({ phone: '01012345678' });
  });

  it('strips spaces, dashes, and parentheses from phones', () => {
    expect(normalizeLoginIdentifier(' 010-1234 5678 ')).toEqual({ phone: '01012345678' });
    expect(normalizeLoginIdentifier('(010) 1234-5678')).toEqual({ phone: '01012345678' });
  });

  it('strips invisible WhatsApp/Contacts BiDi marks so phones are not misclassified as emails', () => {
    expect(normalizeLoginIdentifier('\u202A01012345678\u202C')).toEqual({
      phone: '01012345678',
    });
    expect(normalizeLoginIdentifier('\u200E+20 101 234 5678\u200F')).toEqual({
      phone: '01012345678',
    });
    expect(normalizeLoginIdentifier('\u2066admin@pharmacy.com\u2069')).toEqual({
      email: 'admin@pharmacy.com',
    });
  });

  it('normalizes Egyptian country code prefixes', () => {
    expect(normalizeLoginIdentifier('+201012345678')).toEqual({ phone: '01012345678' });
    expect(normalizeLoginIdentifier('0020 101 234 5678')).toEqual({ phone: '01012345678' });
    expect(normalizeLoginIdentifier('+20 01012345678')).toEqual({ phone: '01012345678' });
  });

  it('converts Arabic-Indic and Persian digits', () => {
    expect(normalizeLoginIdentifier('٠١٠١٢٣٤٥٦٧٨')).toEqual({ phone: '01012345678' });
    expect(normalizeLoginIdentifier('۰۱۰۱۲۳۴۵۶۷۸')).toEqual({ phone: '01012345678' });
  });

  it('normalizes signup phone input across Arabic digits, BiDi marks, and +20 prefixes', () => {
    expect(normalizeEgyptianPhoneInput('٠١٠١٢٣٤٥٦٧٨')).toBe('01012345678');
    expect(normalizeEgyptianPhoneInput('\u202A+20 101 234 5678\u202C')).toBe('01012345678');
    expect(normalizeEgyptianPhoneInput('00201012345678')).toBe('01012345678');
  });

  it('canonicalizes password input across BiDi marks, outer whitespace, and Arabic-Indic digits', () => {
    expect(normalizePasswordInput(' \u200EPass١٢٣٤\u200E ')).toBe('Pass1234');
  });

  it('lowercases email addresses', () => {
    expect(normalizeLoginIdentifier('  Admin@Pharmacy.COM ')).toEqual({
      email: 'admin@pharmacy.com',
    });
  });
});

describe('API client auth error handling', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearToken();
  });

  it('maps plain-text 429 responses to RATE_LIMITED Arabic message', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response('Too many requests, please try again later.', {
        status: 429,
        headers: { 'Content-Type': 'text/plain' },
      }),
    );

    await expect(api.login('01012345678', 'secret123')).rejects.toMatchObject({
      name: 'ApiError',
      status: 429,
      code: 'RATE_LIMITED',
      message: arabicMessageForCode('RATE_LIMITED'),
    });
  });

  it('clears token and dispatches AUTH_UNAUTHORIZED_EVENT on 401 for protected calls', async () => {
    setToken('expired-jwt');
    const handler = vi.fn();
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handler);

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(api.me()).rejects.toBeInstanceOf(ApiError);
    expect(getToken()).toBe('');
    expect(handler).toHaveBeenCalledTimes(1);

    window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handler);
  });

  it('does NOT wipe a newly minted token when a stale pre-login request finishes with 401', async () => {
    setToken('old-jwt');
    const handler = vi.fn();
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, handler);

    let resolveStale!: (value: Response) => void;
    globalThis.fetch = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveStale = resolve;
        }),
    );

    const staleCall = api.me();
    // User logs in and stores a brand-new token while staleCall is still in flight
    setToken('fresh-jwt');

    resolveStale(
      new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Old session' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(staleCall).rejects.toBeInstanceOf(ApiError);
    expect(getToken()).toBe('fresh-jwt');
    expect(handler).not.toHaveBeenCalled();

    window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, handler);
  });

  it('does not attach stale Authorization header to /auth/login', async () => {
    setToken('stale-jwt');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'new-jwt',
          tokenType: 'Bearer',
          expiresIn: '1d',
          user: { id: '1', name: 'Ali', role: 'STUDENT', status: 'ACTIVE' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchMock;

    await api.login('01012345678', 'password123');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });
});

describe('SignInPage DOM autofill sync & repeated sign-in lifecycle', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearToken();
  });

  it('submits native browser-autofilled DOM values and supports repeated login -> logout -> login', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse((init?.body as string) ?? '{}') as {
        phone?: string;
        password?: string;
      };
      if (body.phone === '01012345678' && body.password === 'MyPass123') {
        return new Response(
          JSON.stringify({
            accessToken: 'jwt-token',
            tokenType: 'Bearer',
            expiresIn: '1d',
            user: {
              id: 'u1',
              name: 'Sara',
              phone: '01012345678',
              email: null,
              gender: 'FEMALE',
              role: 'STUDENT',
              status: 'ACTIVE',
              branchId: 'b1',
              jobId: 'j1',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    });
    globalThis.fetch = fetchMock;

    function StudentPortalStub() {
      const { user, logout } = useAuth();
      return (
        <div>
          <span>portal:{user?.name}</span>
          <button type="button" onClick={logout}>
            sign-out
          </button>
        </div>
      );
    }

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<SignInPage />} />
            <Route path="/me" element={<StudentPortalStub />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    // Login #1: typed normally
    fireEvent.change(screen.getByLabelText('البريد الإلكتروني أو رقم الهاتف'), {
      target: { value: '01012345678' },
    });
    fireEvent.change(screen.getByLabelText('كلمة المرور'), {
      target: { value: 'MyPass123' },
    });
    fireEvent.submit(document.querySelector('form.auth-form')!);

    await waitFor(() => {
      expect(screen.getByText('portal:Sara')).toBeInTheDocument();
    });

    // Sign out and return to /login
    fireEvent.click(screen.getByText('sign-out'));
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<SignInPage />} />
            <Route path="/me" element={<StudentPortalStub />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    // Login #2: simulate native browser autofill mutating DOM input values directly
    // without dispatching React synthetic change events.
    const forms = document.querySelectorAll('form.auth-form');
    const secondForm = forms[forms.length - 1] as HTMLFormElement;
    const idInput = secondForm.elements.namedItem('identifier') as HTMLInputElement;
    const pwInput = secondForm.elements.namedItem('password') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      idInput,
      '01012345678',
    );
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      pwInput,
      'MyPass123',
    );

    fireEvent.submit(secondForm);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(getToken()).toBe('jwt-token');
  });
});

describe('CreateAccountPage password confirmation & canonical registration', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('requires matching password confirmation and sends canonical ASCII digits', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/reference-data/branches')) {
        return new Response(JSON.stringify({ branches: [{ id: 'b1', name: 'الادارة' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/reference-data/jobs')) {
        return new Response(JSON.stringify({ jobs: [{ id: 'j1', name: 'Pharmacist' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ message: 'ok' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    globalThis.fetch = fetchMock;

    render(
      <MemoryRouter initialEntries={['/create-account']}>
        <CreateAccountPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText('الفرع')).not.toBeDisabled();
    });

    fireEvent.change(screen.getByLabelText('الاسم بالكامل'), { target: { value: 'أحمد محمد' } });
    fireEvent.change(screen.getByLabelText('رقم الهاتف'), { target: { value: '٠١٠١٢٣٤٥٦٧٨' } });
    fireEvent.change(screen.getByLabelText('النوع'), { target: { value: 'MALE' } });
    fireEvent.change(screen.getByLabelText('الوظيفة'), { target: { value: 'j1' } });
    fireEvent.change(screen.getByLabelText('الفرع'), { target: { value: 'b1' } });
    fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'Pass١٢٣٤' } });
    fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), {
      target: { value: 'Pass9999' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.submit(document.querySelector('form.create-form')!);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('كلمتا المرور غير متطابقتين.');
    });

    // Now match confirmation using ASCII digits while password used Arabic-Indic digits
    fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), {
      target: { value: 'Pass1234' },
    });
    fireEvent.submit(document.querySelector('form.create-form')!);

    await waitFor(() => {
      expect(screen.getByText(/تم إنشاء الطلب/)).toBeInTheDocument();
    });

    const registerCall = fetchMock.mock.calls.find(([url]) =>
      (url as string).endsWith('/users'),
    ) as [string, RequestInit];
    expect(JSON.parse(registerCall[1].body as string)).toMatchObject({
      phone: '01012345678',
      password: 'Pass1234',
    });
  });
});

describe('AuthProvider session resilience', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearToken();
  });

  it('keeps stored token when /auth/me fails with a transient network error', async () => {
    setToken('valid-token');
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('signed-out')).toBeInTheDocument();
    });
    expect(getToken()).toBe('valid-token');
  });

  it('clears user state when another tab removes the token via storage event', async () => {
    setToken('valid-token');
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          user: {
            id: 'u1',
            name: 'Sara',
            phone: '01012345678',
            email: null,
            gender: 'FEMALE',
            role: 'STUDENT',
            status: 'ACTIVE',
            branchId: 'b1',
            jobId: 'j1',
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('user:Sara')).toBeInTheDocument();
    });

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: TOKEN_KEY, oldValue: 'valid-token', newValue: null }),
      );
    });

    await waitFor(() => {
      expect(screen.getByText('signed-out')).toBeInTheDocument();
    });
  });
});
