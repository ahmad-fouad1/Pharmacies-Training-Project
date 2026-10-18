import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import { api } from '../../services/api/client';
import logo from '../../assets/pharmacy-logo.png';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api.forgotPassword(email.trim());
      setMessage(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request a password reset.');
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
            Forgot your password<span className="title-period">?</span>
          </h1>
          <p className="auth-intro">
            Enter your email and we’ll send a password reset link if an active account
            exists.
          </p>

          {message && (
            <div className="auth-success" role="status">
              <Icon name="check" />
              <span>{message}</span>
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
              <label htmlFor="reset-email">Email address</label>
              <div className="input-wrap">
                <Icon name="mail" />
                <input
                  id="reset-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@pharmacy.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>
            </div>

            <button className="auth-submit" type="submit" disabled={busy}>
              {busy ? 'Sending…' : 'Send reset link'} <Icon name="arrow" />
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
