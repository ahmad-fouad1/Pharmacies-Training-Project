import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { api, ApiError } from '../services/api/client';
import TimedQuestionModal, { MAX_TIMED_ATTEMPTS } from '../features/courses/TimedQuestionModal';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import { notifyDataChanged } from '../lib/events';
import type {
  AssignmentStatus,
  CompletionEvaluation,
  SkippingPolicy,
  StudentAssignmentDetail,
  StudentQuestion,
  SubmissionAttachment,
  SubmissionAttachmentInput,
} from '../types';

const MAX_SUBMISSION_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 10;
const SEEK_TOLERANCE_SECONDS = 1;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/avif',
]);
const ALLOWED_IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif|avif)$/i;
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
]);
const ALLOWED_AUDIO_EXT = /\.(webm|ogg|m4a|mp4|mp3|wav)$/i;

const RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/mp4',
];

function preferredRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  return RECORDER_MIME_CANDIDATES.find((candidate) => MediaRecorder.isTypeSupported(candidate));
}

const PERMANENT_UPLOAD_ERROR_CODES = new Set([
  'INVALID_ATTACHMENT_CONTENT',
  'ATTACHMENT_TOO_LARGE',
  'VOICE_ALREADY_UPLOADED',
  'SUBMISSION_ALREADY_REVIEWED',
  'VALIDATION_ERROR',
  'ASSIGNMENT_NOT_IN_PROGRESS',
]);

