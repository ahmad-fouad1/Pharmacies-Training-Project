import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Icon } from '../../components/ui/Icons';
import { api, ApiError } from '../../services/api/client';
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
/** The API caps page sizes at 100, so the panels show the first page of each list. */
const ROW_LIMIT = 100;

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
  return String(Math.round(seconds / 60));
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

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [questions, setQuestions] = useState<AdminQuestion[]>([]);
  const [assignments, setAssignments] = useState<AdminAssignment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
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
        // Cancelled assignments are already removed from the course.
        setAssignments(
          assignmentResult.assignments.filter((item) => item.status !== 'CANCELLED'),
        );
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load course details.');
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
      setError('Course title must be at least 3 characters long.');
      return;
    }
    const days = Number(form.defaultDurationDays);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      setError('Default duration must be a whole number between 1 and 365 days.');
      return;
    }
    const rawMinutes = form.videoMinutes.trim();
    const minutes = rawMinutes === '' ? null : Number(rawMinutes);
    if (minutes !== null && (!Number.isFinite(minutes) || minutes < 0)) {
      setError('Estimated video time must be a positive number of minutes.');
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
      setError(err instanceof ApiError ? err.message : 'Failed to update course.');
    } finally {
      setSaving(false);
    }
  };

  const removeQuestion = async (question: AdminQuestion) => {
    if (!courseId || busyId || question.submissionCount > 0) return;
    if (!window.confirm(`Delete this question?\n\n“${question.questionText}”`)) return;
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
      setError(err instanceof ApiError ? err.message : 'Failed to delete question.');
    } finally {
      setBusyId('');
    }
  };

  const removeFromPath = async (path: { id: string; name: string }) => {
    if (!courseId || !course || busyId) return;
    if (!window.confirm(`Remove this course from “${path.name}”?`)) return;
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
      setError(err instanceof ApiError ? err.message : 'Failed to update the learning path.');
    } finally {
      setBusyId('');
    }
  };

  const removeAssignment = async (assignment: AdminAssignment) => {
    if (busyId || assignment.status === 'COMPLETED') return;
    if (!window.confirm(`Remove ${assignment.user.name} from this course?`)) return;
    setBusyId(assignment.id);
    setError('');
    try {
      // There is no DELETE: cancelling retires the assignment and keeps history.
      await api.updateAssignment(assignment.id, { status: 'CANCELLED' });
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
      setError(err instanceof ApiError ? err.message : 'Failed to remove the assignment.');
    } finally {
      setBusyId('');
    }
  };

  const handleDeleteCourse = async () => {
    if (!courseId || saving || deleting) return;
    if (!window.confirm('Delete this course? This cannot be undone.')) return;
    setDeleting(true);
    setError('');
    try {
      await api.deleteCourse(courseId);
      onUpdated?.();
      close();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete course.');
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
            <span className="cod-eyebrow">COURSE DETAILS</span>
            {editing ? (
              <input
                id="cod-title"
                className="cod-title-input"
                type="text"
                maxLength={120}
                value={form.title}
                onChange={(event) => setForm((f) => ({ ...f, title: event.target.value }))}
                aria-label="Course title"
              />
            ) : (
              <h2 id="cod-title">{course?.title ?? 'Course details'}</h2>
            )}
            <p>{description || 'No description provided.'}</p>
          </div>
          {editing ? (
            <label className="cod-status-select">
              <span>STATUS</span>
              <select
                value={form.status}
                onChange={(event) =>
                  setForm((f) => ({ ...f, status: event.target.value as CourseStatus }))
                }
              >
                {COURSE_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>
            </label>
          ) : course ? (
            <span className={`cod-status-chip cod-status-${course.status.toLowerCase()}`}>
              {course.status}
            </span>
          ) : null}
          <button
            className="cod-close"
            type="button"
            onClick={handleClose}
            aria-label="Close course details"
          >
            <Icon name="close" />
          </button>
        </header>

        {loading ? (
          <div className="cod-state">Loading course details…</div>
        ) : !course ? (
          <div className="cod-state cod-state-error">{error || 'Course not found.'}</div>
        ) : (
          <>
            <section className="cod-details" aria-label="Course information">
              <div className="cod-field">
                <label htmlFor={editing ? 'cod-description' : undefined}>Description</label>
                {editing ? (
                  <textarea
                    id="cod-description"
                    className="cod-description-input"
                    rows={3}
                    maxLength={2000}
                    value={form.description}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, description: event.target.value }))
                    }
                  />
                ) : (
                  <div className="cod-description-box">{description || 'No description provided.'}</div>
                )}
              </div>
              <div className="cod-metrics">
                <div className="cod-field">
                  <label htmlFor={editing ? 'cod-days' : undefined}>Default Duration</label>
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
                      <strong>{course.defaultDurationDays}</strong>
                    )}
                    <span className="cod-unit">{daysNumber === 1 ? 'day' : 'days'}</span>
                  </div>
                </div>
                <div className="cod-field">
                  <label htmlFor={editing ? 'cod-video' : undefined}>Estimated Video Time</label>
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
                    <span className="cod-unit">minutes</span>
                  </div>
                </div>
              </div>
            </section>

            <section
              className="cod-lists"
              aria-label="Questions, learning paths, and assigned users"
            >
              <section className="cod-panel cod-panel-questions">
                <div className="cod-panel-head">
                  <span className="cod-panel-icon cod-icon-question">
                    <Icon name="review" />
                  </span>
                  <h3>
                    Questions <span>({questions.length})</span>
                  </h3>
                </div>
                <div className="cod-row-head">
                  <span>Question</span>
                  <span>Correct answer</span>
                  <span>Show at</span>
                  <span className="cod-head-actions">Actions</span>
                </div>
                <div className="cod-scroll cod-q-list">
                  {questions.length === 0 ? (
                    <p className="cod-empty">No questions have been added yet.</p>
                  ) : (
                    questions.map((question) => {
                      const locked = question.submissionCount > 0;
                      return (
                        <article className="cod-q-row" key={question.id}>
                          <span className="cod-q-text">{question.questionText}</span>
                          <span className="cod-q-answer">{question.trueAnswer}</span>
                          <span className="cod-q-time">Checkpoint {question.checkpoint}</span>
                          <span className="cod-trash-cell">
                            <button
                              className="cod-trash"
                              type="button"
                              disabled={locked || busyId === question.id}
                              title={
                                locked
                                  ? `Has ${question.submissionCount} student answer(s) — retire it instead of deleting`
                                  : 'Delete question'
                              }
                              aria-label={`Delete question: ${question.questionText}`}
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
                    Learning Paths <span>({course.learningPaths.length})</span>
                  </h3>
                </div>
                <div className="cod-scroll cod-simple-list">
                  {course.learningPaths.length === 0 ? (
                    <p className="cod-empty">Not part of a learning path.</p>
                  ) : (
                    course.learningPaths.map((path) => (
                      <article className="cod-path-row" key={path.id}>
                        <span
                          className={`cod-path-dot ${toneFrom(path.id, PATH_DOT_TONES)}`}
                          aria-hidden="true"
                        />
                        <strong>{path.name}</strong>
                        <span className="cod-trash-cell">
                          <button
                            className="cod-trash"
                            type="button"
                            disabled={busyId === path.id}
                            title={`Remove from ${path.name}`}
                            aria-label={`Remove from learning path: ${path.name}`}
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
                    Assigned Users <span>({assignments.length})</span>
                  </h3>
                </div>
                <div className="cod-user-head">
                  <span>User</span>
                  <span>Job</span>
                  <span>Branch</span>
                  <span className="cod-head-actions">Actions</span>
                </div>
                <div className="cod-scroll cod-user-list">
                  {assignments.length === 0 ? (
                    <p className="cod-empty">No users are assigned yet.</p>
                  ) : (
                    assignments.map((assignment) => {
                      const done = assignment.status === 'COMPLETED';
                      return (
                        <article className="cod-user-row" key={assignment.id}>
                          <span className="cod-user-name">
                            <i
                              className={`cod-avatar ${toneFrom(assignment.user.id, AVATAR_TONES)}`}
                            >
                              {initials(assignment.user.name)}
                            </i>
                            <strong>{assignment.user.name}</strong>
                          </span>
                          <span className="cod-user-job">{assignment.user.job?.name ?? '—'}</span>
                          <span className="cod-user-branch">
                            {assignment.user.branch?.name ?? '—'}
                          </span>
                          <span className="cod-trash-cell">
                            <button
                              className="cod-trash"
                              type="button"
                              disabled={done || busyId === assignment.id}
                              title={
                                done
                                  ? 'Completed assignments cannot be cancelled'
                                  : `Remove ${assignment.user.name}`
                              }
                              aria-label={`Remove ${assignment.user.name}`}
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
            {deleting ? 'Deleting…' : 'Delete course'}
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
                  Cancel
                </button>
                <button
                  className="cod-btn cod-btn-update"
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                >
                  <Icon name="check" />
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
              </>
            ) : (
              <>
                <button className="cod-btn cod-btn-close" type="button" onClick={handleClose}>
                  Close
                </button>
                <button
                  className="cod-btn cod-btn-update"
                  type="button"
                  disabled={loading || !course}
                  onClick={() => setEditing(true)}
                >
                  <Icon name="edit" />
                  Update Course
                </button>
              </>
            )}
          </div>
        </footer>
      </div>
    </dialog>
  );
}
