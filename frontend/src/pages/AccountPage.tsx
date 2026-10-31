import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useAuth } from '../contexts/AuthContext';
import type { CurrentUser, ReferenceItem, Role } from '../types';

const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'مدير النظام',
  MANAGER: 'مدير الفرع',
  STUDENT: 'متدرّب',
};

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function AccountPage() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<CurrentUser | null>(null);
  const [branches, setBranches] = useState<ReferenceItem[]>([]);
  const [jobs, setJobs] = useState<ReferenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.me(), api.listBranches(), api.listJobs()])
      .then(([me, branchList, jobList]) => {
        if (cancelled) return;
        setProfile(me);
        setBranches(branchList.branches);
        setJobs(jobList.jobs);
        setError('');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'تعذّر تحميل بياناتك.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const role = profile?.role ?? user?.role;
  const homePath = role === 'ADMIN' ? '/dashboard' : '/me';
  const homeLabel = role === 'ADMIN' ? 'لوحة التحكم' : 'تعلُّمي';
  const branchName = branches.find((branch) => branch.id === profile?.branchId)?.name ?? '—';
  const jobName = jobs.find((job) => job.id === profile?.jobId)?.name ?? '—';

  return (
    <>
      <section className="course-hero" aria-labelledby="accountTitle">
        <div className="course-hero-copy">
          <div className="course-breadcrumb">
            <Link to={homePath}>{homeLabel}</Link>
            <Icon name="chevron" />
            <span>أنا</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> بياناتي الأساسية
          </div>
          <h1 id="accountTitle">
            أنا
            <span className="title-period">.</span>
          </h1>
          <p>بياناتك كما هي مسجّلة في بوابة التعلُّم.</p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="user" />
            </span>
            {role ? <>دورك في البوابة: {ROLE_LABELS[role]}.</> : 'جارٍ تحديد دورك…'}
          </div>
        </div>
        <div className="course-illustration" aria-hidden="true">
          <svg viewBox="0 0 370 190" role="img">
            <defs>
              <linearGradient id="accountPeach" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#FFA45E" />
                <stop offset="1" stopColor="#E97832" />
              </linearGradient>
              <linearGradient id="accountLeaf" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#86A57A" />
                <stop offset="1" stopColor="#477451" />
              </linearGradient>
            </defs>
            <circle cx="236" cy="92" r="80" fill="#F9EFE4" />
            <circle cx="300" cy="124" r="54" fill="#E8F0E2" />
            <rect x="92" y="40" width="196" height="116" rx="18" fill="#FFFFFF" stroke="#EBE7E0" strokeWidth="2" />
            <circle cx="138" cy="86" r="23" fill="#FBE3CC" />
            <circle cx="138" cy="79" r="8" fill="url(#accountPeach)" />
            <path d="M124 98a14 14 0 0 1 28 0z" fill="url(#accountPeach)" />
            <rect x="174" y="70" width="90" height="10" rx="5" fill="#DDE8D8" />
            <rect x="174" y="90" width="64" height="10" rx="5" fill="#EFEDE7" />
            <rect x="114" y="122" width="150" height="10" rx="5" fill="#F5F3EE" />
            <path d="M272 132c14-30 34-44 58-46-6 27-24 42-58 46Z" fill="#62875E" />
            <circle cx="60" cy="60" r="5" fill="#D7AC7E" />
            <circle cx="322" cy="46" r="5" fill="#E97832" opacity=".6" />
          </svg>
        </div>
      </section>

      {error && (
        <div className="dashboard-error" role="alert">
          <Icon name="close" />
          <span>{error}</span>
        </div>
      )}

      <section className="requests-panel" aria-labelledby="accountInfoTitle">
        <div className="requests-header">
          <div className="requests-heading-left">
            <span className="requests-title-icon">
              <Icon name="user" />
            </span>
            <div>
              <div className="section-kicker">معلومات الحساب</div>
              <h2 id="accountInfoTitle">البيانات الأساسية</h2>
              <p>للقراءة فقط — يُرجى مراجعة مدير النظام لتحديث أي بيان.</p>
            </div>
          </div>
        </div>

        {loading && !profile ? (
          <div className="requests-loading">جارٍ تحميل بياناتك…</div>
        ) : profile ? (
          <dl className="detail-grid">
            <div>
              <dt>الاسم</dt>
              <dd><bdi dir="auto">{profile.name}</bdi></dd>
            </div>
            <div>
              <dt>الفرع</dt>
              <dd><bdi dir="auto">{branchName}</bdi></dd>
            </div>
            <div>
              <dt>الوظيفة</dt>
              <dd><bdi dir="auto">{jobName}</bdi></dd>
            </div>
            <div>
              <dt>رقم الهاتف</dt>
              <dd><bdi dir="ltr">{profile.phone}</bdi></dd>
            </div>
            <div>
              <dt>البريد الإلكتروني</dt>
              <dd><bdi dir="ltr">{profile.email ?? '—'}</bdi></dd>
            </div>
            <div>
              <dt>تاريخ الانضمام</dt>
              <dd>{formatDate(profile.createdAt)}</dd>
            </div>
          </dl>
        ) : null}
      </section>
    </>
  );
}