function normalizeMime(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

const IMAGE_MAX_EDGE = 1600;
const IMAGE_JPEG_QUALITY = 0.75;
/** Below this size re-encoding rarely helps; skip the canvas work. */
const IMAGE_COMPRESS_THRESHOLD = 300 * 1024;

/**
 * Browsers expose the microphone only in a secure context, so plain HTTP hides
 * `navigator.mediaDevices` entirely — no code here can bring it back, the only
 * honest move is to name the real cause instead of blaming the browser.
 */
const INSECURE_CONTEXT = !window.isSecureContext;
const RECORDER_MISSING =
  !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined';

const STATUS_META: Record<AssignmentStatus, { label: string; tone: string }> = {
  NOT_STARTED: { label: 'لم تبدأ', tone: 'not-started' },
  IN_PROGRESS: { label: 'قيد التنفيذ', tone: 'in-progress' },
  COMPLETED: { label: 'مكتملة', tone: 'completed' },
};

interface UploadDraft {
  id: string;
  type: 'IMAGE' | 'VOICE';
  fileName: string;
  mimeType: string;
  /** Held as a Blob so the browser can stream it; no base64 in memory or JSON. */
  file: Blob;
  durationSeconds?: number;
  status: 'uploading' | 'failed';
}

function localId() {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

async function decodeImageSource(
  file: File,
): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      } catch {
        // Fall through to HTMLImageElement decoding.
      }
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Image decode failed'));
      element.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Downscale + re-encode an image draft as JPEG so photos of notes fit the
 * submission budget. Returns the original file when compression can't shrink it.
 */
async function compressImage(file: File): Promise<File> {
  let cleanup: (() => void) | null = null;
  try {
    const decoded = await decodeImageSource(file);
    cleanup = decoded.cleanup;
    if (decoded.width <= 0 || decoded.height <= 0) return file;
    const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    // JPEG has no alpha channel; white matches the page background.
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, width, height);
    context.drawImage(decoded.source, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', IMAGE_JPEG_QUALITY),
    );
    if (!blob || blob.size >= file.size) return file;
    const base = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  } finally {
    cleanup?.();
  }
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

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('ar-EG-u-nu-latn', {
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

function formatBytes(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} ميغابايت`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} كيلوبايت`;
  return `${bytes} بايت`;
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
  const [uploadDrafts, setUploadDrafts] = useState<UploadDraft[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [removingId, setRemovingId] = useState('');
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const startingMicRef = useRef(false);
  const secondsRef = useRef(0);
  const timerRef = useRef<number | undefined>(undefined);
  const activeAssignmentIdRef = useRef(id);
  const uploadQueueRef = useRef<Promise<void>>(Promise.resolve());

  // Timed question state
  const [activeTimedQuestion, setActiveTimedQuestion] = useState<StudentQuestion | null>(null);
  const [timedAttempt, setTimedAttempt] = useState(1);
  const [timedAnswerBusy, setTimedAnswerBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const youtubePlayerRef = useRef<any>(null);
  const queueRef = useRef<StudentQuestion[]>([]);
  const shownIdsRef = useRef<Set<string>>(new Set());
  const attemptsRef = useRef<Map<string, number>>(new Map());
  const resumeAfterRef = useRef(false);

  // Skipping policy
  const [skippingPolicy, setSkippingPolicy] = useState<SkippingPolicy>('ALLOWED');
  const lastKnownTimeRef = useRef<number>(0);
  const seekRestoringRef = useRef(false);
  const youtubePlaybackStateRef = useRef<number>(-1); // -1 = unstarted, 0 = ended, 1 = playing, 2 = paused
  const youtubeLastValidTimeRef = useRef<number>(0);
  const youtubeExpectedTimeRef = useRef<number>(0);
  const youtubeMonitoringRef = useRef<number | null>(null);

  // Manual finish
  const [completion, setCompletion] = useState<CompletionEvaluation | null>(null);
  const [finishing, setFinishing] = useState(false);
  const videoEndedPingRef = useRef(false);

  const load = useCallback(async (assignmentId: string) => {
    setLoading(true);
    try {
      const [detailResult, questionResult, policyResult] = await Promise.all([
        api.getMyAssignment(assignmentId),
        api.listMyAssignmentQuestions(assignmentId),
        api.getAssignmentSkippingPolicy(assignmentId),
      ]);
      setDetail(detailResult.assignment);
      setQuestions(questionResult.questions);
      setSkippingPolicy(policyResult.skipping);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل هذا الدرس.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    activeAssignmentIdRef.current = id;
    if (!id) return;
    // Switching lessons keeps this component instance alive, so the previous lesson's
    // queue, lock state and staged files must not carry over into the next one.
    queueRef.current = [];
    shownIdsRef.current = new Set();
    attemptsRef.current = new Map();
    resumeAfterRef.current = false;
    videoEndedPingRef.current = false;
    startingMicRef.current = false;
    setActiveTimedQuestion(null);
    setTimedAttempt(1);
    setCompletion(null);
    setUploadDrafts([]);
    window.clearInterval(timerRef.current);
    timerRef.current = undefined;
    if (recorderRef.current) {
      recorderRef.current.onstop = null;
      recorderRef.current.ondataavailable = null;
      recorderRef.current.stream.getTracks().forEach((track) => track.stop());
      if (recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore stop errors during cleanup.
        }
      }
      recorderRef.current = null;
    }
    setRecording(false);
    setRecordingSeconds(0);
    // The old iframe is already gone; nulling lets the next one attach a fresh player.
    youtubePlayerRef.current = null;
    youtubePlaybackStateRef.current = -1;
    youtubeLastValidTimeRef.current = 0;
    youtubeExpectedTimeRef.current = 0;
    lastKnownTimeRef.current = 0;
    seekRestoringRef.current = false;
    void load(id);
  }, [id, load]);

  useEffect(
    () => () => {
      activeAssignmentIdRef.current = '';
      window.clearInterval(timerRef.current);
      if (recorderRef.current) {
        recorderRef.current.onstop = null;
        recorderRef.current.ondataavailable = null;
        recorderRef.current.stream.getTracks().forEach((track) => track.stop());
        if (recorderRef.current.state !== 'inactive') {
          try {
            recorderRef.current.stop();
          } catch {
            // Ignore stop errors on unmount.
          }
        }
        recorderRef.current = null;
      }
    },
    [],
  );

  const lessonInProgress = detail?.status === 'IN_PROGRESS';
  const lessonVideoUrl = detail?.course.videoUrl ?? null;
  const lessonKind = lessonVideoUrl ? lessonMedia(lessonVideoUrl).kind : null;

  // A native file is driven through the element; a YouTube embed only answers through the
  // IFrame API wrapper, so both are hidden behind one position/playback controller.
  const player = useMemo(() => {
    if (!lessonKind) return null;
    const isYoutube = lessonKind === 'youtube';
    return {
      position(): number | null {
        if (!isYoutube) return videoRef.current ? videoRef.current.currentTime : null;
        const yt = youtubePlayerRef.current;
        if (!yt || typeof yt.getCurrentTime !== 'function') return null;
        try {
          return yt.getCurrentTime() as number;
        } catch {
          return null;
        }
      },
      isPlaying(): boolean {
        if (!isYoutube) {
          return Boolean(videoRef.current && !videoRef.current.paused && !videoRef.current.ended);
        }
        return youtubePlayerRef.current?.getPlayerState?.() === 1;
      },
      pause() {
        if (isYoutube) youtubePlayerRef.current?.pauseVideo?.();
        else videoRef.current?.pause();
      },
      play() {
        if (isYoutube) youtubePlayerRef.current?.playVideo?.();
        else void videoRef.current?.play().catch(() => undefined);
      },
    };
  }, [lessonKind]);

  /**
   * `seeking` fires after currentTime has already moved, so the baseline can
   * never be read back from the element — it is the furthest watched position.
   */
  const handleVideoSeeking = useCallback(() => {
    const video = videoRef.current;
    if (!video || seekRestoringRef.current || skippingPolicy !== 'NOT_ALLOWED') return;
    if (Math.abs(video.currentTime - lastKnownTimeRef.current) > SEEK_TOLERANCE_SECONDS) {
      seekRestoringRef.current = true;
      video.currentTime = lastKnownTimeRef.current;
    }
  }, [skippingPolicy]);

  const handleVideoSeeked = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (
      skippingPolicy === 'NOT_ALLOWED' &&
      Math.abs(video.currentTime - lastKnownTimeRef.current) > SEEK_TOLERANCE_SECONDS
    ) {
      // The browser committed the jump before the reset could intercept it.
      seekRestoringRef.current = true;
      video.currentTime = lastKnownTimeRef.current;
      return;
    }
    lastKnownTimeRef.current = video.currentTime;
    seekRestoringRef.current = false;
  }, [skippingPolicy]);

  const handleVideoTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || seekRestoringRef.current) return;
    lastKnownTimeRef.current = video.currentTime;
  }, []);

  /** Monitor YouTube playback and prevent unauthorized seeking when NOT_ALLOWED. */
  useEffect(() => {
    if (skippingPolicy !== 'NOT_ALLOWED' || lessonKind !== 'youtube') return;

    const checkInterval = 500; // Check every 500ms for smoother detection
    let previousTime = 0;
    let playbackSpeed = 1;

    const monitorYouTubePlayback = () => {
      const yt = youtubePlayerRef.current;
      if (!yt || typeof yt.getCurrentTime !== 'function') return;

      try {
        const currentTime = yt.getCurrentTime() as number;
        const playerState = yt.getPlayerState() as number;
        const duration = yt.getDuration() as number;

        // Track playback state changes
        if (playerState !== youtubePlaybackStateRef.current) {
          youtubePlaybackStateRef.current = playerState;
          
          // When resuming from pause, reset expected time
          if (playerState === 1) { // Playing
            youtubeExpectedTimeRef.current = currentTime;
          }
        }

        // Get current playback speed
        try {
          playbackSpeed = yt.getPlaybackRate() as number || 1;
        } catch {
          playbackSpeed = 1;
        }

        // Calculate expected time based on elapsed time and playback speed
        const elapsedSeconds = checkInterval / 1000;
        const expectedAdvance = elapsedSeconds * playbackSpeed;
        
        // Allow 5 second tolerance beyond expected advance
        const maxAllowedJump = expectedAdvance + 5;
        
        // Detect forward seeking attempts
        const timeDiff = currentTime - previousTime;
        
        if (timeDiff > maxAllowedJump && playerState === 1) {
          // User attempted to skip forward more than allowed
          const safePosition = previousTime + expectedAdvance;
          
          // Ensure we don't go beyond video duration
          const seekTarget = Math.min(safePosition, duration - 0.1);
          
          // Seek back to the last valid position
          yt.seekTo(seekTarget, true);
          
          // Update tracking refs
          youtubeLastValidTimeRef.current = seekTarget;
          youtubeExpectedTimeRef.current = seekTarget;
          previousTime = seekTarget;
          
          console.log(`[YouTube Seek Prevention] Blocked forward seek: ${currentTime.toFixed(2)}s → ${seekTarget.toFixed(2)}s`);
        } else if (timeDiff < -maxAllowedJump && playerState === 1) {
          // Large backward jump detected (rewind attempt during playback)
          // Allow rewinding but track it
          youtubeLastValidTimeRef.current = currentTime;
          youtubeExpectedTimeRef.current = currentTime;
          previousTime = currentTime;
        } else if (Math.abs(timeDiff) <= maxAllowedJump || playerState === 2) {
          // Normal playback or paused - update tracking
          if (playerState === 1) { // Playing
            youtubeLastValidTimeRef.current = currentTime;
            youtubeExpectedTimeRef.current = currentTime;
            previousTime = currentTime;
          } else if (playerState === 2) { // Paused
            // Don't update previousTime when paused to allow free rewinding
            youtubeLastValidTimeRef.current = currentTime;
          }
        }
      } catch (error) {
        // Silently handle errors from YouTube API calls
        console.warn('[YouTube Monitoring] Error checking playback:', error);
      }
    };

    // Start monitoring
    youtubeMonitoringRef.current = window.setInterval(monitorYouTubePlayback, checkInterval);

    return () => {
      if (youtubeMonitoringRef.current !== null) {
        clearInterval(youtubeMonitoringRef.current);
        youtubeMonitoringRef.current = null;
      }
    };
  }, [skippingPolicy, lessonKind]);

  const markShown = useCallback((questionId: string) => {
    shownIdsRef.current = new Set(shownIdsRef.current).add(questionId);
  }, []);

  // Show the next queued question, or resume the lesson once nothing is pending.
  const advanceQueue = useCallback(() => {
    queueRef.current = queueRef.current.slice(1);
    const next = queueRef.current[0];
    if (next) {
      setActiveTimedQuestion(next);
      setTimedAttempt((attemptsRef.current.get(next.id) ?? 0) + 1);
      return;
    }
    setActiveTimedQuestion(null);
    if (resumeAfterRef.current) {
      resumeAfterRef.current = false;
      player?.play();
    }
  }, [player]);

  useEffect(() => {
    if (!lessonInProgress || !player) return;

    const openQueue = (crossed: StudentQuestion[]) => {
      queueRef.current = crossed;
      // Auto-resume only when the student was actually watching — never when they had
      // paused the lesson themselves before the question interrupted them.
      resumeAfterRef.current = player.isPlaying();
      player.pause();
      setActiveTimedQuestion(crossed[0]);
      setTimedAttempt((attemptsRef.current.get(crossed[0].id) ?? 0) + 1);
    };

    const tick = () => {
      if (queueRef.current.length > 0) return;
      const currentTime = player.position();
      if (currentTime === null) return;

      // Reaching a checkpoint by playing to it and crossing it by scrubbing are the same
      // test, so one jump from 2:00 to 8:00 queues the 3, 5 and 7 questions together.
      const crossed = questions.filter(
        (question) =>
          !question.myAnswer &&
          !shownIdsRef.current.has(question.id) &&
          currentTime >= question.checkpoint * 60,
      );
      if (crossed.length > 0) openQueue(crossed);
    };

    tick();
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [lessonInProgress, player, questions]);

  if (loading) {
    return <div className="sp-lesson-state">جارٍ تحميل الدرس…</div>;
  }

  if (error || !detail) {
    return (
      <section className="sp-lesson-state" aria-live="polite">
        <span className="empty-state-icon">
          <Icon name="close" />
        </span>
        <strong>الدرس غير متاح</strong>
        <p dir="auto">{error || 'تعذّر العثور على هذه المهمّة.'}</p>
        <Link className="clear-filters-button" to="/me">
          العودة إلى تعلُّمي
        </Link>
      </section>
    );
  }

  const reviewed = detail.submission.status === 'REVIEWED';
  const inProgress = detail.status === 'IN_PROGRESS';
  const canSubmitFiles = inProgress && !reviewed;
  const status = STATUS_META[detail.status];
  const media = detail.course.videoUrl ? lessonMedia(detail.course.videoUrl) : null;
  const canPlayMedia = Boolean(media) && (inProgress || detail.status === 'COMPLETED');
  const existing = detail.submission.attachments;
  const hasImageUpload = existing.some((attachment) => attachment.type === 'IMAGE');
  const hasVoiceUpload = existing.some((attachment) => attachment.type === 'VOICE');
  const hasVoiceDraft = uploadDrafts.some((draft) => draft.type === 'VOICE');
  const voiceUploading = uploadDrafts.some(
    (draft) => draft.type === 'VOICE' && draft.status === 'uploading',
  );
  const imageUploading =
    imageBusy ||
    uploadDrafts.some((draft) => draft.type === 'IMAGE' && draft.status === 'uploading');
  const isUploading = imageBusy || uploadDrafts.some((draft) => draft.status === 'uploading');
  const totalImageCount =
    existing.filter((item) => item.type === 'IMAGE').length +
    uploadDrafts.filter((draft) => draft.type === 'IMAGE').length;
  // The 5 MB budget belongs to the whole submission, not to one request, so
  // already-stored files count against it too.
  const storedBytes = existing.reduce((total, item) => total + item.fileSizeBytes, 0);
  const draftBytes = uploadDrafts.reduce((total, item) => total + item.file.size, 0);
  const usedBytes = storedBytes + draftBytes;
  const remainingBytes = Math.max(MAX_SUBMISSION_BYTES - usedBytes, 0);
  const progress = detail.progress;
  const progressPct =
    progress.totalQuestions > 0
      ? Math.round((progress.answeredQuestions / progress.totalQuestions) * 100)
      : 0;
  const due =
    detail.status === 'COMPLETED'
      ? { text: 'مكتملة', tone: 'done' }
      : detail.overdue
        ? { text: `تجاوز الموعد — كان الموعد النهائي ${formatDate(detail.dueDate)}`, tone: 'overdue' }
        : { text: `الموعد النهائي ${formatDate(detail.dueDate)}`, tone: 'normal' };

  const startLesson = async () => {
    try {
      const result = await api.startMyAssignment(detail.id);
      setDetail(result.assignment);
      show('بدأ الدرس. بالتوفيق!');
      notifyDataChanged();
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر بدء هذا الدرس.', 'error');
    }
  };

  const enqueueUpload = (assignmentId: string, drafts: UploadDraft[]): Promise<boolean> => {
    if (drafts.length === 0) return Promise.resolve(true);

    const draftIds = new Set(drafts.map((draft) => draft.id));
    const payload: SubmissionAttachmentInput[] = drafts.map((draft) => ({
      type: draft.type,
      mimeType: draft.mimeType,
      fileName: draft.fileName,
      ...(draft.durationSeconds ? { durationSeconds: draft.durationSeconds } : {}),
      file: draft.file,
    }));

    const run = async (): Promise<boolean> => {
      if (activeAssignmentIdRef.current !== assignmentId) return false;
      try {
        let result;
        try {
          result = await api.submitMyAssignment(assignmentId, payload);
        } catch (firstErr) {
          if (firstErr instanceof ApiError && firstErr.code === 'DUPLICATE_RESOURCE') {
            result = await api.submitMyAssignment(assignmentId, payload);
          } else {
            throw firstErr;
          }
        }

        if (activeAssignmentIdRef.current !== assignmentId) return false;

        setUploadDrafts((current) => current.filter((item) => !draftIds.has(item.id)));
        setCompletion(null);
        setDetail((current) =>
          current && current.id === assignmentId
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

        const successMessage =
          drafts.length === 1 && drafts[0].type === 'VOICE'
            ? 'تم رفع التسجيل الصوتي وحفظه.'
            : drafts.length === 1
              ? 'تم رفع الصورة وحفظها.'
              : 'تم رفع الملفات وحفظها.';
        show(successMessage);
        notifyDataChanged();
        return true;
      } catch (err) {
        if (activeAssignmentIdRef.current !== assignmentId) return false;
        const isPermanent =
          err instanceof ApiError && PERMANENT_UPLOAD_ERROR_CODES.has(err.code);
        if (isPermanent) {
          setUploadDrafts((current) => current.filter((item) => !draftIds.has(item.id)));
        } else {
          setUploadDrafts((current) =>
            current.map((item) =>
              draftIds.has(item.id) ? { ...item, status: 'failed' } : item,
            ),
          );
        }
        show(err instanceof Error ? err.message : 'تعذّر رفع الملف.', 'error');
        return false;
      }
    };

    const next = uploadQueueRef.current.then(run, run);
    uploadQueueRef.current = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  };

  const retryFailedDrafts = (draftId?: string): Promise<boolean> => {
    const targets = uploadDrafts.filter(
      (item) => item.status === 'failed' && (!draftId || item.id === draftId),
    );
    if (targets.length === 0) return Promise.resolve(true);
    const targetIds = new Set(targets.map((item) => item.id));
    const refreshed = targets.map((item) => ({ ...item, status: 'uploading' as const }));
    setUploadDrafts((current) =>
      current.map((item) => (targetIds.has(item.id) ? { ...item, status: 'uploading' } : item)),
    );
    return enqueueUpload(detail.id, refreshed);
  };

  const addVoiceBlob = (blob: Blob, durationSeconds: number) => {
    if (blob.size === 0) {
      show('لم يتم التقاط أي صوت. حاول التسجيل مرة أخرى.', 'error');
      return;
    }
    const imageBytes = uploadDrafts
      .filter((item) => item.type === 'IMAGE')
      .reduce((total, item) => total + item.file.size, 0);
    if (storedBytes + imageBytes + blob.size > MAX_SUBMISSION_BYTES) {
      show(
        `يتجاوز هذا التسجيل الحد الأقصى لحجم التسليم البالغ ${formatBytes(MAX_SUBMISSION_BYTES)} — ` +
          `المتبقي ${formatBytes(Math.max(MAX_SUBMISSION_BYTES - storedBytes - imageBytes, 0))}.`,
        'error',
      );
      return;
    }
    const mimeType = blob.type || 'audio/webm';
    const rawSubtype = mimeType.split('/')[1]?.split(';')[0]?.trim().toLowerCase() || 'webm';
    const extension = rawSubtype === 'mp4' || rawSubtype === 'x-m4a' ? 'm4a' : rawSubtype;
    const draft: UploadDraft = {
      id: localId(),
      type: 'VOICE',
      fileName: `voice-note.${extension}`,
      mimeType,
      file: blob,
      durationSeconds: Math.max(1, Math.min(3600, Math.round(durationSeconds))),
      status: 'uploading',
    };
    setUploadDrafts((current) => [...current.filter((item) => item.type !== 'VOICE'), draft]);
    void enqueueUpload(detail.id, [draft]);
  };

  const startRecording = async () => {
    if (recording || startingMicRef.current || voiceUploading) return;
    if (INSECURE_CONTEXT) {
      show('الاتصال غير آمن (HTTP) — التسجيل الصوتي لا يعمل إلا عبر HTTPS أو localhost.', 'error');
      return;
    }
    if (RECORDER_MISSING) {
      show('التسجيل الصوتي غير مدعوم في هذا المتصفّح.', 'error');
      return;
    }
    const recordingAssignmentId = detail.id;
    startingMicRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (activeAssignmentIdRef.current !== recordingAssignmentId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const preferredMime = preferredRecorderMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          ...(preferredMime ? { mimeType: preferredMime } : {}),
          audioBitsPerSecond: 64_000,
        });
      } catch {
        recorder = new MediaRecorder(stream);
      }
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (activeAssignmentIdRef.current !== recordingAssignmentId) return;
        const blob = new Blob(chunks, {
          type: recorder.mimeType || preferredMime || 'audio/webm',
        });
        addVoiceBlob(blob, secondsRef.current);
      };
      recorder.start(1000);
      secondsRef.current = 0;
      setRecordingSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        secondsRef.current += 1;
        setRecordingSeconds(secondsRef.current);
      }, 1000);
    } catch {
      show('تم حظر الوصول إلى الميكروفون.', 'error');
    } finally {
      startingMicRef.current = false;
    }
  };

  const stopRecording = () => {
    window.clearInterval(timerRef.current);
    timerRef.current = undefined;
    setRecording(false);
    const recorder = recorderRef.current;
    if (recorder) {
      recorderRef.current = null;
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        recorder.stream.getTracks().forEach((track) => track.stop());
      }
    }
  };

  const pickImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const targetAssignmentId = detail.id;
    setImageBusy(true);
    let accepted: UploadDraft[] = [];
    try {
      const existingImages = existing.filter((item) => item.type === 'IMAGE').length;
      let room =
        MAX_IMAGES - existingImages - uploadDrafts.filter((item) => item.type === 'IMAGE').length;
      let free = MAX_SUBMISSION_BYTES - usedBytes;
      for (const file of Array.from(files)) {
        if (room <= 0) {
          show(`يمكنك إرفاق ما يصل إلى ${MAX_IMAGES} صور إجمالًا.`, 'error');
          break;
        }
        if (file.size === 0) {
          show(`الملف \u2068${file.name}\u2069 فارغ.`, 'error');
          continue;
        }
        const baseMime = normalizeMime(file.type);
        const supportedImage = baseMime
          ? ALLOWED_IMAGE_MIMES.has(baseMime)
          : ALLOWED_IMAGE_EXT.test(file.name);
        if (!supportedImage) {
          show(
            `صيغة الملف \u2068${file.name}\u2069 غير مدعومة. الصيغ المسموحة للصور: JPEG, PNG, WebP, HEIC, AVIF.`,
            'error',
          );
          continue;
        }
        const candidate =
          file.size > IMAGE_COMPRESS_THRESHOLD ? await compressImage(file) : file;
        if (candidate.size > free) {
          const sizeLabel =
            candidate !== file
              ? `${formatBytes(candidate.size)} بعد الضغط`
              : formatBytes(candidate.size);
          show(
            `حجم الملف \u2068${file.name}\u2069 (${sizeLabel}) يتجاوز المساحة المتبقية، وهي ` +
              `${formatBytes(free)} من الحد الأقصى لحجم التسليم البالغ ${formatBytes(MAX_SUBMISSION_BYTES)}.`,
            'error',
          );
          continue;
        }
        free -= candidate.size;
        room -= 1;
        accepted.push({
          id: localId(),
          type: 'IMAGE',
          fileName: candidate.name,
          mimeType: candidate.type,
          file: candidate,
          status: 'uploading',
        });
      }
      if (accepted.length > 0 && activeAssignmentIdRef.current === targetAssignmentId) {
        setUploadDrafts((current) => [...current, ...accepted]);
      } else {
        accepted = [];
      }
    } finally {
      setImageBusy(false);
    }

    if (accepted.length > 0) {
      void enqueueUpload(targetAssignmentId, accepted);
    }
  };

  const pickVoiceFile = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (file.size === 0) {
      show(`الملف \u2068${file.name}\u2069 فارغ.`, 'error');
      return;
    }
    const baseMime = normalizeMime(file.type);
    const supportedAudio = baseMime
      ? ALLOWED_AUDIO_MIMES.has(baseMime)
      : ALLOWED_AUDIO_EXT.test(file.name);
    if (!supportedAudio) {
      show(
        `صيغة الملف \u2068${file.name}\u2069 غير مدعومة. الصيغ المسموحة للتسجيلات الصوتية: WebM, Ogg, M4A, MP3, WAV.`,
        'error',
      );
      return;
    }
    if (hasVoiceUpload) {
      show('يوجد تسجيل صوتي محفوظ — احذفه أولًا قبل رفع تسجيل آخر.', 'error');
      return;
    }
    const imageBytes = uploadDrafts
      .filter((item) => item.type === 'IMAGE')
      .reduce((total, item) => total + item.file.size, 0);
    if (storedBytes + imageBytes + file.size > MAX_SUBMISSION_BYTES) {
      show(
        `يتجاوز هذا الملف الحد الأقصى لحجم التسليم البالغ ${formatBytes(MAX_SUBMISSION_BYTES)} — ` +
          `المتبقي ${formatBytes(Math.max(MAX_SUBMISSION_BYTES - storedBytes - imageBytes, 0))}.`,
        'error',
      );
      return;
    }
    const draft: UploadDraft = {
      id: localId(),
      type: 'VOICE',
      fileName: file.name,
      mimeType: file.type,
      file,
      status: 'uploading',
    };
    setUploadDrafts((current) => [...current.filter((item) => item.type !== 'VOICE'), draft]);
    void enqueueUpload(detail.id, [draft]);
  };

  const removeAttachment = async (attachmentId: string) => {
    const targetAssignmentId = detail.id;
    setRemovingId(attachmentId);
    const runDelete = async () => {
      try {
        const result = await api.deleteMySubmissionAttachment(targetAssignmentId, attachmentId);
        if (activeAssignmentIdRef.current !== targetAssignmentId) return;
        setDetail((current) =>
          current && current.id === targetAssignmentId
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
        show('تم حذف الملف.');
        notifyDataChanged();
      } catch (err) {
        if (activeAssignmentIdRef.current === targetAssignmentId) {
          show(err instanceof Error ? err.message : 'تعذّر حذف هذا الملف.', 'error');
        }
      } finally {
        if (activeAssignmentIdRef.current === targetAssignmentId) {
          setRemovingId('');
        }
      }
    };
    const next = uploadQueueRef.current.then(runDelete, runDelete);
    uploadQueueRef.current = next;
    await next;
  };

  const handleTimedAnswer = async (questionId: string, selectedAnswer: string, timeToAnswer: number) => {
    // The question is identified by the pop-up that sent this, not by whoever happens to
    // be at the head of the queue now — an answer and an expiry can land in the same tick.
    const question = queueRef.current[0];
    if (!question || question.id !== questionId || timedAnswerBusy) return;

    setTimedAnswerBusy(true);
    const attempt = (attemptsRef.current.get(question.id) ?? 0) + 1;
    attemptsRef.current.set(question.id, attempt);
    try {
      const result = await api.answerMyAssignmentQuestion(
        detail.id,
        question.id,
        selectedAnswer,
        attempt,
        timeToAnswer,
      );
      setQuestions((current) =>
        current.map((item) =>
          item.id === question.id ? { ...item, myAnswer: result.myAnswer } : item,
        ),
      );
      setDetail((current) => (current ? { ...current, progress: result.progress } : current));

      if (!result.myAnswer.isCorrect && attempt < MAX_TIMED_ATTEMPTS) {
        // The queue head stays put, so the modal re-shows this same question with a new clock.
        setTimedAttempt(attempt + 1);
        show('إجابة غير صحيحة — تبقّت محاولة واحدة، وقد أُعيد تشغيل المؤقّت.', 'error');
        return;
      }

      markShown(question.id);
      show(result.myAnswer.isCorrect ? 'إجابة صحيحة!' : 'تم حفظ الإجابة. واصل التقدّم!');
      advanceQueue();
    } catch (err) {
      // A write that never landed should not have cost an attempt.
      attemptsRef.current.set(question.id, attempt - 1);
      show(err instanceof Error ? err.message : 'تعذّر حفظ هذه الإجابة.', 'error');
    } finally {
      setTimedAnswerBusy(false);
    }
  };

  const handleTimedTimeout = (questionId: string) => {
    const question = queueRef.current[0];
    if (!question || question.id !== questionId) return;

    markShown(question.id);
    show('انتهى الوقت — لم يعد بإمكانك الإجابة عن هذا السؤال.', 'error');
    advanceQueue();
  };

  // Reported once per visit; the server keeps only the first stamp it ever receives.
  // A plain function, not a hook: this block sits below the loading/error early returns.
  const pingVideoEnded = () => {
    if (!id || videoEndedPingRef.current) return;
    videoEndedPingRef.current = true;
    api
      .markMyAssignmentVideoEnded(id)
      .then((result) => {
        if (result.videoEndedAt) {
          setDetail((current) =>
            current && current.id === id
              ? { ...current, videoEndedAt: result.videoEndedAt }
              : current,
          );
        }
      })
      .catch(() => {
        videoEndedPingRef.current = false;
      });
  };

  const finishCourse = async () => {
    if (!detail || finishing || recording || isUploading) return;
    setFinishing(true);
    try {
      if (uploadDrafts.some((draft) => draft.status === 'failed')) {
        const recovered = await retryFailedDrafts();
        if (!recovered) return;
      }
      await uploadQueueRef.current;
      const result = await api.completeMyAssignment(detail.id);
      setDetail(result.assignment);
      setCompletion(result.evaluation);
      if (result.evaluation?.completed) {
        show('تم إكمال الكورس. أحسنت!');
        notifyDataChanged();
      }
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر إنهاء الكورس.', 'error');
    } finally {
      setFinishing(false);
    }
  };

  return (
    <>
      <section className="sp-lesson-hero sp-lesson-hero-compact" aria-labelledby="lessonTitle">
        <div className="course-breadcrumb">
          <Link to="/me">تعلُّمي</Link>
          <Icon name="chevron" />
          <span dir="auto">{detail.course.title}</span>
        </div>
        <div className="sp-lesson-head">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" /> {detail.course.status === 'PUBLISHED' ? 'درس منشور' : 'درس'}
            </div>
            <h1 id="lessonTitle" dir="auto">
              {detail.course.title}
              <span className="title-period">.</span>
            </h1>
            {detail.course.description && <p dir="auto">{detail.course.description}</p>}
            <div className="sp-lesson-meta">
              <span className={`sp-status sp-status-${status.tone}`}>{status.label}</span>
              <span className={`sp-due sp-due-${due.tone}`}>
                <Icon name={due.tone === 'overdue' ? 'close' : 'calendar'} />
                {due.text}
              </span>
              {detail.course.videoDuration && (
                <span className="sp-lesson-duration">
                  <Icon name="clock" />
                  {Math.round(detail.course.videoDuration / 60)} دقيقة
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
              <strong>هل أنت مستعد للبدء؟</strong>
              <p>ابدأ الدرس لإتاحة الفيديو والأسئلة ورفع الملفات.</p>
            </div>
            <button type="button" className="create-course-button" onClick={() => void startLesson()}>
              <Icon name="play" />
              بدء الدرس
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
                <h2 id="videoTitle">فيديو الدرس</h2>
                <p>شاهد الدرس، ثم أجب عن أسئلة نقاط التحقّق.</p>
              </div>
            </div>
            {media && canPlayMedia ? (
              media.kind === 'youtube' ? (
                <>
                  <div className="sp-video-frame">
                    <iframe
                      ref={(el) => {
                        if (!el || youtubePlayerRef.current) return;
                        const w = window as any;
                        const attach = () => {
                          if (youtubePlayerRef.current) return;
                          youtubePlayerRef.current = new w.YT.Player(el, {
                            events: {
                              onReady: (event: any) => {
                                // Initialize tracking when player is ready
                                youtubeLastValidTimeRef.current = 0;
                                youtubeExpectedTimeRef.current = 0;
                                youtubePlaybackStateRef.current = -1; // Unstarted
                              },
                              onStateChange: (event: { data?: number }) => {
                                const state = event?.data;
                                youtubePlaybackStateRef.current = state ?? -1;
                                
                                // Track state transitions
                                if (state === 0) {
                                  // Video ended
                                  pingVideoEnded();
                                } else if (state === 1) {
                                  // Started playing - update expected time
                                  try {
                                    const currentTime = youtubePlayerRef.current?.getCurrentTime() || 0;
                                    youtubeExpectedTimeRef.current = currentTime;
                                    youtubeLastValidTimeRef.current = currentTime;
                                  } catch {}
                                } else if (state === 2) {
                                  // Paused - allow free rewinding but track position
                                  try {
                                    const currentTime = youtubePlayerRef.current?.getCurrentTime() || 0;
                                    youtubeLastValidTimeRef.current = currentTime;
                                  } catch {}
                                }
                              },
                            },
                          });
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
                      title={`فيديو درس \u2068${detail.course.title}\u2069`}
                      allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  </div>
                  {skippingPolicy === 'NOT_ALLOWED' && (
                    <p className="sp-video-notice">
                      <Icon name="lock" />
                      <span>التنقّل داخل الفيديو معطّل لهذه المهمّة. شاهده من البداية إلى النهاية.</span>
                    </p>
                  )}
                </>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    className="sp-video"
                    controls
                    preload="metadata"
                    src={media.src}
                    onEnded={pingVideoEnded}
                    onSeeking={handleVideoSeeking}
                    onSeeked={handleVideoSeeked}
                    onTimeUpdate={handleVideoTimeUpdate}
                  >
                    لا يستطيع متصفّحك تشغيل هذا الفيديو.
                  </video>
                  {skippingPolicy === 'NOT_ALLOWED' && (
                    <p className="sp-video-notice">
                      <Icon name="lock" />
                      <span>التنقّل داخل الفيديو معطّل لهذه المهمّة. شاهده من البداية إلى النهاية.</span>
                    </p>
                  )}
                </>
              )
            ) : (
              <div className="sp-video-locked">
                <span>
                  <Icon name={detail.status === 'NOT_STARTED' ? 'lock' : 'play'} />
                </span>
                <strong>
                  {detail.status === 'NOT_STARTED'
                    ? 'سيُتاح الفيديو عند البدء'
                    : 'لا يوجد فيديو مرفق بهذا الدرس'}
                </strong>
                <p>
                  {detail.status === 'NOT_STARTED'
                    ? 'اضغط على «بدء الدرس» لبدء المشاهدة.'
                    : 'لا يوجد رابط درس لهذا الكورس، لذا يمكنك الانتقال مباشرةً إلى الأسئلة.'}
                </p>
              </div>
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
                <h2 id="progressTitle">تقدّمك</h2>
                <p>أجبت عن <bdi dir="ltr">{progressPct}%</bdi> من الأسئلة</p>
              </div>
            </div>
            <div className="sp-progress-bar sp-progress-lg" aria-hidden="true">
              <span style={{ width: `${progressPct}%` }} />
            </div>
            <div className="sp-progress-stats">
              <div>
                <strong>{progress.totalQuestions}</strong>
                <span>الأسئلة</span>
              </div>
              <div>
                <strong>{progress.answeredQuestions}</strong>
                <span>تمت الإجابة</span>
              </div>
              <div>
                <strong>{progress.correctAnswers}</strong>
                <span>إجابات صحيحة</span>
              </div>
            </div>
            {progress.byCheckpoint.length > 0 && (
              <ul className="sp-checkpoint-list">
                {progress.byCheckpoint.map((bucket) => (
                  <li key={bucket.checkpoint}>
                    <span>نقطة التحقّق عند <bdi dir="ltr">{checkpointTime(bucket.checkpoint)}</bdi></span>
                    <span>
                      <bdi dir="ltr">{bucket.answeredQuestions}/{bucket.totalQuestions}</bdi> · {bucket.correctAnswers} صحيحة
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
                <h2 id="submissionTitle">تسليم الدرس</h2>
                <p>
                  {detail.submission.submitted
                    ? `تم حفظ الملفات${detail.submission.submittedAt ? ` · آخر تحديث ${formatDateTime(detail.submission.submittedAt)}` : ''}`
                    : 'تُرفع الملفات وتُحفظ تلقائيًا بمجرد اختيار صورة أو إنهاء التسجيل الصوتي.'}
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
                  <strong>تمت المراجعة</strong>
                  <small>{formatDateTime(detail.submission.review.updatedAt)}</small>
                </div>
              </div>
            )}
            {detail.submission.review?.textReview && (
              <p className="sp-review-text" dir="auto">“{detail.submission.review.textReview}”</p>
            )}

            <div className="sp-files">
              <div className="sp-files-head">
                <span>الملفات المرفوعة ({existing.length})</span>
                {existing.length > 0 && canSubmitFiles && (
                  <span className="sp-files-hint">اضغط على أيقونة سلة المهملات لحذف كل ملف على حدة</span>
                )}
              </div>
              {existing.length === 0 ? (
                <p className="sp-files-empty">لم تُرفع أي ملفات بعد.</p>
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
              <div className="sp-uploader">
                <div className="sp-uploader-head">
                  <span>إضافة ملفات (رفع تلقائي)</span>
                  <span>
                    <bdi dir="ltr">
                      {totalImageCount}/{MAX_IMAGES}
                    </bdi>{' '}
                    صور
                  </span>
                </div>
                <div className="sp-upload-actions">
                  <label
                    className={`sp-upload-button${
                      imageUploading || totalImageCount >= MAX_IMAGES ? ' is-busy' : ''
                    }`}
                  >
                    <Icon name="camera" />
                    {imageBusy
                      ? 'جارٍ معالجة الصور…'
                      : imageUploading
                        ? 'جارٍ رفع الصور…'
                        : 'اختيار صور'}
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.heic,.avif,image/jpeg,image/png,image/webp,image/heic,image/avif"
                      multiple
                      hidden
                      disabled={imageUploading || totalImageCount >= MAX_IMAGES}
                      onChange={(event) => {
                        void pickImages(event.target.files);
                        event.target.value = '';
                      }}
                    />
                  </label>
                  {!hasVoiceUpload &&
                    !hasVoiceDraft &&
                    (recording ? (
                      <button
                        type="button"
                        className="sp-record-button is-recording"
                        onClick={stopRecording}
                      >
                        <span className="sp-record-dot" />
                        إيقاف · {recordingSeconds} ثانية
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="sp-record-button"
                          onClick={() => void startRecording()}
                        >
                          <Icon name="mic" />
                          تسجيل صوتي
                        </button>
                        <label className="sp-upload-button">
                          <Icon name="mic" />
                          رفع ملف صوتي
                          <input
                            type="file"
                            accept=".webm,.ogg,.m4a,.mp3,.wav,audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav"
                            hidden
                            onChange={(event) => {
                              pickVoiceFile(event.target.files);
                              event.target.value = '';
                            }}
                          />
                        </label>
                      </>
                    ))}
                  {!hasVoiceUpload && voiceUploading && (
                    <span className="sp-upload-button is-busy" role="status">
                      <Icon name="mic" />
                      جارٍ رفع التسجيل الصوتي…
                    </span>
                  )}
                </div>

                {hasVoiceUpload && (
                  <p className="sp-upload-hint">
                    <Icon name="mic" />
                    لديك تسجيل صوتي محفوظ — احذفه من القائمة أعلاه إذا أردت استبداله بآخر.
                  </p>
                )}

                {!hasVoiceUpload && hasVoiceDraft && !voiceUploading && (
                  <p className="sp-upload-hint">
                    <Icon name="mic" />
                    تعذّر رفع التسجيل الصوتي — أعد المحاولة أدناه أو احذفه لتسجيل غيره.
                  </p>
                )}

                <p className="sp-upload-hint">
                  <Icon name="info" />
                  تم استخدام {formatBytes(usedBytes)} من الحد الأقصى لحجم التسليم البالغ{' '}
                  {formatBytes(MAX_SUBMISSION_BYTES)} — المتبقي {formatBytes(remainingBytes)}.
                </p>

                {uploadDrafts.length > 0 && (
                  <ul className="sp-file-list sp-draft-list" aria-live="polite">
                    {uploadDrafts.map((draft) => (
                      <li
                        className={`sp-file-row${
                          draft.status === 'failed' ? ' is-failed' : ' is-uploading'
                        }`}
                        key={draft.id}
                      >
                        <span className="sp-file-icon">
                          <Icon name={draft.type === 'VOICE' ? 'mic' : 'file'} />
                        </span>
                        <div className="sp-file-copy">
                          <strong title={draft.fileName} dir="auto">
                            {draft.fileName}
                          </strong>
                          <span>
                            {draft.status === 'uploading'
                              ? `جارٍ الرفع… · ${formatBytes(draft.file.size)}`
                              : `تعذّر الرفع · ${formatBytes(draft.file.size)}`}
                          </span>
                        </div>
                        {draft.status === 'failed' && (
                          <div className="sp-draft-actions">
                            <button
                              type="button"
                              className="button sp-retry-button"
                              aria-label={`إعادة رفع \u2068${draft.fileName}\u2069`}
                              onClick={() => void retryFailedDrafts(draft.id)}
                            >
                              <Icon name="refresh" />
                              إعادة
                            </button>
                            <button
                              type="button"
                              className="button button-remove"
                              aria-label={`حذف \u2068${draft.fileName}\u2069`}
                              onClick={() =>
                                setUploadDrafts((current) =>
                                  current.filter((item) => item.id !== draft.id),
                                )
                              }
                            >
                              <Icon name="trash" />
                            </button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          <section className="sp-card sp-side-card" aria-labelledby="finishTitle">
            <div className="sp-card-head">
              <span className="sp-card-icon sp-icon-sage">
                <Icon name="award" />
              </span>
              <div>
                <h2 id="finishTitle">إنهاء الكورس</h2>
                <p>
                  {detail.status === 'COMPLETED'
                    ? 'تم التحقّق والإكمال بواسطة البوابة.'
                    : 'اضغط على الزر عندما تكون مستعدًا؛ تتحقّق البوابة من هذه المتطلبات قبل إكمال الكورس.'}
                </p>
              </div>
            </div>

            {detail.status === 'COMPLETED' ? (
              <div className="sp-finish-done">
                <span className="sp-finish-done-mark">
                  <Icon name="check" />
                </span>
                <div>
                  <strong>تم إكمال الكورس</strong>
                  <small>
                    {detail.completedAt ? formatDateTime(detail.completedAt) : 'التاريخ غير مسجّل'}
                    {detail.completedLate ? ` · بعد الموعد النهائي ${formatDate(detail.dueDate)}` : ''}
                  </small>
                </div>
                {typeof detail.performanceRate === 'number' && (
                  <div className="sp-performance-rate">
                    <span className="sp-performance-label">معدل الأداء</span>
                    <span className="sp-performance-value"><bdi dir="ltr">{detail.performanceRate.toFixed(1)}%</bdi></span>
                  </div>
                )}
              </div>
            ) : (
              <>
                <ul className="sp-finish-list">
                  <li className={detail.videoEndedAt ? 'is-done' : ''}>
                    <Icon name={detail.videoEndedAt ? 'check' : 'clock'} />
                    <span>شاهد فيديو الدرس حتى نهايته</span>
                  </li>
                  <li className={hasImageUpload ? 'is-done' : ''}>
                    <Icon name={hasImageUpload ? 'check' : 'clock'} />
                    <span>ارفع صورة واحدة على الأقل</span>
                  </li>
                  <li className={hasVoiceUpload ? 'is-done' : ''}>
                    <Icon name={hasVoiceUpload ? 'check' : 'clock'} />
                    <span>ارفع تسجيلًا صوتيًا واحدًا على الأقل</span>
                  </li>
                </ul>

                {completion && completion.missing.length > 0 && (
                  <p className="sp-finish-blocked">
                    <Icon name="close" />
                    <span>لم يكتمل بعد — لا تزال المتطلبات أعلاه غير مستوفاة.</span>
                  </p>
                )}

                {inProgress ? (
                  <button
                    type="button"
                    className="create-course-button sp-finish-button"
                    disabled={finishing || recording || isUploading}
                    onClick={() => void finishCourse()}
                  >
                    <Icon name="award" />
                    {recording
                      ? 'أنهِ التسجيل الصوتي أولًا…'
                      : isUploading
                        ? 'جارٍ رفع الملفات…'
                        : finishing
                          ? 'جارٍ التحقّق من عملك…'
                          : 'إنهاء الكورس'}
                  </button>
                ) : (
                  <p className="sp-finish-hint">
                    ابدأ الدرس أولًا — لا يمكن إنهاء الكورس إلا عندما يكون قيد التنفيذ.
                  </p>
                )}
              </>
            )}
          </section>
        </aside>
      </div>

      <footer className="page-footer">
        <span>بوابة التعلُّم الصيدلي</span>
        <span>
          <i /> تعلُّم أفضل، رعاية أفضل.
        </span>
      </footer>

      {toastNode}

      <TimedQuestionModal
        open={activeTimedQuestion !== null}
        question={activeTimedQuestion}
        attempt={timedAttempt}
        busy={timedAnswerBusy}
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
        <strong title={attachment.fileName ?? 'مرفق'} dir="auto">
          {busy ? 'جارٍ الحذف…' : attachment.fileName ?? (attachment.type === 'VOICE' ? 'تسجيل صوتي' : 'صورة')}
        </strong>
        <span>
          {attachment.type === 'VOICE'
            ? `تسجيل صوتي${attachment.durationSeconds ? ` · ${attachment.durationSeconds} ثانية` : ''}`
            : 'صورة'}{' '}
          · {Math.max(1, Math.round(attachment.fileSizeBytes / 1024))} كيلوبايت
        </span>
      </div>
      <button
        type="button"
        className="button button-remove"
        aria-label={`حذف \u2068${attachment.fileName ?? 'الملف'}\u2069`}
        disabled={disabled}
        onClick={onRemove}
      >
        <Icon name="trash" />
      </button>
    </li>
  );
}
