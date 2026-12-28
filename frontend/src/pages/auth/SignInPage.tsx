import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import { useAuth } from '../../contexts/AuthContext';
import logo from '../../assets/pharmacy-logo.jpeg';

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

    // Browser autofill and mobile password managers can populate DOM inputs
    // without dispatching a synthetic event React tracks; prefer any non-empty
    // DOM value that diverged from React state so saved credentials submit cleanly.
    const formData = new FormData(event.currentTarget);
    const domIdentifier =
      typeof formData.get('identifier') === 'string'
        ? (formData.get('identifier') as string)
        : '';
    const domPassword =
      typeof formData.get('password') === 'string'
        ? (formData.get('password') as string)
        : '';
    const effectiveIdentifier =
      domIdentifier && domIdentifier !== identifier ? domIdentifier : identifier;
    const effectivePassword =
      domPassword && domPassword !== password ? domPassword : password;

    if (effectiveIdentifier !== identifier) setIdentifier(effectiveIdentifier);
    if (effectivePassword !== password) setPassword(effectivePassword);

    setBusy(true);
    setError('');
    try {
      const signedIn = await login(effectiveIdentifier.trim(), effectivePassword);
      navigate(signedIn.role === 'ADMIN' ? '/dashboard' : '/me', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع، حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="auth-card auth-center">
          <img className="auth-logo auth-logo-signin" src={logo} alt="شعار صيدليات الأسرة" />

          <div className="auth-eyebrow">
            <span className="eyebrow-line" /> أهلًا بعودتك
          </div>
          <h1>
            مستعد لتعلُّم شيء جديد<span className="title-period">؟</span>
          </h1>
          <p className="auth-intro">سجّل الدخول لمواصلة رحلتك التعليمية.</p>

          {error && (
            <div className="auth-error" role="alert">
              <Icon name="close" />
              <span>{error}</span>
            </div>
          )}

          <form className="auth-form" onSubmit={submit}>
            <div className="form-field">
              <label htmlFor="identifier">البريد الإلكتروني أو رقم الهاتف</label>
              <div className="input-wrap">
                <Icon name="user" />
                <input
                  id="identifier"
                  name="identifier"
                  type="text"
                  dir="auto"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="you@pharmacy.com أو 01012345678"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <div className="auth-label-row">
                <label htmlFor="password">كلمة المرور</label>
                <Link className="auth-link" to="/forgot-password">
                  نسيت كلمة المرور؟
                </Link>
              </div>
              <div className="input-wrap has-eye">
                <Icon name="lock" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  dir={password ? 'ltr' : undefined}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="أدخل كلمة المرور"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <button
                  className="auth-eye"
                  type="button"
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  <Icon name="eye" />
                </button>
              </div>
            </div>

            <button className="auth-submit" type="submit" disabled={busy || loading}>
              {busy ? 'جارٍ تسجيل الدخول…' : 'تسجيل الدخول'} <Icon name="arrow" />
            </button>
          </form>

          <p className="auth-alt">
            هل أنت موظف جديد؟{' '}
            <Link className="auth-link" to="/create-account">
              إنشاء حساب
            </Link>
          </p>

          <p className="auth-footnote">
            بالمتابعة، أنت تؤكد أن المعلومات التي تُدخلها صحيحة.
          </p>
        </div>
      </section>
    </main>
  );
}
