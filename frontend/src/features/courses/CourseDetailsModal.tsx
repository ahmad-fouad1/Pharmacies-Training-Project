import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Icon } from '../../components/ui/Icons';
import { api, ApiError } from '../../services/api/client';
import AddQuestionDialog from './AddQuestionDialog';
import type {
  AdminAssignment,
  AdminQuestion,
  CourseCreateInput,
  CourseDetail,
  CourseStatus,
  PathCourseEntry,
} from '../../types';

interface Props {
  open: boolean;
  courseId: string | null;
  onClose: () => void;
  /** A change was saved: the caller refreshes its list, the dialog stays open. */
  onUpdated?: () => void;
}

const COURSE_STATUSES: CourseStatus[] = ['DRAFT', 'PUBLISHED', 'ARCHIVED'];
const COURSE_STATUS_LABELS: Record<CourseStatus, string> = {
  DRAFT: 'مسودة',
  PUBLISHED: 'منشور',
  ARCHIVED: 'مؤرشف',
};
/** The API caps page sizes at 100, so the panels show the first page of each list. */
const ROW_LIMIT = 100;

function formatCalendarDate(value: string): string {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('ar-EG-u-nu-latn');
}

interface EditForm {
  title: string;
  status: CourseStatus;
  description: string;
  defaultDurationDays: string;
  videoMinutes: string;
}

function formFromCourse(course: CourseDetail): EditForm {
  return {
    title: course.title,
    status: course.status,
    description: course.description ?? '',
    defaultDurationDays: String(course.defaultDurationDays),
    videoMinutes: course.videoDuration ? String(Math.round(course.videoDuration / 60)) : '',
  };
}

