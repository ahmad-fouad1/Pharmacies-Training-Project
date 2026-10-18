import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import { useAuth } from '../../contexts/AuthContext';
import logo from '../../assets/pharmacy-logo.png';

export default function SignInPage() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!loading && user) {
    return <Navigate to={user.role === 'ADMIN' ? '/dashboard' : '/me'} replace />;
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || loading) return;
    setBusy(true);
    setError('');
    try {
      const signedIn = await login(identifier.trim(), password);
      navigate(signedIn.role === 'ADMIN' ? '/dashboard' : '/me', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="auth-card auth-center">
          <img className="auth-logo auth-logo-signin" src={logo} alt="صيدليات الأسرة pharmacy logo" />

          <div className="auth-eyebrow">
            <span className="eyebrow-line" /> WELCOME BACK
          </div>
          <h1>
            Ready to learn something new<span className="title-period">?</span>
          </h1>
          <p className="auth-intro">Sign in to continue your learning journey.</p>

          {error && (
            <div className="auth-error" role="alert">
              <Icon name="close" />
              <span>{error}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={submit}>
            <div className="form-field">
              <label htmlFor="identifier">Email or phone number</label>
              <div className="input-wrap">
                <Icon name="user" />
                <input
                  id="identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  placeholder="you@pharmacy.com or 01012345678"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <div className="auth-label-row">
                <label htmlFor="password">Password</label>
                <Link className="auth-link" to="/forgot-password">
                  Forgot password?
                </Link>
              </div>
              <div className="input-wrap has-eye">
                <Icon name="lock" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <button
                  className="auth-eye"
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  <Icon name="eye" />
                </button>
              </div>
            </div>

            <button className="auth-submit" type="submit" disabled={busy || loading}>
              {busy ? 'Signing in…' : 'Sign in'} <Icon name="arrow" />
            </button>
          </form>

          <p className="auth-alt">
            Are you a new employee?{' '}
            <Link className="auth-link" to="/create-account">
              Create an account
            </Link>
          </p>

          <p className="auth-footnote">
            By continuing, you confirm that the information you provide is accurate.
          </p>
        </div>
      </section>
    </main>
  );
}
