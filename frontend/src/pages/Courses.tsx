import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import AssignmentModal, {
  type AssignmentReport,
  type AssignmentTarget,
} from '../features/assignments/AssignmentModal';
import CourseDetailsModal from '../features/courses/CourseDetailsModal';
import CreateCourseModal, { type CourseCreateReport } from '../features/courses/CreateCourseModal';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import { notifyDataChanged } from '../lib/events';
import type { CourseListItem, CourseStatus, PaginationMeta } from '../types';

const PAGE_SIZE = 10;

type StatusFilter = 'ALL' | CourseStatus;
type SortKey = 'title' | 'users' | 'duration' | 'status';

const FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'الكل' },
  { value: 'DRAFT', label: 'مسودة' },
  { value: 'PUBLISHED', label: 'منشور' },
  { value: 'ARCHIVED', label: 'مؤرشف' },
];

const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: 'title', label: 'عنوان الكورس' },
  { key: 'users', label: 'المسجَّلون' },
  { key: 'duration', label: 'المدة الافتراضية' },
  { key: 'status', label: 'الحالة' },
];

// The API has no course category, so the row icon is derived from the id and
// stays stable between renders.
const COURSE_VISUALS = [
  { icon: 'shield', tone: 'tone-green' },
  { icon: 'pill', tone: 'tone-orange' },
  { icon: 'heart', tone: 'tone-brown' },
  { icon: 'stethoscope', tone: 'tone-sand' },
  { icon: 'activity', tone: 'tone-blue' },
  { icon: 'medical', tone: 'tone-orange' },
  { icon: 'leaf', tone: 'tone-sage' },
  { icon: 'users', tone: 'tone-sand' },
  { icon: 'book', tone: 'tone-blue' },
  { icon: 'review', tone: 'tone-sage' },
];

function courseVisual(id: string) {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) sum += id.charCodeAt(index);
  return COURSE_VISUALS[sum % COURSE_VISUALS.length];
}

