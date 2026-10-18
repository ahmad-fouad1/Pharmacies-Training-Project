import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { api } from '../services/api/client';
import TimedQuestionModal from '../features/courses/TimedQuestionModal';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import { notifyDataChanged } from '../lib/events';
import type {
  AssignmentStatus,
  StudentAssignmentDetail,
  StudentQuestion,
  SubmissionAttachment,
  SubmissionAttachmentInput,
} from '../types';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_IMAGES = 10;

const STATUS_META: Record<AssignmentStatus, { label: string; tone: string }> = {
  NOT_STARTED: { label: 'Not started', tone: 'not-started' },
  IN_PROGRESS: { label: 'In progress', tone: 'in-progress' },
  COMPLETED: { label: 'Completed', tone: 'completed' },
  CANCELLED: { label: 'Cancelled', tone: 'cancelled' },
};

interface UploadDraft {
  id: string;
  type: 'IMAGE' | 'VOICE';
  fileName: string;
  mimeType: string;
  dataBase64: string;
  durationSeconds?: number;
}

function localId() {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function parseDateOnly(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

function formatDate(value: string) {
  return parseDateOnly(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Checkpoints are stored as minutes into the lesson video. */
function checkpointTime(minutes: number) {
  const total = minutes * 60;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function readAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : '');
    };
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });
}

/** Turns a stored lesson link into something the browser can play inline. */
function lessonMedia(videoUrl: string) {
  const youtube = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/.exec(
    videoUrl,
  );
  if (youtube) {
    return {
      kind: 'youtube' as const,
      src: `https://www.youtube.com/embed/${youtube[1]}?enablejsapi=1&origin=${encodeURIComponent(window.location.origin)}`,
    };
  }
  return { kind: 'file' as const, src: videoUrl };
}

