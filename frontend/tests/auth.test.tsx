import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, useAuth } from '../src/contexts/AuthContext';
import { AUTH_UNAUTHORIZED_EVENT } from '../src/lib/events';
import CreateAccountPage from '../src/pages/auth/CreateAccountPage';
import ForgotPasswordPage from '../src/pages/auth/ForgotPasswordPage';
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
  it('handles plain phone numbers, emails, and arbitrary text identifiers', () => {
    expect(normalizeLoginIdentifier('01012345678')).toEqual({ identifier: '01012345678' });
    expect(normalizeLoginIdentifier('010123456789')).toEqual({ identifier: '010123456789' });
    expect(normalizeLoginIdentifier('ahmed_user')).toEqual({ identifier: 'ahmed_user' });
    expect(normalizeLoginIdentifier('  Admin@Pharmacy.COM ')).toEqual({
      identifier: 'Admin@Pharmacy.COM',
    });
  });

  it('strips invisible WhatsApp/Contacts BiDi marks and converts Arabic-Indic/Persian digits', () => {
    expect(normalizeLoginIdentifier('\u202A01012345678\u202C')).toEqual({
      identifier: '01012345678',
    });
    expect(normalizeLoginIdentifier('\u200E+20 101 234 5678\u200F')).toEqual({
      identifier: '+20 101 234 5678',
    });
    expect(normalizeLoginIdentifier('\u2066admin@pharmacy.com\u2069')).toEqual({
      identifier: 'admin@pharmacy.com',
    });
    expect(normalizeLoginIdentifier('٠١٠١٢٣٤٥٦٧٨')).toEqual({ identifier: '01012345678' });
    expect(normalizeLoginIdentifier('۰۱۰۱۲۳۴۵۶۷۸')).toEqual({ identifier: '01012345678' });
  });

  it('cleans signup identifier input without forcing 11-digit Egyptian phone rewriting', () => {
    expect(normalizeEgyptianPhoneInput('٠١٠١٢٣٤٥٦٧٨')).toBe('01012345678');
    expect(normalizeEgyptianPhoneInput('\u202A+20 101 234 5678\u202C')).toBe('+20 101 234 5678');
    expect(normalizeEgyptianPhoneInput('010123456789')).toBe('010123456789');
    expect(normalizeEgyptianPhoneInput('sara.test@pharmacy.com')).toBe('sara.test@pharmacy.com');
    expect(normalizeEgyptianPhoneInput('  ahmed_user  ')).toBe('ahmed_user');
  });

  it('canonicalizes password input across BiDi marks, outer whitespace, and Arabic-Indic digits', () => {
    expect(normalizePasswordInput(' \u200EPass١٢٣٤\u200E ')).toBe('Pass1234');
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

  it('does not attach stale Authorization header to public signup or reference endpoints', async () => {
    setToken('stale-jwt');
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ branches: [], jobs: [], message: 'ok' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock;

    await api.listBranches();
    await api.listJobs();
    await api.register({
      name: 'Ali',
      phone: '01012345678',
      gender: 'MALE',
      branchId: 'b1',
      jobId: 'j1',
      password: 'Password123',
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    }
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
        identifier?: string;
        password?: string;
      };
      if (body.identifier === '01012345678' && body.password === 'MyPass123') {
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

  it('preserves native browser-autofilled credentials on SignInPage across re-renders (showPassword toggle / editing identifier)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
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
      ),
    );
    globalThis.fetch = fetchMock;

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<SignInPage />} />
            <Route path="/me" element={<div>student-portal</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    const form = document.querySelector('form.auth-form') as HTMLFormElement;
    const idInput = form.elements.namedItem('identifier') as HTMLInputElement;
    const pwInput = form.elements.namedItem('password') as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      idInput,
      '01012345678',
    );
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      pwInput,
      'MyPass123',
    );

    // Toggling password visibility triggers a React re-render before submit.
    fireEvent.click(screen.getByLabelText('إظهار كلمة المرور'));
    expect(idInput.value).toBe('01012345678');
    expect(pwInput.value).toBe('MyPass123');

    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText('student-portal')).toBeInTheDocument();
    });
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
    fireEvent.change(screen.getByLabelText('رقم الهاتف أو البريد الإلكتروني'), {
      target: { value: '٠١٠١٢٣٤٥٦٧٨' },
    });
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

  it.each([
    { typed: 'sara.test@pharmacy.com', expected: 'sara.test@pharmacy.com' },
    { typed: '010123456789', expected: '010123456789' },
    { typed: 'ahmed_user', expected: 'ahmed_user' },
    { typed: '+2001088889999', expected: '+2001088889999' },
  ])(
    'accepts arbitrary text/email/phone identifier $typed without 11-digit restriction',
    async ({ typed, expected }) => {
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

      fireEvent.change(screen.getByLabelText('الاسم بالكامل'), { target: { value: 'سارة علي' } });
      const phoneInput = screen.getByLabelText('رقم الهاتف أو البريد الإلكتروني') as HTMLInputElement;
      fireEvent.change(phoneInput, { target: { value: typed } });
      expect(phoneInput.value).toBe(typed);

      fireEvent.change(screen.getByLabelText('النوع'), { target: { value: 'FEMALE' } });
      fireEvent.change(screen.getByLabelText('الوظيفة'), { target: { value: 'j1' } });
      fireEvent.change(screen.getByLabelText('الفرع'), { target: { value: 'b1' } });
      fireEvent.change(screen.getByLabelText('كلمة المرور'), { target: { value: 'Pass1234' } });
      fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), {
        target: { value: 'Pass1234' },
      });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.submit(document.querySelector('form.create-form')!);

      await waitFor(() => {
        expect(screen.getByText(/تم إنشاء الطلب/)).toBeInTheDocument();
      });

      const registerCall = fetchMock.mock.calls.find(([url]) =>
        (url as string).endsWith('/users'),
      ) as [string, RequestInit];
      expect(JSON.parse(registerCall[1].body as string)).toMatchObject({
        phone: expected,
      });
    },
  );

  it('submits native browser-autofilled DOM values on CreateAccountPage without React onChange', async () => {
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

    const form = document.querySelector('form.create-form') as HTMLFormElement;
    const setInputValue = (el: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    };
    const setSelectValue = (el: HTMLSelectElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    };

    setInputValue(form.elements.namedItem('name') as HTMLInputElement, 'منى حسن');
    setInputValue(form.elements.namedItem('phone') as HTMLInputElement, '01077778888');
    setSelectValue(form.elements.namedItem('gender') as HTMLSelectElement, 'FEMALE');
    setSelectValue(form.elements.namedItem('job') as HTMLSelectElement, 'j1');
    setSelectValue(form.elements.namedItem('branch') as HTMLSelectElement, 'b1');
    setInputValue(form.elements.namedItem('password') as HTMLInputElement, 'Pass1234');
    setInputValue(form.elements.namedItem('confirmPassword') as HTMLInputElement, 'Pass1234');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText(/تم إنشاء الطلب/)).toBeInTheDocument();
    });

    const registerCall = fetchMock.mock.calls.find(([url]) =>
      (url as string).endsWith('/users'),
    ) as [string, RequestInit];
    expect(JSON.parse(registerCall[1].body as string)).toEqual({
      name: 'منى حسن',
      phone: '01077778888',
      gender: 'FEMALE',
      branchId: 'b1',
      jobId: 'j1',
      password: 'Pass1234',
    });
  });

  it('preserves native browser-autofilled values on CreateAccountPage across re-renders (directory load & single-field edits)', async () => {
    let resolveBranches!: (res: Response) => void;
    let resolveJobs!: (res: Response) => void;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/reference-data/branches')) {
        return new Promise<Response>((resolve) => {
          resolveBranches = resolve;
        });
      }
      if (url.endsWith('/reference-data/jobs')) {
        return new Promise<Response>((resolve) => {
          resolveJobs = resolve;
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify({ message: 'ok' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    globalThis.fetch = fetchMock;

    render(
      <MemoryRouter initialEntries={['/create-account']}>
        <CreateAccountPage />
      </MemoryRouter>,
    );

    const form = document.querySelector('form.create-form') as HTMLFormElement;
    const setInputValue = (el: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    };
    const setSelectValue = (el: HTMLSelectElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
    };

    // Browser autofills credentials before reference directories finish loading.
    setInputValue(form.elements.namedItem('name') as HTMLInputElement, 'سلمى أحمد');
    setInputValue(form.elements.namedItem('phone') as HTMLInputElement, '01077778888');
    setInputValue(form.elements.namedItem('password') as HTMLInputElement, 'Pass1234');
    setInputValue(form.elements.namedItem('confirmPassword') as HTMLInputElement, 'Pass1234');

    resolveBranches(
      new Response(JSON.stringify({ branches: [{ id: 'b1', name: 'الادارة' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    resolveJobs(
      new Response(JSON.stringify({ jobs: [{ id: 'j1', name: 'Pharmacist' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await waitFor(() => {
      expect(screen.getByLabelText('الفرع')).not.toBeDisabled();
    });

    // Selecting remaining dropdowns (or autofilling them + editing one field) must not wipe earlier autofilled fields.
    setSelectValue(form.elements.namedItem('gender') as HTMLSelectElement, 'FEMALE');
    setSelectValue(form.elements.namedItem('job') as HTMLSelectElement, 'j1');
    setSelectValue(form.elements.namedItem('branch') as HTMLSelectElement, 'b1');
    fireEvent.change(screen.getByLabelText('الاسم بالكامل'), {
      target: { value: 'سلمى أحمد علي' },
    });

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByText(/تم إنشاء الطلب/)).toBeInTheDocument();
    });

    const registerCall = fetchMock.mock.calls.find(([url]) =>
      (url as string).endsWith('/users'),
    ) as [string, RequestInit];
    expect(JSON.parse(registerCall[1].body as string)).toEqual({
      name: 'سلمى أحمد علي',
      phone: '01077778888',
      gender: 'FEMALE',
      branchId: 'b1',
      jobId: 'j1',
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

describe('ForgotPasswordPage direct reset and admin email fallback', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearToken();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearToken();
  });

  it('submits direct reset with normalized identifier and canonical password without attaching stale Authorization header', async () => {
    setToken('stale-jwt');
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'Password has been reset successfully.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock;

    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('البريد الإلكتروني أو رقم الهاتف'), {
      target: { value: '٠١٠١٢٣٤٥٦٧٨' },
    });
    fireEvent.change(screen.getByLabelText('كلمة المرور الجديدة'), {
      target: { value: 'Pass١٢٣٤' },
    });
    fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), {
      target: { value: 'Pass1234' },
    });
    fireEvent.submit(document.querySelector('form.auth-form')!);

    await waitFor(() => {
      expect(screen.getByText(/تم تحديث كلمة المرور/)).toBeInTheDocument();
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith('/auth/direct-reset-password')).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(JSON.parse(init.body as string)).toEqual({
      identifier: '01012345678',
      password: 'Pass1234',
      confirmPassword: 'Pass1234',
    });
  });

  it('rejects mismatched passwords client-side without calling fetch', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('البريد الإلكتروني أو رقم الهاتف'), {
      target: { value: '01012345678' },
    });
    fireEvent.change(screen.getByLabelText('كلمة المرور الجديدة'), {
      target: { value: 'Pass1234' },
    });
    fireEvent.change(screen.getByLabelText('تأكيد كلمة المرور'), {
      target: { value: 'Pass9999' },
    });
    fireEvent.submit(document.querySelector('form.auth-form')!);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('كلمتا المرور غير متطابقتين.');
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('switches to admin email mode and submits POST /auth/forgot-password', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ message: 'sent' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    globalThis.fetch = fetchMock;

    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <ForgotPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'إعادة التعيين عبر البريد الإلكتروني' }));
    fireEvent.change(screen.getByLabelText('البريد الإلكتروني'), {
      target: { value: 'admin@pharmacy.com' },
    });
    fireEvent.submit(document.querySelector('form.auth-form')!);

    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument();
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.endsWith('/auth/forgot-password')).toBe(true);
    expect(JSON.parse(init.body as string)).toEqual({ email: 'admin@pharmacy.com' });
  });
});
