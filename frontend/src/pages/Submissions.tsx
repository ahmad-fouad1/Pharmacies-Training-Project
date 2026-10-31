import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import ReviewDialog, {
  STATUS_META,
  formatGrade,
  formatTimestamp,
  initials,
} from '../features/submissions/ReviewDialog';
import { notifyDataChanged } from '../lib/events';
import type { PaginationMeta, SubmissionListItem, SubmissionReviewStatus } from '../types';

const PAGE_SIZE = 10;
const AVATAR_TONES = ['avatar-peach', 'avatar-sage', 'avatar-rose'];

type StatusFilter = 'ALL' | SubmissionReviewStatus;

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'الكل' },
  { value: 'NOT_REVIEWED', label: 'لم تُراجع' },
  { value: 'REVIEWED', label: 'تمت المراجعة' },
];

export default function Submissions() {
  const { show, toastNode } = useToast();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('NOT_REVIEWED');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<SubmissionListItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [counts, setCounts] = useState<Record<StatusFilter, number>>({
    ALL: 0,
    NOT_REVIEWED: 0,
    REVIEWED: 0,
  });

  const [reviewId, setReviewId] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.listSubmissions({ pageSize: 1 }),
      api.listSubmissions({ status: 'NOT_REVIEWED', pageSize: 1 }),
      api.listSubmissions({ status: 'REVIEWED', pageSize: 1 }),
    ])
      .then(([all, pending, reviewed]) => {
        if (cancelled) return;
        setCounts({
          ALL: all.meta.total,
          NOT_REVIEWED: pending.meta.total,
          REVIEWED: reviewed.meta.total,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reload]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .listSubmissions({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (cancelled) return;
        setRows(result.submissions);
        setMeta(result.meta);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'تعذّر تحميل التسليمات.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, page, reload]);

  const closeReview = useCallback(() => setReviewId(''), []);

  const handleReviewed = useCallback(() => {
    notifyDataChanged();
    setReload((current) => current + 1);
    closeReview();
  }, [closeReview]);

  const total = meta?.total ?? 0;
  const pageCount = Math.max(1, meta?.pageCount ?? 1);
  const start = (page - 1) * PAGE_SIZE;

  return (
    <>
      <section className="course-hero" aria-labelledby="submissionsPageTitle">
        <div className="course-hero-copy">
          <div className="course-breadcrumb">
            <Link to="/dashboard">لوحة التحكم</Link>
            <Icon name="chevron" />
            <span>مراجعة التسليمات</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> ضمان الجودة
          </div>
          <h1 id="submissionsPageTitle">
            مراجعة التسليمات<span className="title-period">.</span>
          </h1>
          <p>راجع أعمال فريقك المسلَّمة، ثم أضف الدرجة وملاحظة يستفيد منها المتدرّب.</p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="review" />
            </span>
            {counts.NOT_REVIEWED === 1
              ? 'تسليم واحد بانتظار المراجعة.'
              : counts.NOT_REVIEWED === 2
                ? 'تسليمان بانتظار المراجعة.'
                : counts.NOT_REVIEWED >= 3 && counts.NOT_REVIEWED <= 10
                  ? `${counts.NOT_REVIEWED} تسليمات بانتظار المراجعة.`
                  : counts.NOT_REVIEWED > 10
                    ? `${counts.NOT_REVIEWED} تسليمًا بانتظار المراجعة.`
                    : 'لا يوجد ما ينتظر المراجعة — تمت مراجعة كل التسليمات.'}
          </div>
        </div>
        <div className="course-illustration" aria-hidden="true">
          <svg viewBox="0 0 370 190" role="img">
            <circle cx="222" cy="96" r="84" fill="#F9EFE4" />
            <circle cx="286" cy="118" r="62" fill="#E8F0E2" />
            <g transform="translate(38 34)">
              <rect x="0" y="0" width="150" height="120" rx="12" fill="#FFFDF8" stroke="#E0D3C3" strokeWidth="2" />
              <path d="M22 30h80M22 51h104M22 72h64" stroke="#DCC9B5" strokeWidth="7" strokeLinecap="round" />
              <circle cx="118" cy="96" r="20" fill="#E8F0E2" stroke="#7FA471" strokeWidth="2" />
              <path d="m109 96 6 6 11-13" stroke="#477451" strokeWidth="3" strokeLinecap="round" fill="none" />
            </g>
            <g transform="translate(226 26)">
              <rect x="0" y="0" width="104" height="104" rx="14" fill="#FFFDF8" stroke="#E0D3C3" strokeWidth="2" />
              <path d="M24 74V46M50 74V32M76 74V56" stroke="#E97832" strokeWidth="9" strokeLinecap="round" />
            </g>
            <circle cx="196" cy="150" r="6" fill="#E97832" />
            <circle cx="150" cy="26" r="5" fill="#D7AC7E" />
            <circle cx="330" cy="150" r="4" fill="#91B07F" />
          </svg>
        </div>
      </section>

      <section className="course-panel" aria-label="قائمة التسليمات">
        <div className="course-toolbar">
          <div className="course-filters" role="group" aria-label="تصفية التسليمات حسب الحالة">
            {STATUS_FILTERS.map((filter) => {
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
        </div>

        <div className="course-table" aria-live="polite">
          {error ? (
            <div className="dashboard-error" role="alert">
              <Icon name="close" />
              <span dir="auto">{error}</span>
            </div>
          ) : (
            <>
              <div className="rv-table-head" aria-hidden="true">
                <span>المتدرّب</span>
                <span>الكورس</span>
                <span>تاريخ التسليم</span>
                <span>الملفات</span>
                <span>الحالة</span>
                <span className="rv-heading-end">مراجعة</span>
              </div>

              {loading ? (
                <div className="requests-loading">جارٍ تحميل التسليمات…</div>
              ) : rows.length > 0 ? (
                <div className="rv-rows">
                  {rows.map((row, index) => {
                    const status = STATUS_META[row.status];
                    return (
                      <article key={row.id} className="rv-row">
                        <div className="rv-student">
                          <span className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                            {initials(row.student.name)}
                          </span>
                          <div className="rv-student-copy">
                            <strong dir="auto">{row.student.name}</strong>
                            <span dir="auto">{row.student.phone}</span>
                          </div>
                        </div>
                        <div className="rv-course">
                          <Icon name="book" />
                          <span dir="auto">{row.course.title}</span>
                        </div>
                        <div className="rv-submitted">
                          <Icon name="clock" />
                          <span>{formatTimestamp(row.submittedAt)}</span>
                        </div>
                        <div className="rv-files">
                          <span title="صور">
                            <Icon name="file" />
                            {row.imageCount}
                          </span>
                          <span title="تسجيلات صوتية">
                            <Icon name="mic" />
                            {row.voiceCount}
                          </span>
                        </div>
                        <div className="rv-status-cell">
                          <span className={`rv-status rv-status-${status.tone}`}>{status.label}</span>
                          {row.review && (
                            <small className="rv-grade-inline">
                              الدرجة {formatGrade(row.review.grade)}
                            </small>
                          )}
                        </div>
                        <div className="rv-action-cell">
                          <button
                            type="button"
                            className="course-action action-review"
                            onClick={() => setReviewId(row.id)}
                          >
                            <Icon name={row.status === 'REVIEWED' ? 'edit' : 'eye'} />
                            <span>{row.status === 'REVIEWED' ? 'إعادة المراجعة' : 'مراجعة'}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="course-empty-state">
                  <span className="empty-state-icon">
                    <Icon name={statusFilter === 'NOT_REVIEWED' ? 'check' : 'search'} />
                  </span>
                  <strong>
                    {statusFilter === 'NOT_REVIEWED'
                      ? 'لا يوجد ما ينتظر المراجعة'
                      : 'لا توجد نتائج'}
                  </strong>
                  <p>
                    {statusFilter === 'NOT_REVIEWED'
                      ? 'تمت مراجعة كل التسليمات. عمل رائع.'
                      : 'جرّب تصفية مختلفة للحالة.'}
                  </p>
                </div>
              )}

              <footer className="course-table-footer">
                <span>
                  {total === 0
                    ? 'لا توجد تسليمات لعرضها'
                    : `عرض ${start + 1}–${Math.min(start + PAGE_SIZE, total)} من ${
                        total === 1
                          ? 'تسليم واحد'
                          : total === 2
                            ? 'تسليمان'
                            : total <= 10
                              ? `${total} تسليمات`
                              : `${total} تسليمًا`
                      }`}
                </span>
                {total > 0 && (
                  <nav className="pagination" aria-label="صفحات التسليمات">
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
                      {Array.from({ length: pageCount }, (_, i) => i + 1).map((number) => (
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
            </>
          )}
        </div>
      </section>

      <footer className="page-footer">
        <span>بوابة التعلُّم الصيدلي</span>
        <span>
          <i /> ملاحظات تساعد على النمو
        </span>
      </footer>

      {reviewId && (
        <ReviewDialog
          submissionId={reviewId}
          show={show}
          onClose={closeReview}
          onReviewed={handleReviewed}
        />
      )}

      {toastNode}
    </>
  );
}
