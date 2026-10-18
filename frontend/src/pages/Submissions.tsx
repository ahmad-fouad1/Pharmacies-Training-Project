import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import WhatsAppButton from '../components/ui/WhatsAppButton';
import { useToast } from '../components/ui/Toast';
import { notifyDataChanged } from '../lib/events';
import type {
  PaginationMeta,
  SubmissionAttachment,
  SubmissionDetail,
  SubmissionListItem,
  SubmissionReviewStatus,
} from '../types';

const PAGE_SIZE = 10;
const MAX_REVIEW_TEXT = 2000;
const MIN_REVIEW_TEXT = 3;
const AVATAR_TONES = ['avatar-peach', 'avatar-sage', 'avatar-rose'];

type StatusFilter = 'ALL' | SubmissionReviewStatus;
type ToastFn = (message: string, tone?: 'success' | 'error') => void;

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'NOT_REVIEWED', label: 'Not reviewed' },
  { value: 'REVIEWED', label: 'Reviewed' },
];

const STATUS_META: Record<SubmissionReviewStatus, { label: string; tone: string }> = {
  NOT_REVIEWED: { label: 'Not reviewed', tone: 'pending' },
  REVIEWED: { label: 'Reviewed', tone: 'reviewed' },
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatTimestamp(value: string) {
  return new Date(value).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatGrade(grade: number) {
  return Number.isInteger(grade) ? grade.toFixed(0) : parseFloat(grade.toFixed(2)).toString();
}

function fileSize(bytes: number) {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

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
  const reviewRef = useRef<HTMLDialogElement>(null);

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
          setError(err instanceof Error ? err.message : 'Unable to load submissions.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, page, reload]);

  const openReview = (id: string) => {
    setReviewId(id);
    reviewRef.current?.showModal();
  };

  const closeReview = useCallback(() => {
    reviewRef.current?.close();
    setReviewId('');
  }, []);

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
            <Link to="/dashboard">Dashboard</Link>
            <Icon name="chevron" />
            <span>Review submissions</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> QUALITY ASSURANCE
          </div>
          <h1 id="submissionsPageTitle">
            Review submissions<span className="title-period">.</span>
          </h1>
          <p>Read the work your team hands in, then give a grade and a note worth learning from.</p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="review" />
            </span>
            {counts.NOT_REVIEWED > 0
              ? `${counts.NOT_REVIEWED} submission${counts.NOT_REVIEWED === 1 ? '' : 's'} waiting for review.`
              : 'Nothing is waiting — every submission has been reviewed.'}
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

      <section className="course-panel" aria-label="Submission queue">
        <div className="course-toolbar">
          <div className="course-filters" role="group" aria-label="Filter submissions by status">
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
              <span>{error}</span>
            </div>
          ) : (
            <>
              <div className="rv-table-head" aria-hidden="true">
                <span>Student</span>
                <span>Course</span>
                <span>Submitted</span>
                <span>Files</span>
                <span>Status</span>
                <span className="rv-heading-end">Review</span>
              </div>

              {loading ? (
                <div className="requests-loading">Loading submissions…</div>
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
                            <strong>{row.student.name}</strong>
                            <span>{row.student.phone}</span>
                          </div>
                        </div>
                        <div className="rv-course">
                          <Icon name="book" />
                          <span>{row.course.title}</span>
                        </div>
                        <div className="rv-submitted">
                          <Icon name="clock" />
                          <span>{formatTimestamp(row.submittedAt)}</span>
                        </div>
                        <div className="rv-files">
                          <span title="Images">
                            <Icon name="file" />
                            {row.imageCount}
                          </span>
                          <span title="Voice notes">
                            <Icon name="mic" />
                            {row.voiceCount}
                          </span>
                        </div>
                        <div className="rv-status-cell">
                          <span className={`rv-status rv-status-${status.tone}`}>{status.label}</span>
                          {row.review && (
                            <small className="rv-grade-inline">
                              Grade {formatGrade(row.review.grade)}
                            </small>
                          )}
                        </div>
                        <div className="rv-action-cell">
                          <button
                            type="button"
                            className="course-action action-review"
                            onClick={() => openReview(row.id)}
                          >
                            <Icon name={row.status === 'REVIEWED' ? 'edit' : 'eye'} />
                            <span>{row.status === 'REVIEWED' ? 'Re-review' : 'Review'}</span>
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
                      ? 'Nothing waiting'
                      : 'No submissions found'}
                  </strong>
                  <p>
                    {statusFilter === 'NOT_REVIEWED'
                      ? 'Every submission has been reviewed. Great work.'
                      : 'Try a different status filter.'}
                  </p>
                </div>
              )}

              <footer className="course-table-footer">
                <span>
                  {total === 0
                    ? 'No submissions to show'
                    : `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, total)} of ${total} submission${total === 1 ? '' : 's'}`}
                </span>
                {total > 0 && (
                  <nav className="pagination" aria-label="Submission pages">
                    <button
                      type="button"
                      className="page-control"
                      aria-label="Previous page"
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
                      aria-label="Next page"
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
        <span>Pharmacy Learning Portal</span>
        <span>
          <i /> Feedback that helps people grow
        </span>
      </footer>

      <dialog ref={reviewRef} className="request-dialog rv-dialog" onClose={closeReview}>
        {reviewId && (
          <ReviewDialog
            submissionId={reviewId}
            show={show}
            onClose={closeReview}
            onReviewed={handleReviewed}
          />
        )}
      </dialog>

      {toastNode}
    </>
  );
}

function ReviewDialog({
  submissionId,
  show,
  onClose,
  onReviewed,
}: {
  submissionId: string;
  show: ToastFn;
  onClose: () => void;
  onReviewed: () => void;
}) {
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [gradeInput, setGradeInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setDetail(null);
    setUrls({});
    setFailed({});

    api
      .getSubmission(submissionId)
      .then((result) => {
        if (cancelled) return;
        setDetail(result);
        setGradeInput(result.review ? String(result.review.grade) : '');
        setTextInput(result.review?.textReview ?? '');

        for (const attachment of result.attachments) {
          api
            .loadSubmissionAttachment(submissionId, attachment.id)
            .then((blob) => {
              if (cancelled) return;
              console.log('Loaded attachment:', {
                id: attachment.id,
                type: attachment.type,
                fileName: attachment.fileName,
                blobType: blob.type,
                blobSize: blob.size,
              });
              const url = URL.createObjectURL(blob);
              urlsRef.current.push(url);
              setUrls((current) => ({ ...current, [attachment.id]: url }));
            })
            .catch((err) => {
              if (!cancelled) {
                console.error('Failed to load attachment:', attachment.id, err);
                setFailed((current) => ({ ...current, [attachment.id]: true }));
              }
            });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'That submission could not be loaded.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      urlsRef.current = [];
    };
  }, [submissionId]);

  const submitReview = async () => {
    const raw = gradeInput.trim();
    if (raw === '') {
      show('Enter a grade before saving the review.', 'error');
      return;
    }
    const grade = Number(raw);
    if (Number.isNaN(grade) || grade < 0 || grade > 100) {
      show('Grade must be a number between 0 and 100.', 'error');
      return;
    }
    if (Math.abs(grade * 100 - Math.round(grade * 100)) > 1e-9) {
      show('Grade supports at most two decimal places.', 'error');
      return;
    }

    const trimmed = textInput.trim();
    if (trimmed !== '' && trimmed.length < MIN_REVIEW_TEXT) {
      show(`A written review needs at least ${MIN_REVIEW_TEXT} characters, or leave it empty.`, 'error');
      return;
    }
    if (trimmed.length > MAX_REVIEW_TEXT) {
      show(`A written review can be at most ${MAX_REVIEW_TEXT} characters.`, 'error');
      return;
    }

    setSubmitting(true);
    try {
      const isReReview = detail?.review !== null && detail?.review !== undefined;
      await api.reviewSubmission(submissionId, {
        grade,
        textReview: trimmed === '' ? null : trimmed,
      });
      show(isReReview ? 'Review updated.' : 'Submission reviewed.');
      onReviewed();
    } catch (err) {
      show(err instanceof Error ? err.message : 'That review could not be saved.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const images = detail?.attachments.filter((item) => item.type === 'IMAGE') ?? [];
  const voices = detail?.attachments.filter((item) => item.type === 'VOICE') ?? [];
  const isReReview = detail?.review !== null && detail?.review !== undefined;

  return (
    <>
      <div className="dialog-header">
        <div className="dialog-mark">
          <Icon name="review" />
        </div>
        <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>

      <div className="dialog-content">
        <div className="dialog-eyebrow">SUBMISSION REVIEW</div>
        <h2>{detail ? detail.course.title : 'Submission'}</h2>

        {loading ? (
          <div className="requests-loading">Loading submission…</div>
        ) : error || !detail ? (
          <div className="rv-error" role="alert">
            <Icon name="close" />
            <span>{error || 'That submission could not be loaded.'}</span>
          </div>
        ) : (
          <>
            <div className="rv-meta">
              <div className="rv-person">
                <span className="request-avatar avatar-peach">{initials(detail.student.name)}</span>
                <div>
                  <strong>{detail.student.name}</strong>
                  <span>{detail.student.phone}</span>
                </div>
              </div>
              <div className="rv-meta-facts">
                <span className={`rv-status rv-status-${STATUS_META[detail.status].tone}`}>
                  {STATUS_META[detail.status].label}
                </span>
                <span className="rv-meta-date">
                  <Icon name="clock" />
                  {formatTimestamp(detail.submittedAt)}
                </span>
              </div>
            </div>

            <div className="dialog-user-contact">
              <WhatsAppButton phoneNumber={detail.student.phone} label="Contact on WhatsApp" />
            </div>

            <div className="rv-section">
              <div className="rv-section-head">
                <h3>Submitted work</h3>
                <span>
                  {images.length} image{images.length === 1 ? '' : 's'} ·{' '}
                  {voices.length} voice note{voices.length === 1 ? '' : 's'}
                </span>
              </div>

              {detail.attachments.length === 0 ? (
                <p className="rv-media-empty">This submission has no files.</p>
              ) : (
                <>
                  {images.length > 0 && (
                    <div className="rv-gallery">
                      {images.map((attachment) => (
                        <MediaImage
                          key={attachment.id}
                          attachment={attachment}
                          url={urls[attachment.id]}
                          failed={Boolean(failed[attachment.id])}
                        />
                      ))}
                    </div>
                  )}
                  {voices.length > 0 && (
                    <ul className="rv-voice-list">
                      {voices.map((attachment) => (
                        <VoiceRow
                          key={attachment.id}
                          attachment={attachment}
                          url={urls[attachment.id]}
                          failed={Boolean(failed[attachment.id])}
                        />
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>

            {detail.review && (
              <div className="rv-existing">
                <span className="rv-existing-score">{formatGrade(detail.review.grade)}</span>
                <div>
                  <strong>Already reviewed</strong>
                  <small>{formatTimestamp(detail.review.updatedAt)}</small>
                  {detail.review.textReview && <p>“{detail.review.textReview}”</p>}
                </div>
              </div>
            )}

            <div className="rv-form">
              <div className="rv-section-head">
                <h3>{isReReview ? 'Update the review' : 'Grade this submission'}</h3>
              </div>
              <div className="rv-form-row">
                <label className="rv-field rv-field-grade">
                  <span>Grade (0–100)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.01}
                    inputMode="decimal"
                    placeholder="e.g. 88"
                    value={gradeInput}
                    onChange={(event) => setGradeInput(event.target.value)}
                  />
                  <small>Up to two decimal places.</small>
                </label>
                <label className="rv-field rv-field-text">
                  <span>Written review (optional)</span>
                  <textarea
                    maxLength={MAX_REVIEW_TEXT}
                    rows={4}
                    placeholder="What was strong, and what could be better?"
                    value={textInput}
                    onChange={(event) => setTextInput(event.target.value)}
                  />
                  <small>
                    {textInput.trim().length}/{MAX_REVIEW_TEXT} · leave empty for no comment.
                  </small>
                </label>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="dialog-actions">
        <button type="button" className="button button-outline" onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          className="button button-accept"
          disabled={submitting || loading || !detail}
          onClick={() => void submitReview()}
        >
          <Icon name={isReReview ? 'edit' : 'check'} />
          {submitting ? 'Saving…' : isReReview ? 'Update review' : 'Save review'}
        </button>
      </div>
    </>
  );
}

function MediaImage({
  attachment,
  url,
  failed,
}: {
  attachment: SubmissionAttachment;
  url: string | undefined;
  failed: boolean;
}) {
  return (
    <figure className="rv-media">
      {failed ? (
        <div className="rv-media-fallback">
          <Icon name="close" />
          <span>Image unavailable</span>
        </div>
      ) : url ? (
        <a
          className="rv-image-link"
          href={url}
          target="_blank"
          rel="noreferrer"
          title="Open full size"
        >
          <img className="rv-image" src={url} alt={attachment.fileName ?? 'Submission image'} />
        </a>
      ) : (
        <div className="rv-media-loading">
          <span className="rv-spinner" />
          Loading…
        </div>
      )}
      <figcaption>
        <span title={attachment.fileName ?? 'Image'}>{attachment.fileName ?? 'Image'}</span>
        <span>{fileSize(attachment.fileSizeBytes)}</span>
      </figcaption>
    </figure>
  );
}

function VoiceRow({
  attachment,
  url,
  failed,
}: {
  attachment: SubmissionAttachment;
  url: string | undefined;
  failed: boolean;
}) {
  const handleAudioError = (event: React.SyntheticEvent<HTMLAudioElement>) => {
    const audio = event.currentTarget;
    console.error('Audio playback error:', {
      error: audio.error,
      errorCode: audio.error?.code,
      errorMessage: audio.error?.message,
      src: audio.src,
      networkState: audio.networkState,
      readyState: audio.readyState,
    });
  };

  return (
    <li className="rv-voice">
      <span className="rv-file-icon">
        <Icon name="mic" />
      </span>
      <div className="rv-voice-copy">
        <strong title={attachment.fileName ?? 'Voice note'}>
          {attachment.fileName ?? 'Voice note'}
        </strong>
        <span>
          Voice{attachment.durationSeconds ? ` · ${attachment.durationSeconds}s` : ''} ·{' '}
          {fileSize(attachment.fileSizeBytes)}
        </span>
      </div>
      {failed ? (
        <span className="rv-media-error">Unavailable</span>
      ) : url ? (
        <audio 
          className="rv-audio" 
          controls 
          preload="auto" 
          src={url}
          onError={handleAudioError}
        >
          Your browser cannot play this recording.
        </audio>
      ) : (
        <span className="rv-media-loading rv-media-loading-inline">
          <span className="rv-spinner" />
          Loading…
        </span>
      )}
    </li>
  );
}