function videoMinutes(seconds: number | null): string {
  if (!seconds) return '—';
  return Math.round(seconds / 60).toLocaleString('ar-EG-u-nu-latn');
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_TONES = ['', 'cod-avatar-green', 'cod-avatar-rose'];
const PATH_DOT_TONES = ['cod-dot-green', 'cod-dot-orange', 'cod-dot-brown'];

// The API has no category, so avatars and path dots cycle deterministically from a stable id.
function toneFrom(seed: string, tones: string[]): string {
  let sum = 0;
  for (let index = 0; index < seed.length; index += 1) sum += seed.charCodeAt(index);
  return tones[sum % tones.length];
}

export default function CourseDetailsModal({ open, courseId, onClose, onUpdated }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [assignments, setAssignments] = useState<AdminAssignment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingQuestion, setAddingQuestion] = useState(false);
  /** Id of the row currently being mutated, so only its control locks. */
  const [busyId, setBusyId] = useState('');
  const [form, setForm] = useState<EditForm>({
    title: '',
    status: 'DRAFT',
    description: '',
    defaultDurationDays: '',
    videoMinutes: '',
  });

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open || !courseId) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setEditing(false);
    setBusyId('');
    setAddingQuestion(false);
    setCourse(null);
    setQuestions([]);
    setAssignments([]);
    Promise.all([
      api.getCourse(courseId),
      api.listCourseQuestions(courseId, { pageSize: ROW_LIMIT }),
      api.listAssignments({ courseId, pageSize: ROW_LIMIT }),
    ])
      .then(([courseResult, questionResult, assignmentResult]) => {
        if (cancelled) return;
        setCourse(courseResult.course);
        setForm(formFromCourse(courseResult.course));
        setQuestions(questionResult.questions);
        // Admins see all assignments including hidden ones
        setAssignments(assignmentResult.assignments);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'تعذّر تحميل تفاصيل الكورس.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, courseId]);

  const close = () => {
    setEditing(false);
    setAddingQuestion(false);
    setError('');
    onClose();
  };

  const handleClose = () => {
    if (saving || deleting) return;
    close();
  };

  const handleSave = async () => {
    if (!courseId || !course || saving) return;

    const title = form.title.trim();
    if (title.length < 3) {
      setError('يجب ألا يقل عنوان الكورس عن 3 أحرف.');
      return;
    }
    const days = Number(form.defaultDurationDays);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      setError('يجب أن تكون المدة الافتراضية عددًا صحيحًا بين 1 و365 يوم.');
      return;
    }
    const rawMinutes = form.videoMinutes.trim();
    const minutes = rawMinutes === '' ? null : Number(rawMinutes);
    if (minutes !== null && (!Number.isFinite(minutes) || minutes < 0)) {
      setError('يجب أن يكون الوقت التقديري للفيديو عددًا موجبًا من الدقائق.');
      return;
    }

    const input: Partial<CourseCreateInput> = {
      title,
      description: form.description.trim() || null,
      status: form.status,
      defaultDurationDays: days,
      videoDuration: minutes === null ? null : Math.round(minutes * 60),
    };

    setSaving(true);
    setError('');
    try {
      const { course: updated } = await api.updateCourse(courseId, input);
      setCourse((current) => (current ? { ...current, ...updated } : current));
      setForm((current) => ({ ...current, description: updated.description ?? '' }));
      setEditing(false);
      onUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر تحديث الكورس.');
    } finally {
      setSaving(false);
    }
  };

  const closeAddQuestion = () => {
    setAddingQuestion(false);
    // The trigger keeps focus when the window goes away, as it does on creation.
    addButtonRef.current?.focus({ preventScroll: true });
  };

  /** Re-reads the page so a new question lands in the server's checkpoint order. */
  const refreshQuestions = () => {
    if (!courseId) return;
    api
      .listCourseQuestions(courseId, { pageSize: ROW_LIMIT })
      .then((result) => {
        setQuestions(result.questions);
        setCourse((current) =>
          current
            ? {
                ...current,
                stats: { ...current.stats, questionCount: result.meta.total },
              }
            : current,
        );
        onUpdated?.();
      })
      .catch((err) => {
        setError(
          err instanceof ApiError
            ? err.message
            : 'تمت إضافة السؤال، لكن تعذّرت إعادة تحميل القائمة.',
        );
      });
  };

  const removeQuestion = async (question: AdminQuestion) => {
    if (!courseId || busyId || question.submissionCount > 0) return;
    if (!window.confirm(`هل تريد حذف هذا السؤال؟\n\n“\u2068${question.questionText}\u2069”`)) return;
    setBusyId(question.id);
    setError('');
    try {
      await api.deleteCourseQuestion(courseId, question.id);
      setQuestions((current) => current.filter((item) => item.id !== question.id));
      setCourse((current) =>
        current
          ? {
              ...current,
              stats: {
                ...current.stats,
                questionCount: Math.max(0, current.stats.questionCount - 1),
              },
            }
          : current,
      );
      onUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر حذف السؤال.');
    } finally {
      setBusyId('');
    }
  };

  const removeFromPath = async (path: { id: string; name: string }) => {
    if (!courseId || !course || busyId) return;
    if (!window.confirm(`هل تريد إزالة هذا الكورس من “\u2068${path.name}\u2069”؟`)) return;
    setBusyId(path.id);
    setError('');
    try {
      // PUT replaces the whole listing, so the path is read back and resent
      // without this course.
      const detail = await api.getLearningPath(path.id);
      const entries: PathCourseEntry[] = detail.courses
        .slice()
        .sort((a, b) => a.courseOrder - b.courseOrder)
        .filter((entry) => entry.course.id !== courseId)
        .map((entry) => ({
          courseId: entry.course.id,
          durationDays: entry.course.durationDays,
        }));
      await api.setPathCourses(path.id, entries);
      setCourse((current) =>
        current
          ? { ...current, learningPaths: current.learningPaths.filter((item) => item.id !== path.id) }
          : current,
      );
      onUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر تحديث المسار التعليمي.');
    } finally {
      setBusyId('');
    }
  };

  const toggleHidden = async (assignment: AdminAssignment) => {
    if (busyId) return;
    const newHiddenState = !assignment.hidden;
    setBusyId(assignment.id);
    setError('');
    try {
      await api.updateAssignment(assignment.id, { hidden: newHiddenState });
      setAssignments((current) =>
        current.map((item) =>
          item.id === assignment.id ? { ...item, hidden: newHiddenState } : item,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر تحديث المهمّة.');
    } finally {
      setBusyId('');
    }
  };

  const removeAssignment = async (assignment: AdminAssignment) => {
    if (busyId) return;
    if (
      !window.confirm(
        assignment.status === 'COMPLETED'
          ? `هل تريد إزالة \u2068${assignment.user.name}\u2069 من هذا الكورس؟\n\nسيؤدي ذلك إلى حذف المهمّة والتسليم وكل الإجابات. ستُحذف درجة هذا الكورس وسينخفض المعدل العام للمتدرّب. لا يمكن التراجع عن ذلك — استخدم إخفاء للاحتفاظ بالسجل.`
          : `هل تريد إزالة \u2068${assignment.user.name}\u2069 من هذا الكورس؟\n\nسيؤدي ذلك إلى حذف المهمّة وكل ما قُدّم لها من تسليمات وإجابات. لا يمكن التراجع عن ذلك — استخدم إخفاء للاحتفاظ بالسجل.`,
      )
    ) {
      return;
    }
    setBusyId(assignment.id);
    setError('');
    try {
      await api.removeAssignment(assignment.id);
      setAssignments((current) => current.filter((item) => item.id !== assignment.id));
      setCourse((current) =>
        current
          ? {
              ...current,
              stats: {
                ...current.stats,
                assignmentCount: Math.max(0, current.stats.assignmentCount - 1),
              },
            }
          : current,
      );
      onUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّرت إزالة المهمّة.');
    } finally {
      setBusyId('');
    }
  };

  /** Toggle the skipping policy for an assignment. */
  const toggleSkipping = async (assignment: AdminAssignment) => {
    if (busyId) return;
    const newPolicy = assignment.skipping === 'ALLOWED' ? 'NOT_ALLOWED' : 'ALLOWED';
    setBusyId(assignment.id);
    setError('');
    try {
      await api.updateAssignment(assignment.id, { skipping: newPolicy });
      setAssignments((current) =>
        current.map((item) =>
          item.id === assignment.id ? { ...item, skipping: newPolicy } : item,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر تحديث السماح بتخطي الفيديو.');
    } finally {
      setBusyId('');
    }
  };

  /** COMPLETED is not a dead end: sending it back to IN_PROGRESS unlocks answers again. */
  const reopenAssignment = async (assignment: AdminAssignment) => {
    if (busyId || assignment.status !== 'COMPLETED') return;
    if (!window.confirm(`هل تريد إعادة فتح الكورس المكتمل للمتدرّب \u2068${assignment.user.name}\u2069؟`)) return;
    setBusyId(assignment.id);
    setError('');
    try {
      const { assignment: updated } = await api.updateAssignment(assignment.id, {
        status: 'IN_PROGRESS',
      });
      setAssignments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      onUpdated?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّرت إعادة فتح المهمّة.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteCourse = async () => {
    if (!courseId || saving || deleting) return;
    if (!window.confirm('هل تريد حذف هذا الكورس؟ لا يمكن التراجع عن ذلك.')) return;
    setDeleting(true);
    setError('');
    try {
      await api.deleteCourse(courseId);
      onUpdated?.();
      close();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'تعذّر حذف الكورس.');
    } finally {
      setDeleting(false);
    }
  };

  const description = course?.description?.trim() ?? '';
  const daysNumber = editing ? Number(form.defaultDurationDays) : (course?.defaultDurationDays ?? 0);

  return (
    <dialog
      ref={dialogRef}
      className="cod-dialog"
      aria-labelledby="cod-title"
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
    >
      <div className="cod-shell">
        <header className="cod-header">
          <div className="cod-mark" aria-hidden="true">
            <Icon name="leaf" />
          </div>
          <div className="cod-heading">
            <span className="cod-eyebrow">تفاصيل الكورس</span>
            {editing ? (
              <input
                id="cod-title"
                className="cod-title-input"
                type="text"
                dir="auto"
                maxLength={120}
                value={form.title}
                onChange={(event) => setForm((f) => ({ ...f, title: event.target.value }))}
                aria-label="عنوان الكورس"
              />
            ) : (
              <h2 id="cod-title" dir="auto">{course?.title ?? 'تفاصيل الكورس'}</h2>
            )}
            <p dir="auto">{description || 'لم يُضَف وصف.'}</p>
          </div>
          {editing ? (
            <label className="cod-status-select">
              <span>الحالة</span>
              <select
                value={form.status}
                onChange={(event) =>
                  setForm((f) => ({ ...f, status: event.target.value as CourseStatus }))
                }
              >
                {COURSE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {COURSE_STATUS_LABELS[status]}
                  </option>
                ))}
              </select>
            </label>
          ) : course ? (
            <span className={`cod-status-chip cod-status-${course.status.toLowerCase()}`}>
              {COURSE_STATUS_LABELS[course.status]}
            </span>
          ) : null}
          <button
            className="cod-close"
            type="button"
            onClick={handleClose}
            aria-label="إغلاق تفاصيل الكورس"
          >
            <Icon name="close" />
          </button>
        </header>

        {loading ? (
          <div className="cod-state">جارٍ تحميل تفاصيل الكورس…</div>
        ) : !course ? (
          <div className="cod-state cod-state-error">{error || 'لم يُعثر على الكورس.'}</div>
        ) : (
          <>
            <section className="cod-details" aria-label="معلومات الكورس">
              <div className="cod-field">
                <label htmlFor={editing ? 'cod-description' : undefined}>الوصف</label>
                {editing ? (
                  <textarea
                    id="cod-description"
                    className="cod-description-input"
                    dir="auto"
                    rows={3}
                    maxLength={2000}
                    value={form.description}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, description: event.target.value }))
                    }
                  />
                ) : (
                  <div className="cod-description-box" dir="auto">{description || 'لم يُضَف وصف.'}</div>
                )}
              </div>
              <div className="cod-metrics">
                <div className="cod-field">
                  <label htmlFor={editing ? 'cod-days' : undefined}>المدة الافتراضية</label>
                  <div className="cod-metric-box">
                    <Icon name="calendar" />
                    {editing ? (
                      <input
                        id="cod-days"
                        className="cod-metric-input"
                        type="number"
                        min={1}
                        max={365}
                        value={form.defaultDurationDays}
                        onChange={(event) =>
                          setForm((f) => ({ ...f, defaultDurationDays: event.target.value }))
                        }
                      />
                    ) : (
                      <strong>{daysNumber.toLocaleString('ar-EG-u-nu-latn')}</strong>
                    )}
                    <span className="cod-unit">يوم</span>
                  </div>
                </div>
                <div className="cod-field">
                  <label htmlFor={editing ? 'cod-video' : undefined}>الوقت التقديري للفيديو</label>
                  <div className="cod-metric-box">
                    <Icon name="play" />
                    {editing ? (
                      <input
                        id="cod-video"
                        className="cod-metric-input"
                        type="number"
                        min={0}
                        placeholder="—"
                        value={form.videoMinutes}
                        onChange={(event) =>
                          setForm((f) => ({ ...f, videoMinutes: event.target.value }))
                        }
                      />
                    ) : (
                      <strong>{videoMinutes(course.videoDuration)}</strong>
                    )}
                    <span className="cod-unit">دقيقة</span>
                  </div>
                </div>
              </div>
            </section>

            <section
              className="cod-lists"
              aria-label="الأسئلة والمسارات التعليمية والمتدرّبون المعيّن لهم"
            >
              <section className="cod-panel cod-panel-questions">
                <div className="cod-panel-head">
                  <span className="cod-panel-icon cod-icon-question">
                    <Icon name="review" />
                  </span>
                  <h3>
                    الأسئلة <span>({questions.length})</span>
                  </h3>
                  <button
                    className="ccm-option-button ccm-option-question cod-add-question"
                    ref={addButtonRef}
                    type="button"
                    disabled={saving || deleting}
                    aria-haspopup="dialog"
                    aria-label="إضافة سؤال إلى هذا الكورس"
                    title="إضافة سؤال"
                    onClick={() => setAddingQuestion(true)}
                  >
                    <Icon name="review" />
                    <span className="ccm-option-end" aria-hidden="true">
                      +
                    </span>
                  </button>
                </div>
                <div className="cod-row-head">
                  <span>السؤال</span>
                  <span>الإجابة الصحيحة</span>
                  <span>موضع الظهور</span>
                  <span className="cod-head-actions">الإجراءات</span>
                </div>
                <div className="cod-scroll cod-q-list">
                  {questions.length === 0 ? (
                    <p className="cod-empty">لم تُضَف أسئلة بعد.</p>
                  ) : (
                    questions.map((question) => {
                      const locked = question.submissionCount > 0;
                      return (
                        <article className="cod-q-row" key={question.id}>
                          <span className="cod-q-text" dir="auto">{question.questionText}</span>
                          <span className="cod-q-answer" dir="auto">{question.trueAnswer}</span>
                          <span className="cod-q-time">نقطة التحقق {question.checkpoint}</span>
                          <span className="cod-trash-cell">
                            <button
                              className="cod-trash"
                              type="button"
                              disabled={locked || busyId === question.id}
                              title={
                                locked
                                  ? `عدد إجابات المتدرّبين: ${question.submissionCount} — أوقف السؤال بدلًا من حذفه`
                                  : 'حذف السؤال'
                              }
                              aria-label={`حذف السؤال: \u2068${question.questionText}\u2069`}
                              onClick={() => removeQuestion(question)}
                            >
                              <Icon name="trash" />
                            </button>
                          </span>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>

              <section className="cod-panel cod-panel-paths">
                <div className="cod-panel-head">
                  <span className="cod-panel-icon cod-icon-path">
                    <Icon name="path" />
                  </span>
                  <h3>
                    المسارات التعليمية <span>({course.learningPaths.length})</span>
                  </h3>
                </div>
                <div className="cod-scroll cod-simple-list">
                  {course.learningPaths.length === 0 ? (
                    <p className="cod-empty">هذا الكورس ليس ضمن أي مسار تعليمي.</p>
                  ) : (
                    course.learningPaths.map((path) => (
                      <article className="cod-path-row" key={path.id}>
                        <span
                          className={`cod-path-dot ${toneFrom(path.id, PATH_DOT_TONES)}`}
                          aria-hidden="true"
                        />
                        <strong dir="auto">{path.name}</strong>
                        <span className="cod-trash-cell">
                          <button
                            className="cod-trash"
                            type="button"
                            disabled={busyId === path.id}
                            title={`إزالة من \u2068${path.name}\u2069`}
                            aria-label={`إزالة من المسار التعليمي: \u2068${path.name}\u2069`}
                            onClick={() => removeFromPath(path)}
                          >
                            <Icon name="trash" />
                          </button>
                        </span>
                      </article>
                    ))
                  )}
                </div>
              </section>

              <section className="cod-panel cod-panel-users">
                <div className="cod-panel-head">
                  <span className="cod-panel-icon cod-icon-user">
                    <Icon name="users" />
                  </span>
                  <h3>
                    المتدرّبون المعيّن لهم <span>({assignments.length})</span>
                  </h3>
                </div>
                <div className="cod-user-head">
                  <span>المتدرّب</span>
                  <span>الوظيفة</span>
                  <span>الفرع</span>
                  <span>تخطي الفيديو</span>
                  <span className="cod-head-actions">الإجراءات</span>
                </div>
                <div className="cod-scroll cod-user-list">
                  {assignments.length === 0 ? (
                    <p className="cod-empty">لم يُعيَّن الكورس لأي متدرّب بعد.</p>
                  ) : (
                    assignments.map((assignment) => {
                      const done = assignment.status === 'COMPLETED';
                      return (
                        <article className={`cod-user-row${assignment.hidden ? ' is-hidden' : ''}`} key={assignment.id}>
                          <span className="cod-user-name">
                            <i
                              className={`cod-avatar ${toneFrom(assignment.user.id, AVATAR_TONES)}`}
                            >
                              <bdi dir="auto">{initials(assignment.user.name)}</bdi>
                            </i>
                            <strong dir="auto">{assignment.user.name}</strong>
                            {done && (
                              <span
                                className={`cod-user-result ${
                                  assignment.completedLate ? 'is-late' : 'is-ontime'
                                }`}
                                title={`مكتملة في ${
                                  assignment.completedAt ? formatCalendarDate(assignment.completedAt) : '—'
                                }، آخر موعد للتسليم: ${formatCalendarDate(assignment.dueDate)}`}
                              >
                                {assignment.completedLate ? 'متأخر' : 'في الموعد'}
                              </span>
                            )}
                          </span>
                          <span className="cod-user-job" dir="auto">{assignment.user.job?.name ?? '—'}</span>
                          <span className="cod-user-branch" dir="auto">
                            {assignment.user.branch?.name ?? '—'}
                          </span>
                          <span className="cod-skipping-cell">
                            <button
                              type="button"
                              className={`cod-switch ${assignment.skipping === 'ALLOWED' ? 'is-on' : 'is-off'}`}
                              onClick={() => void toggleSkipping(assignment)}
                              disabled={busyId === assignment.id}
                              title={
                                assignment.skipping === 'ALLOWED'
                                  ? 'تخطي الفيديو مسموح — يمكن للمتدرّبين التقديم والترجيع في الفيديو'
                                  : 'تخطي الفيديو غير مسموح'
                              }
                              aria-label="تبديل السماح بتخطي الفيديو"
                            >
                              <span className="cod-switch-handle" />
                            </button>
                            <span className={`cod-switch-status ${assignment.skipping === 'ALLOWED' ? 'status-allowed' : 'status-blocked'}`}>
                              {assignment.skipping === 'ALLOWED' ? 'مسموح' : 'غير مسموح'}
                            </span>
                          </span>
                          <span className="cod-trash-cell">
                            {done && (
                              <button
                                className="cod-reopen"
                                type="button"
                                disabled={busyId === assignment.id}
                                title={`إعادة فتح الكورس للمتدرّب \u2068${assignment.user.name}\u2069`}
                                aria-label={`إعادة فتح الكورس للمتدرّب \u2068${assignment.user.name}\u2069`}
                                onClick={() => void reopenAssignment(assignment)}
                              >
                                <Icon name="play" />
                              </button>
                            )}
                            <button
                              className="cod-hide-btn"
                              type="button"
                              disabled={busyId === assignment.id}
                              title={
                                assignment.hidden
                                  ? `إظهار \u2068${assignment.user.name}\u2069 في هذا الكورس`
                                  : `إخفاء \u2068${assignment.user.name}\u2069 من هذا الكورس`
                              }
                              aria-label={assignment.hidden ? `إظهار \u2068${assignment.user.name}\u2069` : `إخفاء \u2068${assignment.user.name}\u2069`}
                              onClick={() => void toggleHidden(assignment)}
                            >
                              {assignment.hidden ? 'إظهار' : 'إخفاء'}
                            </button>
                            <button
                              className="cod-trash"
                              type="button"
                              disabled={busyId === assignment.id}
                              title={
                                done
                                  ? `إزالة \u2068${assignment.user.name}\u2069 — يُحذف التسليم والإجابات والدرجة`
                                  : `إزالة \u2068${assignment.user.name}\u2069 — يُحذف التسليم والإجابات`
                              }
                              aria-label={`إزالة \u2068${assignment.user.name}\u2069`}
                              onClick={() => removeAssignment(assignment)}
                            >
                              <Icon name="trash" />
                            </button>
                          </span>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            </section>

            {error && (
              <p className="cod-error" role="alert">
                {error}
              </p>
            )}
          </>
        )}

        <footer className="cod-footer">
          <button
            className="cod-btn cod-btn-danger"
            type="button"
            disabled={deleting || loading || !course}
            onClick={handleDeleteCourse}
          >
            {deleting ? 'جارٍ الحذف…' : 'حذف الكورس'}
          </button>
          <div className="cod-footer-actions">
            {editing ? (
              <>
                <button
                  className="cod-btn cod-btn-close"
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    if (course) setForm(formFromCourse(course));
                    setEditing(false);
                    setError('');
                  }}
                >
                  إلغاء
                </button>
                <button
                  className="cod-btn cod-btn-update"
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                >
                  <Icon name="check" />
                  {saving ? 'جارٍ الحفظ…' : 'حفظ التغييرات'}
                </button>
              </>
            ) : (
              <>
                <button className="cod-btn cod-btn-close" type="button" onClick={handleClose}>
                  إغلاق
                </button>
                <button
                  className="cod-btn cod-btn-update"
                  type="button"
                  disabled={loading || !course}
                  onClick={() => setEditing(true)}
                >
                  <Icon name="edit" />
                  تحديث الكورس
                </button>
              </>
            )}
          </div>
        </footer>
      </div>

      {/* A dialog inside a dialog: showModal puts this one in the top layer above the review page,
          exactly like the create flow's secondary window. */}
      <AddQuestionDialog
        courseId={courseId ?? ''}
        open={addingQuestion}
        onClose={closeAddQuestion}
        onAdded={refreshQuestions}
      />
    </dialog>
  );
}