export default function StudentAssignment() {
  const { id = '' } = useParams();
  const { show, toastNode } = useToast();

  const [detail, setDetail] = useState<StudentAssignmentDetail | null>(null);
  const [questions, setQuestions] = useState<StudentQuestion[]>([]);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});
  const [uploadDrafts, setUploadDrafts] = useState<UploadDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [answerBusy, setAnswerBusy] = useState('');
  const [removingId, setRemovingId] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const secondsRef = useRef(0);
  const timerRef = useRef<number | undefined>(undefined);

  // Timed question state
  const [activeTimedQuestion, setActiveTimedQuestion] = useState<StudentQuestion | null>(null);
  const [timedAnswerBusy, setTimedAnswerBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const youtubePlayerRef = useRef<any>(null);
  const triggeredCheckpointsRef = useRef<Set<number>>(new Set());

  const load = useCallback(async (assignmentId: string) => {
    setLoading(true);
    try {
      const [detailResult, questionResult] = await Promise.all([
        api.getMyAssignment(assignmentId),
        api.listMyAssignmentQuestions(assignmentId),
      ]);
      setDetail(detailResult.assignment);
      setQuestions(questionResult.questions);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'This lesson could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (id) void load(id);
  }, [id, load]);

  useEffect(
    () => () => {
      window.clearInterval(timerRef.current);
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  const groups = useMemo(() => {
    const map = new Map<number, StudentQuestion[]>();
    for (const question of questions) {
      const list = map.get(question.checkpoint) ?? [];
      list.push(question);
      map.set(question.checkpoint, list);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [questions]);

  const lessonInProgress = detail?.status === 'IN_PROGRESS';
  const lessonVideoUrl = detail?.course.videoUrl ?? null;

  useEffect(() => {
    if (!lessonInProgress || !lessonVideoUrl) return;
    const mediaKind = lessonMedia(lessonVideoUrl).kind;

    const handleTimeUpdate = () => {
      let currentTime: number | undefined;

      if (mediaKind === 'youtube' && youtubePlayerRef.current) {
        try {
          currentTime = youtubePlayerRef.current.getCurrentTime();
        } catch {
          return;
        }
      } else if (videoRef.current) {
        currentTime = videoRef.current.currentTime;
      }

      if (currentTime === undefined) return;

      for (const question of questions) {
        const checkpoint = question.checkpoint;
        if (triggeredCheckpointsRef.current.has(checkpoint)) continue;

        const attemptsKey = `timed-attempts-${id}-${checkpoint}`;
        const storedAttempts = localStorage.getItem(attemptsKey);
        const attempts = storedAttempts ? parseInt(storedAttempts, 10) : 0;
        if (attempts >= 2) {
          triggeredCheckpointsRef.current.add(checkpoint);
          continue;
        }

        // Checkpoints are stored in MINUTES into the lesson video; currentTime is seconds.
        // Fire on reaching (not on an exact match) so a missed tick or a seek-forward
        // still shows the question instead of skipping it forever.
        if (currentTime >= checkpoint * 60) {
          triggeredCheckpointsRef.current.add(checkpoint);
          setActiveTimedQuestion(question);
          break;
        }
      }
    };

    const video = videoRef.current;
    if (video && mediaKind === 'file') {
      video.addEventListener('timeupdate', handleTimeUpdate);
      return () => video.removeEventListener('timeupdate', handleTimeUpdate);
    }

    if (mediaKind === 'youtube') {
      const interval = window.setInterval(handleTimeUpdate, 1000);
      return () => window.clearInterval(interval);
    }
  }, [id, lessonInProgress, lessonVideoUrl, questions]);

  if (loading) {
    return <div className="sp-lesson-state">Loading lesson…</div>;
  }

  if (error || !detail) {
    return (
      <section className="sp-lesson-state" aria-live="polite">
        <span className="empty-state-icon">
          <Icon name="close" />
        </span>
        <strong>Lesson unavailable</strong>
        <p>{error || 'This assignment could not be found.'}</p>
        <Link className="clear-filters-button" to="/me">
          Back to my learning
        </Link>
      </section>
    );
  }

  const reviewed = detail.submission.status === 'REVIEWED';
  const inProgress = detail.status === 'IN_PROGRESS';
  const canAnswer = inProgress && !reviewed;
  const canSubmitFiles = inProgress && !reviewed;
  const status = STATUS_META[detail.status];
  const media = detail.course.videoUrl ? lessonMedia(detail.course.videoUrl) : null;
  const canPlayMedia = Boolean(media) && (inProgress || detail.status === 'COMPLETED');
  const existing = detail.submission.attachments;
  const progress = detail.progress;
  const progressPct =
    progress.totalQuestions > 0
      ? Math.round((progress.answeredQuestions / progress.totalQuestions) * 100)
      : 0;
  const due =
    detail.status === 'COMPLETED'
      ? { text: 'Completed', tone: 'done' }
      : detail.overdue
        ? { text: `Overdue — was due ${formatDate(detail.dueDate)}`, tone: 'overdue' }
        : { text: `Due ${formatDate(detail.dueDate)}`, tone: 'normal' };

  const startLesson = async () => {
    try {
      const result = await api.startMyAssignment(detail.id);
      setDetail(result.assignment);
      show('Lesson started. Good luck!');
      notifyDataChanged();
    } catch (err) {
      show(err instanceof Error ? err.message : 'This lesson could not be started.', 'error');
    }
  };

  const answerQuestion = async (questionId: string) => {
    const selected = draftAnswers[questionId];
    if (!selected) return;
    setAnswerBusy(questionId);
    try {
      const result = await api.answerMyAssignmentQuestion(detail.id, questionId, selected);
      setQuestions((current) =>
        current.map((question) =>
          question.id === questionId ? { ...question, myAnswer: result.myAnswer } : question,
        ),
      );
      setDetail((current) => (current ? { ...current, progress: result.progress } : current));
      show(result.myAnswer.isCorrect ? 'Correct answer!' : 'Answer saved. Keep going!');
    } catch (err) {
      show(err instanceof Error ? err.message : 'That answer could not be saved.', 'error');
    } finally {
      setAnswerBusy('');
    }
  };

  const addVoiceBlob = async (blob: Blob, durationSeconds: number) => {
    if (blob.size > MAX_ATTACHMENT_BYTES) {
      show('That recording is larger than 10 MB.', 'error');
      return;
    }
    const base64 = await readAsBase64(blob);
    if (!base64) {
      show('The recording could not be read.', 'error');
      return;
    }
    const mimeType = blob.type || 'audio/webm';
    const extension = mimeType.split('/')[1]?.split(';')[0] || 'webm';
    setUploadDrafts((current) => [
      ...current.filter((item) => item.type !== 'VOICE'),
      {
        id: localId(),
        type: 'VOICE',
        fileName: `voice-note.${extension}`,
        mimeType,
        dataBase64: base64,
        durationSeconds: Math.max(1, Math.min(3600, Math.round(durationSeconds))),
      },
    ]);
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      show('Voice recording is not supported in this browser.', 'error');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        void addVoiceBlob(blob, secondsRef.current);
      };
      recorder.start();
      secondsRef.current = 0;
      setRecordingSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        secondsRef.current += 1;
        setRecordingSeconds(secondsRef.current);
      }, 1000);
    } catch {
      show('Microphone access was blocked.', 'error');
    }
  };

  const stopRecording = () => {
    window.clearInterval(timerRef.current);
    timerRef.current = undefined;
    setRecording(false);
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.stop();
      recorderRef.current = null;
    }
  };

  const pickImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let room = MAX_IMAGES - uploadDrafts.filter((item) => item.type === 'IMAGE').length;
    const accepted: UploadDraft[] = [];
    for (const file of Array.from(files)) {
      if (room <= 0) {
        show(`You can attach up to ${MAX_IMAGES} images.`, 'error');
        break;
      }
      if (!file.type.startsWith('image/')) {
        show(`${file.name} is not an image.`, 'error');
        continue;
      }
      if (file.type.toLowerCase() === 'image/svg+xml') {
        show('SVG images are not allowed.', 'error');
        continue;
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        show(`${file.name} is larger than 10 MB.`, 'error');
        continue;
      }
      accepted.push({
        id: localId(),
        type: 'IMAGE',
        fileName: file.name,
        mimeType: file.type,
        dataBase64: await readAsBase64(file),
      });
    }
    if (accepted.length > 0) setUploadDrafts((current) => [...current, ...accepted]);
  };

  const saveSubmission = async () => {
    if (uploadDrafts.length === 0) {
      show('Add at least one file before submitting.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload: SubmissionAttachmentInput[] = uploadDrafts.map((draft) => ({
        type: draft.type,
        mimeType: draft.mimeType,
        fileName: draft.fileName,
        ...(draft.durationSeconds ? { durationSeconds: draft.durationSeconds } : {}),
        dataBase64: draft.dataBase64,
      }));
      const result = await api.submitMyAssignment(detail.id, payload);
      setUploadDrafts([]);
      setDetail((current) =>
        current
          ? {
              ...current,
              submission: {
                submitted: true,
                status: result.submission.status,
                submittedAt: result.submission.submittedAt,
                attachments: result.submission.attachments,
                review: result.submission.review,
              },
            }
          : current,
      );
      show('Your work was submitted for review.');
      notifyDataChanged();
    } catch (err) {
      show(err instanceof Error ? err.message : 'The submission could not be saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const removeAttachment = async (attachmentId: string) => {
    setRemovingId(attachmentId);
    try {
      const result = await api.deleteMySubmissionAttachment(detail.id, attachmentId);
      setDetail((current) =>
        current
          ? {
              ...current,
              submission: result.submission
                ? {
                    submitted: true,
                    status: result.submission.status,
                    submittedAt: result.submission.submittedAt,
                    attachments: result.submission.attachments,
                    review: result.submission.review,
                  }
                : {
                    submitted: false,
                    status: null,
                    submittedAt: null,
                    attachments: [],
                    review: null,
                  },
            }
          : current,
      );
      show('File removed.');
      notifyDataChanged();
    } catch (err) {
      show(err instanceof Error ? err.message : 'That file could not be removed.', 'error');
    } finally {
      setRemovingId('');
    }
  };

  const handleTimedAnswer = async (selectedAnswer: string, timeToAnswer: number) => {
    if (!activeTimedQuestion || timedAnswerBusy) return;

    setTimedAnswerBusy(true);
    try {
      // Get attempt count from localStorage
      const key = `${id}-${activeTimedQuestion.checkpoint}`;
      const attemptsKey = `timed-attempts-${key}`;
      const storedAttempts = localStorage.getItem(attemptsKey);
      const attemptNumber = storedAttempts ? parseInt(storedAttempts, 10) + 1 : 1;

      // Submit answer to backend
      const result = await api.answerMyAssignmentQuestion(
        detail.id,
        activeTimedQuestion.id,
        selectedAnswer,
        attemptNumber,
        timeToAnswer,
      );

      // Update local state
      setQuestions((current) =>
        current.map((question) =>
          question.id === activeTimedQuestion.id
            ? { ...question, myAnswer: result.myAnswer }
            : question,
        ),
      );
      setDetail((current) => (current ? { ...current, progress: result.progress } : current));

      // Persist attempt count
      localStorage.setItem(attemptsKey, String(attemptNumber));

      show(result.myAnswer.isCorrect ? 'Correct answer!' : 'Answer saved. Keep going!');
    } catch (err) {
      show(err instanceof Error ? err.message : 'That answer could not be saved.', 'error');
    } finally {
      setTimedAnswerBusy(false);
      setActiveTimedQuestion(null);
    }
  };

  const handleTimedTimeout = () => {
    if (!activeTimedQuestion) return;

    // Increment attempt count in localStorage
    const key = `${id}-${activeTimedQuestion.checkpoint}`;
    const attemptsKey = `timed-attempts-${key}`;
    const storedAttempts = localStorage.getItem(attemptsKey);
    const attemptNumber = storedAttempts ? parseInt(storedAttempts, 10) + 1 : 1;
    localStorage.setItem(attemptsKey, String(attemptNumber));

    show('Time expired — question will appear again on next video play.', 'error');
    setActiveTimedQuestion(null);
  };

  return (
    <>
      <section className="sp-lesson-hero sp-lesson-hero-compact" aria-labelledby="lessonTitle">
        <div className="course-breadcrumb">
          <Link to="/me">My learning</Link>
          <Icon name="chevron" />
          <span>{detail.course.title}</span>
        </div>
        <div className="sp-lesson-head">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" /> {detail.course.status === 'PUBLISHED' ? 'PUBLISHED LESSON' : 'LESSON'}
            </div>
            <h1 id="lessonTitle">
              {detail.course.title}
              <span className="title-period">.</span>
            </h1>
            {detail.course.description && <p>{detail.course.description}</p>}
            <div className="sp-lesson-meta">
              <span className={`sp-status sp-status-${status.tone}`}>{status.label}</span>
              <span className={`sp-due sp-due-${due.tone}`}>
                <Icon name={due.tone === 'overdue' ? 'close' : 'calendar'} />
                {due.text}
              </span>
              {detail.course.videoDuration && (
                <span className="sp-lesson-duration">
                  <Icon name="clock" />
                  {Math.round(detail.course.videoDuration / 60)} min
                </span>
              )}
            </div>
          </div>
        </div>

        {detail.status === 'NOT_STARTED' && (
          <div className="sp-start-card">
            <span className="sp-start-icon">
              <Icon name="play" />
            </span>
            <div>
              <strong>Ready to begin?</strong>
              <p>Start the lesson to unlock the video, questions, and uploads.</p>
            </div>
            <button type="button" className="create-course-button" onClick={() => void startLesson()}>
              <Icon name="play" />
              Start lesson
            </button>
          </div>
        )}
      </section>

      <div className="sp-lesson-grid">
        <div className="sp-lesson-main">
          <section className="sp-card" aria-labelledby="videoTitle">
            <div className="sp-card-head">
              <span className="sp-card-icon">
                <Icon name="play" />
              </span>
              <div>
                <h2 id="videoTitle">Lesson video</h2>
                <p>Watch the lesson, then answer the checkpoint questions.</p>
              </div>
            </div>
            {media && canPlayMedia ? (
              media.kind === 'youtube' ? (
                <div className="sp-video-frame">
                  <iframe
                    ref={(el) => {
                      if (!el || youtubePlayerRef.current) return;
                      const w = window as any;
                      const attach = () => {
                        if (!youtubePlayerRef.current) youtubePlayerRef.current = new w.YT.Player(el);
                      };
                      if (w.YT?.Player) {
                        attach();
                        return;
                      }
                      w.onYouTubeIframeAPIReady = attach;
                      if (!document.querySelector('script[data-yt-iframe-api]')) {
                        const tag = document.createElement('script');
                        tag.src = 'https://www.youtube.com/iframe_api';
                        tag.dataset.ytIframeApi = 'true';
                        document.head.appendChild(tag);
                      }
                    }}
                    src={media.src}
                    title={`${detail.course.title} lesson video`}
                    allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              ) : (
                <video
                  ref={videoRef}
                  className="sp-video"
                  controls
                  preload="metadata"
                  src={media.src}
                >
                  Your browser cannot play this video.
                </video>
              )
            ) : (
              <div className="sp-video-locked">
                <span>
                  <Icon name={detail.status === 'NOT_STARTED' ? 'lock' : 'play'} />
                </span>
                <strong>
                  {detail.status === 'NOT_STARTED'
                    ? 'The video unlocks when you start'
                    : 'No video attached to this lesson'}
                </strong>
                <p>
                  {detail.status === 'NOT_STARTED'
                    ? 'Press “Start lesson” to begin watching.'
                    : 'This course has no lesson link, so you can go straight to the questions.'}
                </p>
              </div>
            )}
          </section>

          <section className="sp-card" aria-labelledby="questionsTitle">
            <div className="sp-card-head">
              <span className="sp-card-icon sp-icon-sage">
                <Icon name="review" />
              </span>
              <div>
                <h2 id="questionsTitle">Checkpoint questions</h2>
                <p>
                  {progress.answeredQuestions} of {progress.totalQuestions} answered ·{' '}
                  {progress.correctAnswers} correct
                </p>
              </div>
            </div>

            {reviewed && (
              <div className="sp-lock-note">
                <Icon name="lock" />
                <span>Your submission was reviewed, so answers and uploads are locked.</span>
              </div>
            )}
            {!reviewed && !inProgress && (
              <div className="sp-lock-note sp-lock-note-info">
                <Icon name="clock" />
                <span>Start the lesson to answer these questions.</span>
              </div>
            )}

            {groups.length === 0 ? (
              <div className="sp-empty sp-empty-inline">
                <span className="empty-state-icon">
                  <Icon name="review" />
                </span>
                <strong>No questions for this lesson</strong>
                <p>You can head straight to the upload section.</p>
              </div>
            ) : (
              groups.map(([checkpoint, items]) => {
                const bucket = progress.byCheckpoint.find((entry) => entry.checkpoint === checkpoint);
                return (
                  <div className="sp-checkpoint" key={checkpoint}>
                    <div className="sp-checkpoint-head">
                      <span className="sp-checkpoint-tag">Checkpoint at {checkpointTime(checkpoint)}</span>
                      {bucket && (
                        <span className="sp-checkpoint-count">
                          {bucket.answeredQuestions}/{bucket.totalQuestions} answered
                        </span>
                      )}
                    </div>
                    {items.map((question) => {
                      const answer = question.myAnswer;
                      const selectedValue = draftAnswers[question.id] ?? answer?.selectedAnswer ?? '';
                      return (
                        <article className="sp-question" key={question.id}>
                          <p className="sp-question-text">{question.questionText}</p>
                          <div className="sp-choices">
                            {question.choices.map((choice) => (
                              <label
                                key={choice}
                                className={`sp-choice${selectedValue === choice ? ' is-selected' : ''}${
                                  answer?.selectedAnswer === choice
                                    ? answer.isCorrect
                                      ? ' is-correct'
                                      : ' is-wrong'
                                    : ''
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`question-${question.id}`}
                                  value={choice}
                                  checked={selectedValue === choice}
                                  disabled={!canAnswer}
                                  onChange={() =>
                                    setDraftAnswers((current) => ({ ...current, [question.id]: choice }))
                                  }
                                />
                                <span>{choice}</span>
                              </label>
                            ))}
                          </div>
                          {canAnswer && (
                            <div className="sp-question-actions">
                              <button
                                type="button"
                                className="button button-accept"
                                disabled={
                                  !draftAnswers[question.id] ||
                                  draftAnswers[question.id] === answer?.selectedAnswer ||
                                  answerBusy === question.id
                                }
                                onClick={() => void answerQuestion(question.id)}
                              >
                                <Icon name="check" />
                                {answer ? 'Update answer' : 'Save answer'}
                              </button>
                              {answer && (
                                <span
                                  className={`sp-answer-flag ${answer.isCorrect ? 'is-correct' : 'is-wrong'}`}
                                >
                                  {answer.isCorrect ? 'Correct' : 'Not quite yet'}
                                </span>
                              )}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                );
              })
            )}
          </section>
        </div>

        <aside className="sp-lesson-side">
          <section className="sp-card sp-side-card" aria-labelledby="progressTitle">
            <div className="sp-card-head">
              <span className="sp-card-icon sp-icon-brown">
                <Icon name="activity" />
              </span>
              <div>
                <h2 id="progressTitle">Your progress</h2>
                <p>{progressPct}% of questions answered</p>
              </div>
            </div>
            <div className="sp-progress-bar sp-progress-lg" aria-hidden="true">
              <span style={{ width: `${progressPct}%` }} />
            </div>
            <div className="sp-progress-stats">
              <div>
                <strong>{progress.totalQuestions}</strong>
                <span>Questions</span>
              </div>
              <div>
                <strong>{progress.answeredQuestions}</strong>
                <span>Answered</span>
              </div>
              <div>
                <strong>{progress.correctAnswers}</strong>
                <span>Correct</span>
              </div>
            </div>
            {progress.byCheckpoint.length > 0 && (
              <ul className="sp-checkpoint-list">
                {progress.byCheckpoint.map((bucket) => (
                  <li key={bucket.checkpoint}>
                    <span>Checkpoint at {checkpointTime(bucket.checkpoint)}</span>
                    <span>
                      {bucket.answeredQuestions}/{bucket.totalQuestions} · {bucket.correctAnswers} correct
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="sp-card sp-side-card" aria-labelledby="submissionTitle">
            <div className="sp-card-head">
              <span className="sp-card-icon sp-icon-orange">
                <Icon name="upload" />
              </span>
              <div>
                <h2 id="submissionTitle">Lesson submission</h2>
                <p>
                  {detail.submission.submitted
                    ? `Submitted ${detail.submission.submittedAt ? formatDateTime(detail.submission.submittedAt) : ''}`
                    : 'Upload photos of your work and an optional voice note.'}
                </p>
              </div>
            </div>

            {detail.submission.review && (
              <div className="sp-grade">
                <span className="sp-grade-score">
                  {Number.isInteger(detail.submission.review.grade)
                    ? detail.submission.review.grade
                    : detail.submission.review.grade.toFixed(1)}
                </span>
                <div>
                  <strong>Reviewed</strong>
                  <small>{formatDateTime(detail.submission.review.updatedAt)}</small>
                </div>
              </div>
            )}
            {detail.submission.review?.textReview && (
              <p className="sp-review-text">“{detail.submission.review.textReview}”</p>
            )}

            <div className="sp-files">
              <div className="sp-files-head">
                <span>Uploaded files ({existing.length})</span>
                {existing.length > 0 && canSubmitFiles && (
                  <span className="sp-files-hint">Remove one at a time</span>
                )}
              </div>
              {existing.length === 0 ? (
                <p className="sp-files-empty">No files uploaded yet.</p>
              ) : (
                <ul className="sp-file-list">
                  {existing.map((attachment) => (
                    <FileRow
                      key={attachment.id}
                      attachment={attachment}
                      busy={removingId === attachment.id}
                      disabled={!canSubmitFiles || removingId === attachment.id}
                      onRemove={() => void removeAttachment(attachment.id)}
                    />
                  ))}
                </ul>
              )}
            </div>

            {canSubmitFiles && (
              <>
                <div className="sp-uploader">
                  <div className="sp-uploader-head">
                    <span>Add files</span>
                    <span>
                      {uploadDrafts.filter((draft) => draft.type === 'IMAGE').length}/{MAX_IMAGES} images
                    </span>
                  </div>
                  <div className="sp-upload-actions">
                    <label className="sp-upload-button">
                      <Icon name="camera" />
                      Choose images
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        hidden
                        onChange={(event) => {
                          void pickImages(event.target.files);
                          event.target.value = '';
                        }}
                      />
                    </label>
                    {recording ? (
                      <button type="button" className="sp-record-button is-recording" onClick={stopRecording}>
                        <span className="sp-record-dot" />
                        Stop · {recordingSeconds}s
                      </button>
                    ) : (
                      <button type="button" className="sp-record-button" onClick={() => void startRecording()}>
                        <Icon name="mic" />
                        Record voice note
                      </button>
                    )}
                  </div>

                  {uploadDrafts.length > 0 && (
                    <ul className="sp-file-list sp-draft-list">
                      {uploadDrafts.map((draft) => (
                        <li className="sp-file-row" key={draft.id}>
                          <span className="sp-file-icon">
                            <Icon name={draft.type === 'VOICE' ? 'mic' : 'file'} />
                          </span>
                          <div className="sp-file-copy">
                            <strong title={draft.fileName}>{draft.fileName}</strong>
                            <span>
                              {draft.type === 'VOICE'
                                ? `Voice · ${draft.durationSeconds ?? 0}s`
                                : 'Image · ready to upload'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="button button-remove"
                            aria-label={`Remove ${draft.fileName}`}
                            onClick={() =>
                              setUploadDrafts((current) => current.filter((item) => item.id !== draft.id))
                            }
                          >
                            <Icon name="trash" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {existing.length > 0 && uploadDrafts.length > 0 && (
                  <p className="sp-replace-warning">
                    <Icon name="close" />
                    Saving replaces all {existing.length} uploaded file
                    {existing.length === 1 ? '' : 's'}. Only the new files above will be kept.
                  </p>
                )}

                <button
                  type="button"
                  className="create-course-button sp-submit-button"
                  disabled={uploadDrafts.length === 0 || saving}
                  onClick={() => void saveSubmission()}
                >
                  <Icon name="upload" />
                  {existing.length > 0 ? 'Replace all files' : 'Submit work'}
                </button>
              </>
            )}
          </section>
        </aside>
      </div>

      <footer className="page-footer">
        <span>Pharmacy Learning Portal</span>
        <span>
          <i /> Learning better, caring better.
        </span>
      </footer>

      {toastNode}

      <TimedQuestionModal
        open={activeTimedQuestion !== null && !timedAnswerBusy}
        question={activeTimedQuestion}
        onAnswer={handleTimedAnswer}
        onTimeout={handleTimedTimeout}
      />
    </>
  );
}

function FileRow({
  attachment,
  busy,
  disabled,
  onRemove,
}: {
  attachment: SubmissionAttachment;
  busy: boolean;
  disabled: boolean;
  onRemove: () => void;
}) {
  return (
    <li className="sp-file-row">
      <span className="sp-file-icon">
        <Icon name={attachment.type === 'VOICE' ? 'mic' : 'file'} />
      </span>
      <div className="sp-file-copy">
        <strong title={attachment.fileName ?? 'Attachment'}>
          {busy ? 'Removing…' : attachment.fileName ?? (attachment.type === 'VOICE' ? 'Voice note' : 'Image')}
        </strong>
        <span>
          {attachment.type === 'VOICE'
            ? `Voice${attachment.durationSeconds ? ` · ${attachment.durationSeconds}s` : ''}`
            : 'Image'}{' '}
          · {Math.max(1, Math.round(attachment.fileSizeBytes / 1024))} KB
        </span>
      </div>
      <button
        type="button"
        className="button button-remove"
        aria-label={`Remove ${attachment.fileName ?? 'file'}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <Icon name="trash" />
      </button>
    </li>
  );
}
