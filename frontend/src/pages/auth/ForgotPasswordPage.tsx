import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import { api } from '../../services/api/client';
import logo from '../../assets/pharmacy-logo.jpeg';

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

          <form className="auth-form" onSubmit={submit}>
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
        </div>
      </section>
    </main>
  );
}
