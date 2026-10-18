import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import { api } from '../../services/api/client';
import logo from '../../assets/pharmacy-logo.png';

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !token) return;
    setBusy(true);
    setError('');
    try {
      await api.resetPassword({ token, password, confirmPassword });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset the password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="auth-card">
          <Link className="auth-back" to="/login">
            <Icon name="arrow" /> Back to sign in
          </Link>

          <div className="auth-brand">
            <img className="auth-logo" src={logo} alt="صيدليات الأسرة pharmacy logo" />
            <div className="auth-brand-copy">
              <strong>Pharmacy Learning Portal</strong>
              <span>ACCOUNT RECOVERY</span>
            </div>
          </div>

          <div className="auth-eyebrow">
            <span className="eyebrow-line" /> RESET YOUR PASSWORD
          </div>
          <h1>
            {done ? 'Password updated' : 'Choose a new password'}
            <span className="title-period">.</span>
          </h1>

          {done ? (
            <>
              <p className="auth-intro">
                Your password has been reset successfully. Sign in with your new password.
              </p>
              <button
                className="auth-submit auth-single-action"
                type="button"
                onClick={() => navigate('/login')}
              >
                Sign in <Icon name="arrow" />
              </button>
            </>
          ) : (
            <>
              <p className="auth-intro">
                Create a new password for your training account.
              </p>

              {!token && (
                <div className="auth-error" role="alert">
                  <Icon name="close" />
                  <span>Reset token is missing from the URL. Use the link from your email.</span>
                </div>
              )}
              {error && (
                <div className="auth-error" role="alert">
                  <Icon name="close" />
                  <span>{error}</span>
                </div>
              )}

              <form className="auth-form" onSubmit={submit}>
                <div className="form-field">
                  <label htmlFor="new-password">New password</label>
                  <div className="input-wrap">
                    <Icon name="lock" />
                    <input
                      id="new-password"
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      placeholder="At least 8 characters"
                      minLength={8}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="form-field">
                  <label htmlFor="confirm-password">Confirm password</label>
                  <div className="input-wrap">
                    <Icon name="lock" />
                    <input
                      id="confirm-password"
                      name="confirmPassword"
                      type="password"
                      autoComplete="new-password"
                      placeholder="Repeat your new password"
                      minLength={8}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                    />
                  </div>
                </div>

                <button className="auth-submit" type="submit" disabled={!token || busy}>
                  {busy ? 'Resetting…' : 'Reset password'} <Icon name="arrow" />
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
