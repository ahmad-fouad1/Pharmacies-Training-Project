import { useEffect, useRef, useState } from 'react';

import { api, ApiError } from '../../services/api/client';
import { Icon } from '../../components/ui/Icons';
import WhatsAppButton from '../../components/ui/WhatsAppButton';
import { notifyDataChanged } from '../../lib/events';
import type {
  SubmissionAttachment,
  SubmissionDetail,
  SubmissionReviewStatus,
} from '../../types';

const MAX_REVIEW_TEXT = 2000;
const MIN_REVIEW_TEXT = 3;

export const STATUS_META: Record<SubmissionReviewStatus, { label: string; tone: string }> = {
  NOT_REVIEWED: { label: 'لم تُراجع', tone: 'pending' },
  REVIEWED: { label: 'تمت المراجعة', tone: 'reviewed' },
};

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatTimestamp(value: string) {
  return new Date(value).toLocaleString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatGrade(grade: number) {
  return Number(grade.toFixed(2)).toLocaleString('ar-EG-u-nu-latn', {
    maximumFractionDigits: 2,
    useGrouping: false,
  });
}

function fileSize(bytes: number) {
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('ar-EG-u-nu-latn')} كيلوبايت`;
}

interface ReviewDialogProps {
  submissionId: string;
  show: (message: string, tone?: 'success' | 'error') => void;
  onClose: () => void;
  onReviewed: () => void;
}

/**
 * The submission review dialog, shared by the review queue and the statistics
 * page. It owns its `<dialog>` and opens on mount, so the host only has to mount
 * it with a submission id and unmount it on close.
 */
export default function ReviewDialog({
  submissionId,
  show,
  onClose,
  onReviewed,
}: ReviewDialogProps) {
  const [detail, setDetail] = useState<SubmissionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const [gradeInput, setGradeInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [redoing, setRedoing] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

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
          setError(err instanceof ApiError ? err.message : 'تعذّر تحميل التسليم.');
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
      show('أدخل الدرجة قبل حفظ المراجعة.', 'error');
      return;
    }
    const grade = Number(raw);
    if (Number.isNaN(grade) || grade < 0 || grade > 100) {
      show('يجب أن تكون الدرجة رقمًا بين 0 و100.', 'error');
      return;
    }
    if (Math.abs(grade * 100 - Math.round(grade * 100)) > 1e-9) {
      show('تقبل الدرجة منزلتين عشريتين كحد أقصى.', 'error');
      return;
    }

    const trimmed = textInput.trim();
    if (trimmed !== '' && trimmed.length < MIN_REVIEW_TEXT) {
      show(`يجب ألا تقل المراجعة المكتوبة عن ${MIN_REVIEW_TEXT} أحرف، أو اتركها فارغة.`, 'error');
      return;
    }
    if (trimmed.length > MAX_REVIEW_TEXT) {
      show(`يجب ألا تتجاوز المراجعة المكتوبة ${MAX_REVIEW_TEXT} حرف.`, 'error');
      return;
    }

    setSubmitting(true);
    try {
      const isReReview = detail?.review !== null && detail?.review !== undefined;
      await api.reviewSubmission(submissionId, {
        grade,
        textReview: trimmed === '' ? null : trimmed,
      });
      show(isReReview ? 'تم تحديث المراجعة.' : 'تمت مراجعة التسليم.');
      onReviewed();
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'تعذّر حفظ المراجعة.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRedo = async () => {
    if (!detail) return;
    // Confirm with admin before proceeding
    if (!confirm(`سيؤدي هذا إلى حذف التسليم وإعادة ضبط المهمّة للمتدرّب ⁨${detail.student.name}⁩. هل تريد المتابعة؟`)) {
      return;
    }

    setRedoing(true);
    try {
      await api.redoSubmission(submissionId);
      show('تم حذف التسليم وإعادة ضبط المهمّة لإعادتها.');
      notifyDataChanged();
      onClose();
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'تعذّرت إعادة المهمّة.', 'error');
    } finally {
      setRedoing(false);
    }
  };

  const images = detail?.attachments.filter((item) => item.type === 'IMAGE') ?? [];
  const voices = detail?.attachments.filter((item) => item.type === 'VOICE') ?? [];
  const isReReview = detail?.review !== null && detail?.review !== undefined;

  return (
    <dialog ref={dialogRef} className="request-dialog rv-dialog" onClose={onClose}>
      <div className="dialog-header">
        <div className="dialog-mark">
          <Icon name="review" />
        </div>
        <button type="button" className="icon-button" aria-label="إغلاق" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>

      <div className="dialog-content">
        <div className="dialog-eyebrow">مراجعة التسليم</div>
        <h2 dir="auto">{detail ? detail.course.title : 'التسليم'}</h2>

        {loading ? (
          <div className="requests-loading">جارٍ تحميل التسليم…</div>
        ) : error || !detail ? (
          <div className="rv-error" role="alert">
            <Icon name="close" />
            <span>{error || 'تعذّر تحميل التسليم.'}</span>
          </div>
        ) : (
          <>
            <div className="rv-meta">
              <div className="rv-person">
                <span className="request-avatar avatar-peach"><bdi dir="auto">{initials(detail.student.name)}</bdi></span>
                <div>
                  <strong dir="auto">{detail.student.name}</strong>
                  <span><bdi dir="ltr">{detail.student.phone}</bdi></span>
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
              <WhatsAppButton phoneNumber={detail.student.phone} label="التواصل عبر واتساب" />
            </div>

            <div className="rv-section">
              <div className="rv-section-head">
                <h3>العمل المُسلَّم</h3>
                <span>
                  {images.length} صورة ·{' '}
                  {voices.length} تسجيل صوتي
                </span>
              </div>

              {detail.attachments.length === 0 ? (
                <p className="rv-media-empty">لا توجد مرفقات في هذا التسليم.</p>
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
                  <strong>تمت المراجعة</strong>
                  <small>{formatTimestamp(detail.review.updatedAt)}</small>
                  {detail.review.textReview && <p dir="auto">“{detail.review.textReview}”</p>}
                </div>
              </div>
            )}

            <div className="rv-form">
              <div className="rv-section-head">
                <h3>{isReReview ? 'تحديث المراجعة' : 'تقييم هذا التسليم'}</h3>
              </div>
              <div className="rv-form-row">
                <label className="rv-field rv-field-grade">
                  <span>الدرجة (<bdi dir="ltr">0–100</bdi>)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.01}
                    inputMode="decimal"
                    placeholder="مثلًا: 88"
                    value={gradeInput}
                    onChange={(event) => setGradeInput(event.target.value)}
                  />
                  <small>منزلتان عشريتان كحد أقصى.</small>
                </label>
                <label className="rv-field rv-field-text">
                  <span>مراجعة مكتوبة (اختياري)</span>
                  <textarea
                    dir="auto"
                    maxLength={MAX_REVIEW_TEXT}
                    rows={4}
                    placeholder="ما نقاط القوة وما الذي يمكن تحسينه؟"
                    value={textInput}
                    onChange={(event) => setTextInput(event.target.value)}
                  />
                  <small>
                    <bdi dir="ltr">{textInput.trim().length}/{MAX_REVIEW_TEXT}</bdi> · اتركه فارغًا إن لم ترغب في التعليق.
                  </small>
                </label>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="dialog-actions">
        <button type="button" className="button button-outline" onClick={onClose}>
          إغلاق
        </button>
        <button
          type="button"
          className="button button-danger"
          disabled={redoing || loading || !detail}
          onClick={() => void handleRedo()}
        >
          <Icon name="trash" />
          {redoing ? 'جارٍ إعادة الضبط…' : 'إعادة'}
        </button>
        <button
          type="button"
          className="button button-accept"
          disabled={submitting || loading || !detail}
          onClick={() => void submitReview()}
        >
          <Icon name={isReReview ? 'edit' : 'check'} />
          {submitting ? 'جارٍ الحفظ…' : isReReview ? 'تحديث المراجعة' : 'حفظ المراجعة'}
        </button>
      </div>
    </dialog>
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
          <span>الصورة غير متاحة</span>
        </div>
      ) : url ? (
        <a
          className="rv-image-link"
          href={url}
          target="_blank"
          rel="noreferrer"
          title="فتح بالحجم الكامل"
        >
          <img className="rv-image" src={url} alt={attachment.fileName ?? 'صورة التسليم'} />
        </a>
      ) : (
        <div className="rv-media-loading">
          <span className="rv-spinner" />
          جارٍ التحميل…
        </div>
      )}
      <figcaption>
        <span dir="auto" title={attachment.fileName ?? 'صورة'}>{attachment.fileName ?? 'صورة'}</span>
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
        <strong dir="auto" title={attachment.fileName ?? 'تسجيل صوتي'}>
          {attachment.fileName ?? 'تسجيل صوتي'}
        </strong>
        <span>
          تسجيل صوتي{attachment.durationSeconds ? ` · ${attachment.durationSeconds.toLocaleString('ar-EG-u-nu-latn')} ثانية` : ''} ·{' '}
          {fileSize(attachment.fileSizeBytes)}
        </span>
      </div>
      {failed ? (
        <span className="rv-media-error">غير متاح</span>
      ) : url ? (
        <audio 
          className="rv-audio" 
          controls 
          preload="auto" 
          src={url}
          onError={handleAudioError}
        >
          لا يستطيع متصفحك تشغيل هذا التسجيل الصوتي.
        </audio>
      ) : (
        <span className="rv-media-loading rv-media-loading-inline">
          <span className="rv-spinner" />
          جارٍ التحميل…
        </span>
      )}
    </li>
  );
}