export default function Courses() {
  const { show, toastNode } = useToast();
  const searchRef = useRef<HTMLInputElement>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState<SortKey>('title');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [rows, setRows] = useState<CourseListItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [reviewCourseId, setReviewCourseId] = useState<string | null>(null);
  const [assignTarget, setAssignTarget] = useState<AssignmentTarget | null>(null);
  const [counts, setCounts] = useState<Record<StatusFilter, number>>({
    ALL: 0,
    DRAFT: 0,
    PUBLISHED: 0,
    ARCHIVED: 0,
  });

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.courseCount(),
      api.courseCount('DRAFT'),
      api.courseCount('PUBLISHED'),
      api.courseCount('ARCHIVED'),
    ])
      .then(([all, draft, published, archived]) => {
        if (cancelled) return;
        setCounts({
          ALL: all.meta.total,
          DRAFT: draft.meta.total,
          PUBLISHED: published.meta.total,
          ARCHIVED: archived.meta.total,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reload]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .listCourses({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        search: search || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (cancelled) return;
        setRows(result.courses);
        setMeta(result.meta);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'تعذّر تحميل الكورسات.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, search, page, reload]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag ?? '')) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // GET /courses has no sort parameter, so ordering applies within the loaded page.
  const sorted = useMemo(() => {
    const direction = sortDir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      if (sortKey === 'users') return (a.assignmentCount - b.assignmentCount) * direction;
      if (sortKey === 'duration') {
        return (a.defaultDurationDays - b.defaultDurationDays) * direction;
      }
      if (sortKey === 'status') return a.status.localeCompare(b.status) * direction;
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) * direction;
    });
  }, [rows, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setStatusFilter('ALL');
    setPage(1);
  };

  const comingSoon = (label: string) => show(`${label} ستتوفّر في مرحلة التطوير القادمة.`);

  const plural = (count: number, word: string) =>
    count === 1
      ? `${word} واحد`
      : count === 2
        ? `${word}ان`
        : count <= 10
          ? `${count} ${word === 'سؤال' ? 'أسئلة' : `${word}ين`}`
          : `${count} ${word}ًا`;

  // Creation is several requests (course, questions, assignments, path edits),
  // so the report decides whether the result is a clean success or a partial one.
  const handleCreated = (report: CourseCreateReport) => {
    setCreateOpen(false);
    setReload((current) => current + 1);
    notifyDataChanged();

    const parts = [`تم إنشاء “${report.course.title}”`];
    if (report.assigned) parts.push(`تم تعيينه لـ ${plural(report.assigned, 'متدرّب')}`);
    if (report.alreadyOpen) parts.push(`كان مفتوحًا بالفعل لدى ${plural(report.alreadyOpen, 'متدرّب')}`);
    if (report.questions) parts.push(`تمت إضافة ${plural(report.questions, 'سؤال')}`);
    if (report.paths.length) parts.push(`في ${report.paths.join('، ')}`);
    const summary = parts.join(' · ');

    if (report.failures.length) {
      const detail = report.failures.slice(0, 2).join('؛ ');
      const extra = report.failures.length > 2 ? ` (+${report.failures.length - 2} أخرى)` : '';
      show(`${summary}. لم يكتمل: ${detail}${extra}`, 'error');
    } else {
      show(summary);
    }
  };

  // The shared selector assigns a course to users; opening it is just a matter
  // of describing the course for its context card.
  const openAssign = (course: CourseListItem) => {
    setAssignTarget({
      kind: 'course',
      id: course.id,
      title: course.title,
      description: course.description?.trim() || 'لا يوجد وصف.',
      metaLabel: `${
        course.defaultDurationDays === 1
          ? 'يوم واحد'
          : course.defaultDurationDays === 2
            ? 'يومان'
            : course.defaultDurationDays <= 10
              ? `${course.defaultDurationDays} أيام`
              : `${course.defaultDurationDays} يومًا`
      }`,
      metaIcon: 'calendar',
    });
  };

  // Assignment changes the row counts, so the report drives a reload and picks
  // between a clean and a partial result.
  const handleAssigned = (report: AssignmentReport) => {
    setAssignTarget(null);
    setReload((current) => current + 1);
    notifyDataChanged();

    const parts = [`“${report.title}”`];
    if (report.assigned) parts.push(`تم تعيينه لـ ${plural(report.assigned, 'متدرّب')}`);
    const changed = parts.length > 1;
    if (report.alreadyAssigned) {
      parts.push(`كان موجودًا بالفعل لدى ${plural(report.alreadyAssigned, 'متدرّب')}`);
    }
    const summary = changed ? parts.join(' · ') : `لا توجد تعيينات جديدة لـ ${parts[0]}`;

    if (report.failures.length) {
      const detail = report.failures.slice(0, 2).join('؛ ');
      const extra = report.failures.length > 2 ? ` (+${report.failures.length - 2} أخرى)` : '';
      show(`${summary}. لم يكتمل: ${detail}${extra}`, 'error');
    } else {
      show(summary);
    }
  };

  const total = meta?.total ?? 0;
  const pageCount = Math.max(1, meta?.pageCount ?? 1);
  const start = (page - 1) * PAGE_SIZE;

  return (
    <>
      <section className="course-hero" aria-labelledby="coursePageTitle">
        <div className="course-hero-copy">
          <div className="course-breadcrumb">
            <Link to="/dashboard">لوحة التحكم</Link>
            <Icon name="chevron" />
            <span>الكورسات</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> إدارة الكورسات
          </div>
          <h1 id="coursePageTitle">
            الكورسات<span className="title-period">.</span>
          </h1>
          <p>أنشئ الكورسات التدريبية لفريق الصيدلية ونظّمها وأدرها.</p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="sparkles" />
            </span>
            مكان واحد منظّم لكل رحلة تعليمية.
          </div>
        </div>
        <div className="course-illustration" aria-hidden="true">
          <svg viewBox="0 0 370 190" role="img">
            <defs>
              <linearGradient id="courseBottle" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#FFFFFF" />
                <stop offset="1" stopColor="#F5E5D4" />
              </linearGradient>
              <linearGradient id="courseCapsule" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#FFA45E" />
                <stop offset="1" stopColor="#E97832" />
              </linearGradient>
            </defs>
            <circle cx="218" cy="94" r="84" fill="#F9EFE4" />
            <circle cx="281" cy="113" r="63" fill="#E8F0E2" />
            <path d="M214 144C187 102 194 66 216 37c13 37 13 67-2 107Z" fill="#62875E" />
            <path d="M222 130C220 96 198 75 170 70c6 29 24 50 52 60Z" fill="#86A57A" />
            <path d="M254 142c11-38 37-58 68-56-12 29-34 48-68 56Z" fill="#477451" />
            <path d="M276 147c17-24 39-34 62-28-16 20-35 29-62 28Z" fill="#91AC7F" />
            <path d="M54 143h167a8 8 0 0 1 8 8v14H62a8 8 0 0 1-8-8Z" fill="#DDE8D8" stroke="#477451" strokeWidth="2" />
            <path d="M71 145v17M83 145v17" stroke="#A4B99B" strokeWidth="2" />
            <path d="M65 120h166a8 8 0 0 1 8 8v13H73a8 8 0 0 1-8-8Z" fill="#FFFDF8" stroke="#C3AF9C" strokeWidth="2" />
            <path d="M83 123v15M94 123v15" stroke="#E4D5C6" strokeWidth="2" />
            <path d="M74 98h153a8 8 0 0 1 8 8v12H82a8 8 0 0 1-8-8Z" fill="#F4D8BD" stroke="#D4B08B" strokeWidth="2" />
            <path d="M91 101v14M102 101v14" stroke="#D4B08B" strokeWidth="2" />
            <g transform="translate(250 15)">
              <rect x="22" y="0" width="43" height="22" rx="4" fill="#E97832" />
              <path d="M29 3v8M36 3v8M43 3v8M50 3v8M57 3v8" stroke="#BE551F" strokeWidth="2" />
              <rect x="12" y="19" width="64" height="99" rx="17" fill="url(#courseBottle)" stroke="#E5D5C1" strokeWidth="2" />
              <rect x="23" y="48" width="42" height="39" rx="7" fill="#E97832" />
              <path d="M42 56v23M30 67h24" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" />
              <path d="M19 29h50" stroke="#FFFFFF" strokeOpacity=".85" strokeWidth="3" />
            </g>
            <g transform="rotate(-28 115 62)">
              <rect x="85" y="42" width="62" height="27" rx="13.5" fill="url(#courseCapsule)" />
              <path d="M116 43v25" stroke="#FFFFFF" strokeWidth="2.5" strokeOpacity=".85" />
            </g>
            <circle cx="45" cy="48" r="4" fill="#E97832" opacity=".65" />
            <circle cx="311" cy="40" r="5" fill="#D7AC7E" />
            <circle cx="331" cy="149" r="3" fill="#E97832" opacity=".65" />
          </svg>
        </div>
      </section>

      <section className="course-panel" aria-label="قائمة الكورسات">
        <div className="course-toolbar">
          <div className="course-filters" role="group" aria-label="تصفية الكورسات حسب الحالة">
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
          <div className="course-toolbar-actions">
            <label className="course-search" htmlFor="courseSearch">
              <Icon name="search" />
              <input
                id="courseSearch"
                name="coursesPageSearch"
                ref={searchRef}
                type="search"
                dir="auto"
                placeholder="ابحث في الكورسات…"
                autoComplete="off"
                maxLength={120}
                // readOnly stops Chrome from offering its saved-email autofill here.
                readOnly
                onFocus={(event) => event.target.removeAttribute('readonly')}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
              <span className="search-shortcut">/</span>
            </label>
            <button
              className="create-course-button"
              type="button"
              onClick={() => setCreateOpen(true)}
            >
              <Icon name="plus" />
              <span>إنشاء كورس جديد</span>
            </button>
          </div>
        </div>

        <div className="course-table" aria-live="polite">
          {error ? (
            <div className="dashboard-error" role="alert">
              <Icon name="close" />
              <span dir="auto">{error}</span>
            </div>
          ) : (
            <>
              <div className="course-table-head">
                <span className="course-number-head">#</span>
                {SORTS.map((sort) => {
                  const active = sortKey === sort.key;
                  return (
                    <button
                      key={sort.key}
                      type="button"
                      className={`sort-heading${active ? ' is-sorted' : ''}`}
                      onClick={() => toggleSort(sort.key)}
                    >
                      {sort.label}{' '}
                      <span className="sort-symbol">{active ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                    </button>
                  );
                })}
                <span className="actions-heading">الإجراءات</span>
              </div>

              {loading ? (
                <div className="requests-loading">جارٍ تحميل الكورسات…</div>
              ) : (
                sorted.length > 0 && (
                  <div className="course-rows">
                    {sorted.map((course, index) => {
                      const visual = courseVisual(course.id);
                      const days =
                        course.defaultDurationDays <= 2
                          ? 'يوم'
                          : course.defaultDurationDays <= 10
                            ? 'أيام'
                            : 'يومًا';
                      return (
                        <article key={course.id} className="course-row">
                          <span className="course-number">{start + index + 1}</span>
                          <div className="course-main">
                            <span className={`course-category-icon ${visual.tone}`}>
                              <Icon name={visual.icon} />
                            </span>
                            <div className="course-title-copy">
                              <strong dir="auto">{course.title}</strong>
                              <span dir="auto">معرّف الكورس · {course.id.toUpperCase()}</span>
                            </div>
                          </div>
                          <div className="course-users">
                            <Icon name="users" />
                            <strong>{course.assignmentCount.toLocaleString('ar-EG-u-nu-latn')}</strong>
                          </div>
                          <div className="course-duration">
                            <Icon name="calendar" />
                            <span>
                              {course.defaultDurationDays} {days}
                            </span>
                          </div>
                          <div className="course-status-cell">
                            <span className={`course-status status-${course.status.toLowerCase()}`}>
                              {course.status === 'DRAFT'
                                ? 'مسودة'
                                : course.status === 'PUBLISHED'
                                  ? 'منشور'
                                  : 'مؤرشف'}
                            </span>
                          </div>
                          <div className="course-actions">
                            <button
                              className="course-action action-review"
                              type="button"
                              onClick={() => setReviewCourseId(course.id)}
                            >
                              <Icon name="eye" />
                              <span>مراجعة</span>
                            </button>
                            <button
                              className="course-action action-assign"
                              type="button"
                              onClick={() => openAssign(course)}
                            >
                              <Icon name="users" />
                              <span>تعيين</span>
                            </button>
                            <button
                              type="button"
                              className="course-more"
                              aria-label={`إجراءات إضافية لـ ${course.title}`}
                              onClick={() => comingSoon('المزيد من إجراءات الكورس')}
                            >
                              <Icon name="more" />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )
              )}

              {!loading && sorted.length === 0 && (
                <div className="course-empty-state">
                  <span className="empty-state-icon">
                    <Icon name="search" />
                  </span>
                  <strong>لا توجد نتائج</strong>
                  <p>جرّب عنوان كورس آخر أو اختر تصفية مختلفة للحالة.</p>
                  <button type="button" className="clear-filters-button" onClick={clearFilters}>
                    مسح البحث والتصفية
                  </button>
                </div>
              )}
            </>
          )}

          <footer className="course-table-footer">
            <span>
              {total === 0
                ? 'لا توجد كورسات مطابقة لبحثك'
                : `عرض ${start + 1}–${Math.min(start + PAGE_SIZE, total)} من ${
                    total === 1
                      ? 'كورس واحد'
                      : total === 2
                        ? 'كورسان'
                        : total <= 10
                          ? `${total} كورسات`
                          : `${total} كورسًا`
                  }`}
            </span>
            {total > 0 && (
              <nav className="pagination" aria-label="صفحات قائمة الكورسات">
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
                      className={`page-number${number === page ? ' is-active' : ''}`}
                      aria-current={number === page ? 'page' : undefined}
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
        </div>
      </section>

      <footer className="page-footer course-footer">
        <span>
          بوابة التعلُّم الصيدلي <span aria-hidden="true">·</span> إدارة الكورسات
        </span>
        <span>
          <i /> يجب حفظ كل تغييرات الكورسات قبل المغادرة
        </span>
      </footer>

      <CreateCourseModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSuccess={handleCreated}
      />

      <AssignmentModal
        target={assignTarget}
        onClose={() => setAssignTarget(null)}
        onSuccess={handleAssigned}
      />

      <CourseDetailsModal
        open={reviewCourseId !== null}
        courseId={reviewCourseId}
        onClose={() => setReviewCourseId(null)}
        onUpdated={() => {
          // Item-level edits keep the dialog open; a course delete closes itself.
          setReload((n) => n + 1);
          notifyDataChanged();
        }}
      />

      {toastNode}
    </>
  );
}
