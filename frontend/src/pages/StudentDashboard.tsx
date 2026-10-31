import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useAuth } from '../contexts/AuthContext';
import type {
  AssignmentStatus,
  PaginationMeta,
  StudentAssignment,
  StudentDashboard as StudentDashboardData,
} from '../types';

const PAGE_SIZE = 8;

type StatusFilter = 'ALL' | AssignmentStatus;

const FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'الكل' },
  { value: 'NOT_STARTED', label: 'لم تبدأ' },
  { value: 'IN_PROGRESS', label: 'قيد التنفيذ' },
  { value: 'COMPLETED', label: 'مكتملة' },
];

const STATUS_META: Record<AssignmentStatus, { label: string; tone: string }> = {
  NOT_STARTED: { label: 'لم تبدأ', tone: 'not-started' },
  IN_PROGRESS: { label: 'قيد التنفيذ', tone: 'in-progress' },
  COMPLETED: { label: 'مكتملة', tone: 'completed' },
};

// The API has no course art, so a stable icon is derived from the course id.
const COURSE_VISUALS = [
  { icon: 'shield', tone: 'tone-green' },
  { icon: 'pill', tone: 'tone-orange' },
  { icon: 'heart', tone: 'tone-brown' },
  { icon: 'stethoscope', tone: 'tone-sand' },
  { icon: 'activity', tone: 'tone-blue' },
  { icon: 'medical', tone: 'tone-orange' },
  { icon: 'leaf', tone: 'tone-sage' },
  { icon: 'book', tone: 'tone-blue' },
];

function courseVisual(id: string) {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) sum += id.charCodeAt(index);
  return COURSE_VISUALS[sum % COURSE_VISUALS.length];
}

