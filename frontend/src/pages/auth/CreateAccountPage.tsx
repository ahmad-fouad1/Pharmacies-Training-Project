import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import {
  api,
  normalizeEgyptianPhoneInput,
  normalizePasswordInput,
  stripInvisibleChars,
} from '../../services/api/client';
import logo from '../../assets/pharmacy-logo.jpeg';
import type { Gender, ReferenceItem } from '../../types';

export default function CreateAccountPage() {
  const navigate = useNavigate();
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const confirmPasswordInputRef = useRef<HTMLInputElement>(null);
  const [hasPassword, setHasPassword] = useState(false);
  const [hasConfirmPassword, setHasConfirmPassword] = useState(false);

  const [branches, setBranches] = useState<ReferenceItem[]>([]);
  const [jobs, setJobs] = useState<ReferenceItem[]>([]);
  const [directoriesLoading, setDirectoriesLoading] = useState(true);
  const [directoriesError, setDirectoriesError] = useState('');

  const [error, setError] = useState('');
  const [createdPhone, setCreatedPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const loadDirectories = async () => {
      setDirectoriesLoading(true);
      setDirectoriesError('');
      try {
        const [branchesResult, jobsResult] = await Promise.all([
          api.listBranches(),
          api.listJobs(),
        ]);
        if (cancelled) return;
        setBranches(branchesResult.branches);
        setJobs(jobsResult.jobs);
      } catch (err) {
        if (!cancelled) {
          setDirectoriesError(
            err instanceof Error ? err.message : 'حدث خطأ غير متوقع، حاول مرة أخرى.',
          );
        }
      } finally {
        if (!cancelled) setDirectoriesLoading(false);
      }
    };

    void loadDirectories();
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    // Inputs and selects are uncontrolled so React re-renders (e.g. directory
    // load completion or show-password toggles) never overwrite browser-autofilled
    // DOM values; read directly from FormData on submit.
    const formData = new FormData(event.currentTarget);
    const readFormField = (fieldName: string) => {
      const value = formData.get(fieldName);
      return typeof value === 'string' ? value : '';
    };
    const effectiveName = readFormField('name');
    const effectivePhone = readFormField('phone');
    const effectiveGender = readFormField('gender') as Gender | '';
    const effectiveJobId = readFormField('job');
    const effectiveBranchId = readFormField('branch');
    const effectivePassword = readFormField('password');
    const effectiveConfirmPassword = readFormField('confirmPassword');

    setBusy(true);
    setError('');

    if (!effectiveBranchId) {
      setError('يرجى اختيار فرعك.');
      setBusy(false);
      return;
    }
    if (!effectiveJobId) {
      setError('يرجى اختيار وظيفتك.');
      setBusy(false);
      return;
    }
    if (!effectiveGender) {
      setError('يرجى اختيار النوع.');
      setBusy(false);
      return;
    }
    const normalizedPhone = normalizeEgyptianPhoneInput(effectivePhone);
    if (!/^0\d{10}$/.test(normalizedPhone)) {
      setError('يجب أن يتكون رقم الهاتف من 11 رقمًا بالضبط وأن يبدأ بـ 0.');
      setBusy(false);
      return;
    }

    const normalizedPassword = normalizePasswordInput(effectivePassword);
    const normalizedConfirmPassword = normalizePasswordInput(effectiveConfirmPassword);
    if (normalizedPassword.length < 8 || normalizedPassword.length > 128) {
      setError('يجب ألا تقل كلمة المرور عن 8 أحرف.');
      setBusy(false);
      return;
    }
    if (normalizedPassword !== normalizedConfirmPassword) {
      setError('كلمتا المرور غير متطابقتين.');
      setBusy(false);
      return;
    }

    try {
      await api.register({
        name: effectiveName.trim(),
        phone: normalizedPhone,
        gender: effectiveGender,
        branchId: effectiveBranchId,
        jobId: effectiveJobId,
        password: normalizedPassword,
      });
      setCreatedPhone(normalizedPhone);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ غير متوقع، حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  if (createdPhone) {
    return (
      <main className="auth-page">
        <section className="auth-panel">
          <div className="auth-card auth-center">
            <img
              className="auth-logo auth-logo-signin"
              src={logo}
              alt="شعار صيدليات الأسرة"
            />

            <div className="auth-eyebrow">
              <span className="eyebrow-line" /> انضمام الموظفين
            </div>
            <h1>
              تم إنشاء الطلب<span className="title-period">.</span>
            </h1>
            <p className="auth-intro">
              تم إنشاء طلب تسجيل حسابك للرقم <strong dir="auto">{createdPhone}</strong>.
              سيقوم مدير النظام بمراجعته وتنشيطه — يمكنك تسجيل الدخول برقم هاتفك بمجرد
              تنشيط الحساب.
            </p>

            <button
              className="auth-submit auth-single-action"
              type="button"
              onClick={() => navigate('/login')}
            >
              رجوع إلى تسجيل الدخول <Icon name="arrow" />
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="auth-card create-card">
          <Link className="auth-back" to="/login">
            <Icon name="arrow" /> رجوع إلى تسجيل الدخول
          </Link>

          <div className="auth-brand">
            <img className="auth-logo" src={logo} alt="شعار صيدليات الأسرة" />
            <div className="auth-brand-copy">
              <strong>بوابة التعلُّم — صيدليات الأسرة</strong>
              <span>انضمام الموظفين</span>
            </div>
          </div>

          <div className="auth-eyebrow">
            <span className="eyebrow-line" /> أنشئ حسابك
          </div>
          <h1>
            انضم إلى بوابة التعلُّم<span className="title-period">.</span>
          </h1>
          <p className="auth-intro">
            جهّز ملفك الشخصي لتبدأ رحلتك التعليمية.
          </p>

          {error && (
            <div className="auth-error" role="alert">
              <Icon name="close" />
              <span>{error}</span>
            </div>
          )}

          <form className="create-form" onSubmit={submit}>
            <div className="form-field full-field">
              <label htmlFor="name">الاسم بالكامل</label>
              <div className="input-wrap">
                <Icon name="user" />
                <input
                  id="name"
                  name="name"
                  type="text"
                  dir="auto"
                  autoComplete="name"
                  placeholder="اسمك بالكامل"
                  defaultValue=""
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="phone">رقم الهاتف</label>
              <div className="input-wrap">
                <Icon name="phone" />
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  dir="auto"
                  autoComplete="username"
                  placeholder="01012345678"
                  defaultValue=""
                  onChange={(event) => {
                    const cleaned = stripInvisibleChars(event.target.value);
                    if (cleaned !== event.target.value) {
                      event.target.value = cleaned;
                    }
                  }}
                  onBlur={(event) => {
                    const normalized = normalizeEgyptianPhoneInput(event.target.value);
                    if (/^0\d{10}$/.test(normalized) && normalized !== event.target.value) {
                      event.target.value = normalized;
                    }
                  }}
                  required
                />
              </div>
              <small className="field-hint">11 رقمًا تبدأ بـ 0 — يُستخدم لتسجيل الدخول.</small>
            </div>

            <div className="form-field">
              <label htmlFor="gender">النوع</label>
              <div className="select-wrap">
                <select id="gender" name="gender" defaultValue="" required>
                  <option value="" disabled>
                    اختر النوع
                  </option>
                  <option value="MALE">ذكر</option>
                  <option value="FEMALE">أنثى</option>
                </select>
                <Icon name="chevron" />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="job">الوظيفة</label>
              <div className="select-wrap">
                <select
                  id="job"
                  name="job"
                  defaultValue=""
                  required
                  disabled={directoriesLoading || !!directoriesError || jobs.length === 0}
                >
                  <option value="" disabled>
                    {directoriesLoading
                      ? 'جارٍ تحميل الوظائف…'
                      : directoriesError
                        ? 'تعذّر تحميل الوظائف'
                        : jobs.length === 0
                          ? 'لا توجد وظائف متاحة'
                          : 'اختر وظيفتك'}
                  </option>
                  {jobs.map((job) => (
                    <option key={job.id} value={job.id} dir="auto">
                      {job.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevron" />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="branch">الفرع</label>
              <div className="select-wrap">
                <select
                  id="branch"
                  name="branch"
                  defaultValue=""
                  required
                  disabled={
                    directoriesLoading || !!directoriesError || branches.length === 0
                  }
                >
                  <option value="" disabled>
                    {directoriesLoading
                      ? 'جارٍ تحميل الفروع…'
                      : directoriesError
                        ? 'تعذّر تحميل الفروع'
                        : branches.length === 0
                          ? 'لا توجد فروع متاحة'
                          : 'اختر فرعك'}
                  </option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id} dir="auto">
                      {branch.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevron" />
              </div>
              {directoriesError && <small className="field-error">{directoriesError}</small>}
            </div>

            <div className="form-field">
              <label htmlFor="create-password">كلمة المرور</label>
              <div className="input-wrap has-eye">
                <Icon name="lock" />
                <input
                  ref={passwordInputRef}
                  id="create-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  dir={hasPassword || passwordInputRef.current?.value ? 'ltr' : undefined}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="8 أحرف على الأقل"
                  minLength={8}
                  maxLength={128}
                  defaultValue=""
                  onChange={(event) => setHasPassword(Boolean(event.currentTarget.value))}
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

            <div className="form-field">
              <label htmlFor="confirm-create-password">تأكيد كلمة المرور</label>
              <div className="input-wrap has-eye">
                <Icon name="lock" />
                <input
                  ref={confirmPasswordInputRef}
                  id="confirm-create-password"
                  name="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  dir={
                    hasConfirmPassword || confirmPasswordInputRef.current?.value
                      ? 'ltr'
                      : undefined
                  }
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="أعد كتابة كلمة المرور"
                  minLength={8}
                  maxLength={128}
                  defaultValue=""
                  onChange={(event) => setHasConfirmPassword(Boolean(event.currentTarget.value))}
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

            <label className="consent full-field">
              <input type="checkbox" required />
              <span>أؤكد أن المعلومات التي أدخلتها صحيحة.</span>
            </label>

            <button
              className="auth-submit full-field"
              type="submit"
              disabled={
                busy ||
                directoriesLoading ||
                !!directoriesError ||
                branches.length === 0 ||
                jobs.length === 0
              }
            >
              {busy ? 'جارٍ إنشاء الطلب…' : 'إنشاء حساب'} <Icon name="arrow" />
            </button>
          </form>

          <p className="auth-alt">
            لديك حساب بالفعل؟{' '}
            <Link className="auth-link" to="/login">
              تسجيل الدخول
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
