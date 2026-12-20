import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, useAuth } from '../src/contexts/AuthContext';
import { AUTH_UNAUTHORIZED_EVENT } from '../src/lib/events';
import {
  ApiError,
  TOKEN_KEY,
  api,
  clearToken,
  getToken,
  normalizeLoginIdentifier,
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

describe('normalizeLoginIdentifier', () => {
  it('handles plain phone numbers', () => {
    expect(normalizeLoginIdentifier('01012345678')).toEqual({ phone: '01012345678' });
  });

  it('strips spaces, dashes, and parentheses from phones', () => {
    expect(normalizeLoginIdentifier(' 010-1234 5678 ')).toEqual({ phone: '01012345678' });
    expect(normalizeLoginIdentifier('(010) 1234-5678')).toEqual({ phone: '01012345678' });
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