function parseDateOnly(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

function formatDate(value: string) {
  return parseDateOnly(value).toLocaleDateString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function dueMeta(assignment: StudentAssignment) {
  if (assignment.status === 'COMPLETED') {
    return { text: 'مكتملة', tone: 'done' as const };
  }
  const due = parseDateOnly(assignment.dueDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) {
    const n = Math.abs(days);
    return { text: `تجاوز الموعد بمقدار ${n} ${n === 1 ? 'يوم' : 'أيام'}`, tone: 'overdue' as const };
  }
  if (days === 0) return { text: 'الموعد النهائي اليوم', tone: 'soon' as const };
  if (days <= 7) return { text: `الموعد النهائي بعد ${days} ${days === 1 ? 'يوم' : 'أيام'}`, tone: 'soon' as const };
  return { text: `الموعد النهائي ${formatDate(assignment.dueDate)}`, tone: 'normal' as const };
}

function assignmentCta(status: AssignmentStatus) {
  if (status === 'NOT_STARTED') return 'بدء';
  if (status === 'IN_PROGRESS') return 'متابعة';
  if (status === 'COMPLETED') return 'مراجعة';
  return 'عرض';
}

export default function StudentDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [dashboard, setDashboard] = useState<StudentDashboardData | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [rows, setRows] = useState<StudentAssignment[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  const loadSummary = useCallback(async () => {
    try {
      setDashboard(await api.myDashboard());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل ملخّص تعلُّمك.');
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .listMyAssignments({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (cancelled) return;
        setRows(result.assignments);
        setMeta(result.meta);
        setError('');
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'تعذّر تحميل مهمّاتك.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, page, reload]);

  const refresh = () => {
    void loadSummary();
    setReload((current) => current + 1);
  };

  const summary = dashboard?.summary;
  const counts: Record<StatusFilter, number> = {
    ALL: summary?.total ?? 0,
    NOT_STARTED: summary?.notStarted ?? 0,
    IN_PROGRESS: summary?.inProgress ?? 0,
    COMPLETED: summary?.completed ?? 0,
  };

  const total = meta?.total ?? 0;
  const pageCount = Math.max(1, meta?.pageCount ?? 1);
  const start = (page - 1) * PAGE_SIZE;
  const firstName = (user?.name ?? 'متدرّب').split(' ')[0];
  const paths = dashboard?.paths ?? [];

  const openAssignment = (id: string) => navigate(`/me/assignments/${id}`);

  return (
    <>
      <section className="welcome-section" aria-labelledby="studentWelcomeTitle">
        <div className="welcome-copy">
          <div className="eyebrow">
            <span className="eyebrow-line" /> بوابة تعلُّمي
          </div>
          <h1 id="studentWelcomeTitle">
            مرحبًا بعودتك، <bdi>{firstName}</bdi>
            <span className="title-period">.</span>
          </h1>
          <p>تابع من حيث توقّفت وواصل تطوير مهاراتك الصيدلية.</p>
          <div className="welcome-meta">
            <span className="welcome-meta-icon">
              <Icon name="leaf" />
            </span>
            <span>خطوات صغيرة في التعلُّم. نتائج أفضل في الرعاية.</span>
          </div>
        </div>
        <div className="sp-hero-art" aria-hidden="true">
          <svg viewBox="0 0 320 180" role="img">
            <defs>
              <linearGradient id="spHeroBook" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#FFFFFF" />
                <stop offset="1" stopColor="#F4E6D3" />
              </linearGradient>
            </defs>
            <circle cx="196" cy="92" r="76" fill="#F8EEE2" />
            <circle cx="253" cy="112" r="55" fill="#E7EEDF" />
            <path d="M198 150c-20-38-10-79 17-99 4 27 1 48-17 99Z" fill="#62875E" />
            <path d="M212 138c-2-28-18-50-43-58 3 26 17 47 43 58Z" fill="#86A57A" />
            <path d="M236 146c9-33 30-52 58-53-10 26-29 45-58 53Z" fill="#477451" />
            <path d="M96 150h150a8 8 0 0 1 8 8v9H104a8 8 0 0 1-8-8Z" fill="#D9E5D1" stroke="#477451" strokeWidth="2" />
            <g transform="rotate(-4 150 96)">
              <rect x="86" y="60" width="128" height="86" rx="10" fill="url(#spHeroBook)" stroke="#D8C7B4" strokeWidth="2" />
              <path d="M150 62v82" stroke="#E3D1BD" strokeWidth="2" />
              <path d="M104 84h30M104 96h26M170 84h30M170 96h26" stroke="#C9B49E" strokeWidth="3" strokeLinecap="round" />
              <circle cx="150" cy="118" r="17" fill="#E97832" />
              <path d="M144 112.5v11l9.5-5.5Z" fill="#FFFFFF" />
            </g>
            <circle cx="59" cy="56" r="5" fill="#D7AC7E" />
            <circle cx="286" cy="150" r="4" fill="#E97832" opacity=".7" />
          </svg>
        </div>
      </section>

      {error && (
        <div className="dashboard-error" role="alert">
          <Icon name="close" />
          <span dir="auto">{error}</span>
        </div>
      )}

      <section className="stats-grid sp-stats" aria-label="ملخّص التعلُّم">
        <div className="stat-card stat-orange">
          <span className="stat-icon icon-orange">
            <Icon name="book" />
          </span>
          <div className="stat-copy">
            <strong className="stat-number">{summary?.total ?? '—'}</strong>
            <span className="stat-label">مهمّاتي</span>
            <span className="stat-note">
              <Icon name="clock" />
              {counts.NOT_STARTED} لم تبدأ
            </span>
          </div>
        </div>
        <button
          type="button"
          className="stat-card stat-green sp-stat-button"
          onClick={() => {
            setStatusFilter('IN_PROGRESS');
            setPage(1);
          }}
        >
          <span className="stat-icon icon-green">
            <Icon name="play" />
          </span>
          <div className="stat-copy">
            <strong className="stat-number">{summary?.inProgress ?? '—'}</strong>
            <span className="stat-label">قيد التنفيذ</span>
            <span className="stat-note note-green">
              <Icon name="arrow" />
              متابعة التعلُّم
            </span>
          </div>
        </button>
        <button
          type="button"
          className="stat-card stat-cream sp-stat-button"
          onClick={() => {
            setStatusFilter('COMPLETED');
            setPage(1);
          }}
        >
          <span className="stat-icon icon-brown">
            <Icon name="award" />
          </span>
          <div className="stat-copy">
            <strong className="stat-number">{summary?.completed ?? '—'}</strong>
            <span className="stat-label">مكتملة</span>
            <span className="stat-note">
              <Icon name="check" />
              أحسنت
            </span>
          </div>
        </button>
        <div className="stat-card stat-sage">
          <span className="stat-icon icon-soft-green">
            <Icon name="clock" />
          </span>
          <div className="stat-copy">
            <strong className="stat-number">{summary?.overdue ?? '—'}</strong>
            <span className="stat-label">تجاوز الموعد</span>
            <span className="stat-note note-orange">
              <Icon name="clock" />
              {summary?.dueSoon ?? 0} يقترب موعدها النهائي
            </span>
          </div>
        </div>
      </section>

      <section className="sp-panel" aria-label="مهمّاتي">
        <div className="sp-toolbar">
          <div className="sp-filters" role="group" aria-label="تصفية المهمّات حسب الحالة">
            {FILTERS.map((filter) => {
              const selected = statusFilter === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  className={`filter-chip${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected}
                  onClick={() => {
                    setStatusFilter(filter.value);
                    setPage(1);
                  }}
                >
                  {filter.label} <span>{counts[filter.value]}</span>
                </button>
              );
            })}
          </div>
          <button type="button" className="sp-panel-link" onClick={refresh}>
            تحديث القائمة <Icon name="arrow" />
          </button>
        </div>

        <div className="sp-table-head" aria-hidden="true">
          <span>الكورس</span>
          <span>الأداء</span>
          <span>الحالة</span>
          <span>الجدول الزمني</span>
          <span className="sp-heading-end">الإجراء</span>
        </div>

        {loading ? (
          <div className="requests-loading">جارٍ تحميل مهمّاتك…</div>
        ) : rows.length > 0 ? (
          <div className="sp-rows">
            {rows.map((assignment) => {
              const visual = courseVisual(assignment.course.id);
              const status = STATUS_META[assignment.status];
              const due = dueMeta(assignment);
              const progress = assignment.progress;
              const pct =
                progress && progress.totalQuestions > 0
                  ? Math.round((progress.answeredQuestions / progress.totalQuestions) * 100)
                  : 0;
              return (
                <article key={assignment.id} className="sp-row">
                  <div className="sp-course">
                    <span className={`course-category-icon ${visual.tone}`}>
                      <Icon name={visual.icon} />
                    </span>
                    <div className="sp-course-copy">
                      <strong dir="auto">{assignment.course.title}</strong>
                      <span>
                        {assignment.course.videoDuration
                          ? `درس مدته ${Math.round(assignment.course.videoDuration / 60)} دقيقة`
                          : 'درس بالوتيرة التي تناسبك'}
                      </span>
                    </div>
                  </div>

                  <div className="sp-performance-cell">
                    {assignment.status === 'COMPLETED' && typeof assignment.performanceRate === 'number' ? (
                      <span className="sp-performance-badge">
                        <bdi dir="ltr">{assignment.performanceRate.toFixed(1)}%</bdi>
                      </span>
                    ) : (
                      <span className="sp-performance-pending">—</span>
                    )}
                  </div>

                  <div className="sp-status-cell">
                    <span className={`sp-status sp-status-${status.tone}`}>{status.label}</span>
                  </div>

                  <div className={`sp-due sp-due-${due.tone}`}>
                    <Icon name={due.tone === 'overdue' ? 'close' : 'calendar'} />
                    <span>{due.text}</span>
                  </div>

                  <div className="sp-action-cell">
                    <button
                      type="button"
                      className="sp-open-button"
                      onClick={() => openAssignment(assignment.id)}
                    >
                      <Icon name={assignment.status === 'NOT_STARTED' ? 'play' : 'arrow'} />
                      {assignmentCta(assignment.status)}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="sp-empty">
            <span className="empty-state-icon">
              <Icon name={statusFilter === 'ALL' ? 'sparkles' : 'search'} />
            </span>
            <strong>
              {statusFilter === 'ALL' ? 'لا توجد مهمّات بعد' : 'لا توجد عناصر في هذه القائمة'}
            </strong>
            <p>
              {statusFilter === 'ALL'
                ? 'ستظهر الكورسات هنا عند تعيينها لك.'
                : 'جرّب تصفية بحالة أخرى لعرض المزيد من تعلُّمك.'}
            </p>
            {statusFilter !== 'ALL' && (
              <button
                type="button"
                className="clear-filters-button"
                onClick={() => {
                  setStatusFilter('ALL');
                  setPage(1);
                }}
              >
                عرض كل المهمّات
              </button>
            )}
          </div>
        )}

        <footer className="sp-table-footer">
          <span>
            {total === 0
              ? 'لا يوجد ما يُعرض بعد'
              : `عرض \u2066${start + 1}–${Math.min(start + PAGE_SIZE, total)}\u2069 من ${total} ${total === 1 ? 'مهمّة' : 'مهمّات'}`}
          </span>
          {total > 0 && (
            <nav className="pagination" aria-label="صفحات قائمة المهمّات">
              <button
                type="button"
                className="page-control"
                aria-label="الصفحة السابقة"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                <Icon name="chevron-left" />
              </button>
              <div className="page-buttons">
                {Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => (
                  <button
                    key={number}
                    type="button"
                    className={`page-number${page === number ? ' is-active' : ''}`}
                    aria-current={page === number ? 'page' : undefined}
                    onClick={() => setPage(number)}
                  >
                    {number}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="page-control"
                aria-label="الصفحة التالية"
                disabled={page >= pageCount}
                onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
              >
                <Icon name="chevron" />
              </button>
            </nav>
          )}
        </footer>
      </section>

      <section className="sp-paths" aria-labelledby="spPathsTitle">
        <div className="section-heading">
          <div>
            <div className="section-kicker">
              <span className="section-kicker-mark">✦</span> المسارات التعليمية
            </div>
            <h2 id="spPathsTitle">مساراتك التعليمية</h2>
            <p>تابع سلسلة منظّمة من الكورسات.</p>
          </div>
        </div>

        {paths.length > 0 ? (
          <div className="sp-path-grid">
            {paths.map((path) => (
              <article className="sp-path-card" key={path.learningPathId}>
                <div className="sp-path-top">
                  <span className="sp-path-icon">
                    <Icon name="path" />
                  </span>
                  <div className="sp-path-copy">
                    <strong dir="auto">{path.name}</strong>
                    <span>
                      {path.totalCourses} {path.totalCourses === 1 ? 'كورس' : 'كورسات'}
                    </span>
                  </div>
                </div>
                <div className="sp-progress-bar sp-path-bar" aria-hidden="true">
                  <span style={{ width: `${pctOf(path.completed, path.totalCourses)}%` }} />
                </div>
                <div className="sp-path-meta">
                  <span>
                    <i className="sp-dot sp-dot-done" /> {path.completed} مكتملة
                  </span>
                  <span>
                    <i className="sp-dot sp-dot-open" />
                    {path.inProgress + path.notStarted} متاحة
                  </span>
                </div>
                <div className="sp-path-foot">
                  <span>
                    {path.nextDueDate
                      ? `الموعد النهائي التالي ${formatDate(path.nextDueDate)}`
                      : 'لا يوجد موعد نهائي قادم'}
                  </span>
                  <span className="sp-path-percent"><bdi dir="ltr">{pctOf(path.completed, path.totalCourses)}%</bdi></span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="sp-empty sp-empty-inline">
            <span className="empty-state-icon">
              <Icon name="path" />
            </span>
            <strong>لا توجد مسارات تعليمية بعد</strong>
            <p>تجمع المسارات التعليمية الكورسات المترابطة في رحلة موجّهة.</p>
          </div>
        )}
      </section>

      <footer className="page-footer">
        <span>بوابة التعلُّم الصيدلي</span>
        <span>
          <i /> تعلُّم أفضل، رعاية أفضل.
        </span>
      </footer>
    </>
  );
}

function pctOf(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}
