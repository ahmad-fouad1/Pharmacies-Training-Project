import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import { api, normalizePasswordInput } from '../../services/api/client';
import logo from '../../assets/pharmacy-logo.jpeg';

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !token) return;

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
      await api.resetPassword({
        token,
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
          <h1>
            {done ? 'تم تحديث كلمة المرور' : 'اختر كلمة مرور جديدة'}
            <span className="title-period">.</span>
          </h1>

          {done ? (
            <>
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
              <p className="auth-intro">
                أنشئ كلمة مرور جديدة لحسابك التدريبي.
              </p>

              {!token && (
                <div className="auth-error" role="alert">
                  <Icon name="close" />
                  <span>رمز إعادة التعيين غير موجود في الرابط. استخدم الرابط المرسل إلى بريدك الإلكتروني.</span>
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

                <button className="auth-submit" type="submit" disabled={!token || busy}>
                  {busy ? 'جارٍ إعادة التعيين…' : 'إعادة تعيين كلمة المرور'} <Icon name="arrow" />
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
