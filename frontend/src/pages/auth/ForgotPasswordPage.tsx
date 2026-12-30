import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import { api, normalizePasswordInput } from '../../services/api/client';
import logo from '../../assets/pharmacy-logo.jpeg';

type ResetMode = 'direct' | 'admin-email';

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<ResetMode>('direct');

  // Direct reset state (non-admin users)
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [done, setDone] = useState(false);

  // Admin email reset state
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const switchMode = (nextMode: ResetMode) => {
    setMode(nextMode);
    setError('');
    setMessage('');
    setDone(false);
  };

  const submitDirectReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      setError('أدخل البريد الإلكتروني أو رقم الهاتف.');
      return;
    }

    const normalizedPassword = normalizePasswordInput(password);
    const normalizedConfirm = normalizePasswordInput(confirmPassword);
    if (normalizedPassword.length < 8 || normalizedPassword.length > 128) {
      setError('يجب ألا تقل كلمة المرور عن 8 أحرف.');
      return;
    }
    if (normalizedPassword !== normalizedConfirm) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await api.directResetPassword({
        identifier: trimmedIdentifier,
        password: normalizedPassword,
        confirmPassword: normalizedConfirm,
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع، حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  const submitAdminEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.forgotPassword(email.trim());
      setMessage('إذا كان هناك حساب نشط بهذا البريد الإلكتروني، فستصلك رسالة تحتوي على رابط إعادة تعيين كلمة المرور.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع، حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="auth-card">
          <Link className="auth-back" to="/login">
            <Icon name="arrow" /> رجوع إلى تسجيل الدخول
          </Link>

          <div className="auth-brand">
            <img className="auth-logo" src={logo} alt="شعار صيدليات الأسرة" />
            <div className="auth-brand-copy">
              <strong>بوابة التعلُّم — صيدليات الأسرة</strong>
              <span>استعادة الحساب</span>
            </div>
          </div>

          <div className="auth-eyebrow">
            <span className="eyebrow-line" /> إعادة تعيين كلمة المرور
          </div>

          {mode === 'direct' ? (
            done ? (
              <>
                <h1>
                  تم تحديث كلمة المرور<span className="title-period">.</span>
                </h1>
                <p className="auth-intro">
                  تمت إعادة تعيين كلمة المرور بنجاح. سجّل الدخول بكلمة المرور الجديدة.
                </p>
                <button
                  className="auth-submit auth-single-action"
                  type="button"
                  onClick={() => navigate('/login')}
                >
                  تسجيل الدخول <Icon name="arrow" />
                </button>
              </>
            ) : (
              <>
                <h1>
                  اختر كلمة مرور جديدة<span className="title-period">.</span>
                </h1>
                <p className="auth-intro">
                  أدخل بريدك الإلكتروني أو رقم هاتفك واختر كلمة مرور جديدة مباشرة.
                </p>

                {error && (
                  <div className="auth-error" role="alert">
                    <Icon name="close" />
                    <span>{error}</span>
                  </div>
                )}

                <form className="auth-form" onSubmit={submitDirectReset}>
                  <div className="form-field">
                    <label htmlFor="reset-identifier">البريد الإلكتروني أو رقم الهاتف</label>
                    <div className="input-wrap">
                      <Icon name="user" />
                      <input
                        id="reset-identifier"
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
                    <label htmlFor="new-password">كلمة المرور الجديدة</label>
                    <div className="input-wrap has-eye">
                      <Icon name="lock" />
                      <input
                        id="new-password"
                        name="password"
                        type={showNewPassword ? 'text' : 'password'}
                        dir={password ? 'ltr' : undefined}
                        autoComplete="new-password"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        placeholder="8 أحرف على الأقل"
                        minLength={8}
                        maxLength={128}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                      />
                      <button
                        className="auth-eye"
                        type="button"
                        aria-label={showNewPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        onClick={() => setShowNewPassword((value) => !value)}
                      >
                        <Icon name="eye" />
                      </button>
                    </div>
                  </div>

                  <div className="form-field">
                    <label htmlFor="confirm-password">تأكيد كلمة المرور</label>
                    <div className="input-wrap has-eye">
                      <Icon name="lock" />
                      <input
                        id="confirm-password"
                        name="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        dir={confirmPassword ? 'ltr' : undefined}
                        autoComplete="new-password"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        placeholder="أعد كتابة كلمة المرور الجديدة"
                        minLength={8}
                        maxLength={128}
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        required
                      />
                      <button
                        className="auth-eye"
                        type="button"
                        aria-label={showConfirmPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                        onClick={() => setShowConfirmPassword((value) => !value)}
                      >
                        <Icon name="eye" />
                      </button>
                    </div>
                  </div>

                  <button className="auth-submit" type="submit" disabled={busy}>
                    {busy ? 'جارٍ إعادة التعيين…' : 'إعادة تعيين كلمة المرور'} <Icon name="arrow" />
                  </button>
                </form>

                <p className="auth-alt">
                  هل أنت مسؤول؟{' '}
                  <button
                    className="auth-link"
                    type="button"
                    onClick={() => switchMode('admin-email')}
                  >
                    إعادة التعيين عبر البريد الإلكتروني
                  </button>
                </p>
              </>
            )
          ) : (
            <>
              <h1>
                نسيت كلمة المرور<span className="title-period">؟</span>
              </h1>
              <p className="auth-intro">
                أدخل بريدك الإلكتروني وسنرسل رابط إعادة تعيين كلمة المرور إذا كان هناك حساب
                نشط.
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

              <form className="auth-form" onSubmit={submitAdminEmail}>
                <div className="form-field">
                  <label htmlFor="reset-email">البريد الإلكتروني</label>
                  <div className="input-wrap">
                    <Icon name="mail" />
                    <input
                      id="reset-email"
                      name="email"
                      type="email"
                      dir="auto"
                      autoComplete="email"
                      placeholder="you@pharmacy.com"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                    />
                  </div>
                </div>

                <button className="auth-submit" type="submit" disabled={busy}>
                  {busy ? 'جارٍ الإرسال…' : 'إرسال رابط إعادة التعيين'} <Icon name="arrow" />
                </button>
              </form>

              <p className="auth-alt">
                <button
                  className="auth-link"
                  type="button"
                  onClick={() => switchMode('direct')}
                >
                  للمتدرّبين: إعادة تعيين كلمة المرور مباشرة
                </button>
              </p>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
