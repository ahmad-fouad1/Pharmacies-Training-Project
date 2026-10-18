import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Icon } from '../../components/ui/Icons';
import { api } from '../../services/api/client';
import logo from '../../assets/pharmacy-logo.png';
import type { Gender, ReferenceItem } from '../../types';

export default function CreateAccountPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: '',
    phone: '',
    jobId: '',
    branchId: '',
    gender: '' as Gender | '',
    password: '',
  });

  const [branches, setBranches] = useState<ReferenceItem[]>([]);
  const [jobs, setJobs] = useState<ReferenceItem[]>([]);
  const [directoriesLoading, setDirectoriesLoading] = useState(true);
  const [directoriesError, setDirectoriesError] = useState('');

  const [error, setError] = useState('');
  const [createdPhone, setCreatedPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const setField = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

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
            err instanceof Error ? err.message : 'Unable to load branches and jobs.',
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
    setBusy(true);
    setError('');

    if (!form.branchId) {
      setError('Please select your branch.');
      setBusy(false);
      return;
    }
    if (!form.jobId) {
      setError('Please select your job title.');
      setBusy(false);
      return;
    }
    if (!form.gender) {
      setError('Please select your gender.');
      setBusy(false);
      return;
    }
    if (!/^0\d{10}$/.test(form.phone)) {
      setError('Phone number must contain exactly 11 digits and start with 0.');
      setBusy(false);
      return;
    }

    try {
      await api.register({
        name: form.name.trim(),
        phone: form.phone,
        gender: form.gender,
        branchId: form.branchId,
        jobId: form.jobId,
        password: form.password,
      });
      setCreatedPhone(form.phone);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create your account.');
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
              alt="صيدليات الأسرة pharmacy logo"
            />

            <div className="auth-eyebrow">
              <span className="eyebrow-line" /> EMPLOYEE ONBOARDING
            </div>
            <h1>
              Request created<span className="title-period">.</span>
            </h1>
            <p className="auth-intro">
              Your account request was created for <strong>{createdPhone}</strong>. An
              administrator will review and activate it — you can sign in with your phone
              number once the account is active.
            </p>

            <button
              className="auth-submit auth-single-action"
              type="button"
              onClick={() => navigate('/login')}
            >
              Back to sign in <Icon name="arrow" />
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
            <Icon name="arrow" /> Back to sign in
          </Link>

          <div className="auth-brand">
            <img className="auth-logo" src={logo} alt="صيدليات الأسرة pharmacy logo" />
            <div className="auth-brand-copy">
              <strong>Pharmacy Learning Portal</strong>
              <span>EMPLOYEE ONBOARDING</span>
            </div>
          </div>

          <div className="auth-eyebrow">
            <span className="eyebrow-line" /> CREATE YOUR ACCOUNT
          </div>
          <h1>
            Join the learning portal<span className="title-period">.</span>
          </h1>
          <p className="auth-intro">
            Set up your profile to begin your learning journey.
          </p>

          {error && (
            <div className="auth-error" role="alert">
              <Icon name="close" />
              <span>{error}</span>
            </div>
          )}

          <form className="create-form" onSubmit={submit}>
            <div className="form-field full-field">
              <label htmlFor="name">Full name</label>
              <div className="input-wrap">
                <Icon name="user" />
                <input
                  id="name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Your full name"
                  value={form.name}
                  onChange={(event) => setField('name', event.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="phone">Phone number</label>
              <div className="input-wrap">
                <Icon name="phone" />
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="01012345678"
                  value={form.phone}
                  onChange={(event) =>
                    setField('phone', event.target.value.replace(/\D/g, '').slice(0, 11))
                  }
                  required
                />
              </div>
              <small className="field-hint">11 digits starting with 0 — used to sign in.</small>
            </div>

            <div className="form-field">
              <label htmlFor="gender">Gender</label>
              <div className="select-wrap">
                <select
                  id="gender"
                  name="gender"
                  value={form.gender}
                  onChange={(event) => setField('gender', event.target.value)}
                  required
                >
                  <option value="" disabled>
                    Select gender
                  </option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                </select>
                <Icon name="chevron" />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="job">Job title</label>
              <div className="select-wrap">
                <select
                  id="job"
                  name="job"
                  value={form.jobId}
                  onChange={(event) => setField('jobId', event.target.value)}
                  required
                  disabled={directoriesLoading || !!directoriesError || jobs.length === 0}
                >
                  <option value="" disabled>
                    {directoriesLoading
                      ? 'Loading job titles…'
                      : directoriesError
                        ? 'Unable to load job titles'
                        : jobs.length === 0
                          ? 'No job titles available'
                          : 'Select your role'}
                  </option>
                  {jobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevron" />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="branch">Branch</label>
              <div className="select-wrap">
                <select
                  id="branch"
                  name="branch"
                  value={form.branchId}
                  onChange={(event) => setField('branchId', event.target.value)}
                  required
                  disabled={
                    directoriesLoading || !!directoriesError || branches.length === 0
                  }
                >
                  <option value="" disabled>
                    {directoriesLoading
                      ? 'Loading branches…'
                      : directoriesError
                        ? 'Unable to load branches'
                        : branches.length === 0
                          ? 'No branches available'
                          : 'Select your branch'}
                  </option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </select>
                <Icon name="chevron" />
              </div>
              {directoriesError && <small className="field-error">{directoriesError}</small>}
            </div>

            <div className="form-field">
              <label htmlFor="create-password">Password</label>
              <div className="input-wrap">
                <Icon name="lock" />
                <input
                  id="create-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="At least 4 characters"
                  minLength={4}
                  value={form.password}
                  onChange={(event) => setField('password', event.target.value)}
                  required
                />
              </div>
            </div>

            <label className="consent full-field">
              <input type="checkbox" required />
              <span>I confirm that the information I provided is accurate.</span>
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
              {busy ? 'Creating request…' : 'Create account'} <Icon name="arrow" />
            </button>
          </form>

          <p className="auth-alt">
            Already have an account?{' '}
            <Link className="auth-link" to="/login">
              Sign in
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
