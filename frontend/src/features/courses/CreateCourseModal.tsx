import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ApiError, api } from '../../services/api/client';
import type { StudentListQuery } from '../../services/api/client';
import { Icon } from '../../components/ui/Icons';
import { isFutureDateOnly, tomorrowLocalDate } from '../../lib/dates';
import QuestionEditorFields, {
  emptyQuestionDraft,
  questionError,
  questionPayload,
  type QuestionDraftValue,
} from './QuestionEditorFields';
import type {
  CourseRecord,
  CourseStatus,
  Gender,
  LearningPathListItem,
  PathCourseEntry,
  ReferenceItem,
  StudentListItem,
} from '../../types';

const DESCRIPTION_MAX = 2000;
const TITLE_MAX = 120;
const DEFAULT_DURATION_MAX = 365;
/** Backend cap: a path listing holds at most 50 courses. */
const PATH_COURSE_CAP = 50;
/** Approved cap per create — assignments are sent one request per student. */
const ASSIGN_CAP = 50;
const PICKER_PAGE_SIZE = 20;
/** One page of this size is enough to prove a group selection is over the cap. */
const RESOLVE_PAGE_SIZE = ASSIGN_CAP + 1;

const STATUSES: CourseStatus[] = ['PUBLISHED', 'DRAFT', 'ARCHIVED'];
const GENDERS: Gender[] = ['FEMALE', 'MALE'];

type OptionKind = 'assign' | 'question' | 'path';

const OPTION_ORDER: OptionKind[] = ['assign', 'question', 'path'];

const OPTIONS: Record<
  OptionKind,
  { icon: string; label: string; hint: string; title: string; description: string; save: string }
> = {
  assign: {
    icon: 'users',
    label: 'تعيين هذا الكورس لمستخدمين أو مجموعات',
    hint: 'تعيين لمستخدمين أو مجموعات',
    title: 'تعيين هذا الكورس',
    description:
      'اختر مستخدمًا واحدًا أو أكثر أو مجموعة أو أكثر. اترك كل الخيارات دون تحديد لإبقاء الكورس بلا تعيين في الوقت الحالي.',
    save: 'حفظ المهمّة',
  },
  question: {
    icon: 'review',
    label: 'إضافة سؤال إلى هذا الكورس',
    hint: 'إضافة سؤال',
    title: 'إضافة سؤال للكورس',
    description: 'أنشئ سؤالًا متعدد الخيارات لإضافته إلى الكورس.',
    save: 'إضافة سؤال',
  },
  path: {
    icon: 'path',
    label: 'إضافة هذا الكورس إلى مسار تعليمي',
    hint: 'إضافة إلى مسار',
    title: 'إضافة الكورس إلى مسار',
    description: 'اختر مسارًا تعليميًا واحدًا أو أكثر من المسارات الموجودة لهذا الكورس.',
    save: 'حفظ المسارات',
  },
};

export interface CourseCreateReport {
  course: CourseRecord;
  assigned: number;
  alreadyOpen: number;
  questions: number;
  paths: string[];
  failures: string[];
}

interface QuestionDraft extends QuestionDraftValue {
  key: number;
}

const emptyQuestion = (key: number): QuestionDraft => ({ ...emptyQuestionDraft(), key });

/** Who receives the course: hand-picked students plus whole groups. */
interface Criteria {
  picked: StudentListItem[];
  branchIds: string[];
  jobIds: string[];
  genders: Gender[];
}

const EMPTY_CRITERIA: Criteria = {
  picked: [],
  branchIds: [],
  jobIds: [],
  genders: [],
};

interface FieldErrors {
  title?: string;
  description?: string;
  videoUrl?: string;
  videoMinutes?: string;
  defaultDuration?: string;
  questions?: string;
}

function message(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback;
}

function toggled<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || '?'
  );
}

export default function CreateCourseModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess: (report: CourseCreateReport) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const optionRef = useRef<HTMLDialogElement>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoMinutes, setVideoMinutes] = useState('');
  const [defaultDuration, setDefaultDuration] = useState('7');
  const [status, setStatus] = useState<CourseStatus>('PUBLISHED');
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState('');

  /** Which secondary window is on top; null keeps only the create window. */
  const [activeOption, setActiveOption] = useState<OptionKind | null>(null);

  const [userTerm, setUserTerm] = useState('');
  const [users, setUsers] = useState<StudentListItem[]>([]);
  const [userTotal, setUserTotal] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const [userLoading, setUserLoading] = useState(false);
  const [userError, setUserError] = useState('');

  const [branches, setBranches] = useState<ReferenceItem[]>([]);
  const [jobs, setJobs] = useState<ReferenceItem[]>([]);
  const [referenceError, setReferenceError] = useState('');
  const [referenceState, setReferenceState] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    'idle',
  );

  const [criteria, setCriteria] = useState<Criteria>(EMPTY_CRITERIA);
  const [draftCriteria, setDraftCriteria] = useState<Criteria>(EMPTY_CRITERIA);
  const [assignedUsers, setAssignedUsers] = useState<StudentListItem[]>([]);
  const [resolving, setResolving] = useState(false);
  const [skippingPolicy, setSkippingPolicy] = useState<'ALLOWED' | 'NOT_ALLOWED'>('NOT_ALLOWED');
  const [assignStartDate, setAssignStartDate] = useState('');

  const [pathTerm, setPathTerm] = useState('');
  const [paths, setPaths] = useState<LearningPathListItem[]>([]);
  const [pathTotal, setPathTotal] = useState(0);
  const [pathPage, setPathPage] = useState(1);
  const [pathLoading, setPathLoading] = useState(false);
  const [pathError, setPathError] = useState('');
  const [selectedPaths, setSelectedPaths] = useState<LearningPathListItem[]>([]);
  const [draftPaths, setDraftPaths] = useState<LearningPathListItem[]>([]);

  const [questions, setQuestions] = useState<QuestionDraft[]>([]);
  const [draft, setDraft] = useState<QuestionDraft>(emptyQuestion(1));
  const [draftError, setDraftError] = useState('');
  const [questionKey, setQuestionKey] = useState(2);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState('');
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);

  // Layout effects so a window never paints a frame while opening or emptying.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useLayoutEffect(() => {
    const dialog = optionRef.current;
    if (!dialog) return;
    if (activeOption && !dialog.open) dialog.showModal();
    if (!activeOption && dialog.open) dialog.close();
  }, [activeOption]);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setVideoUrl('');
    setVideoMinutes('');
    setDefaultDuration('7');
    setStatus('PUBLISHED');
    setActiveOption(null);
    setUserTerm('');
    setUsers([]);
    setUserTotal(0);
    setUserPage(1);
    setUserError('');
    setReferenceError('');
    setReferenceState('idle');
    setCriteria(EMPTY_CRITERIA);
    setDraftCriteria(EMPTY_CRITERIA);
    setAssignedUsers([]);
    setResolving(false);
    setAssignStartDate('');
    setPathTerm('');
    setPaths([]);
    setPathTotal(0);
    setPathPage(1);
    setPathError('');
    setSelectedPaths([]);
    setDraftPaths([]);
    setQuestions([]);
    setDraft(emptyQuestion(1));
    setDraftError('');
    setQuestionKey(2);
    setErrors({});
    setFormError('');
    setProgress('');
    setBusy(false);
  };

  /** Probes the pasted URL for its true duration and fills the minutes field. */
  const detectDuration = () => {
    const url = videoUrl.trim();
    if (!url) {
      setDetectError('الصق رابط الفيديو أولًا.');
      return;
    }
    // YouTube embed: spin up a hidden IFrame player, read getDuration on ready.
    const youtube = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/.exec(url);
    if (youtube) {
      setDetecting(true);
      setDetectError('');
      const container = document.createElement('div');
      container.style.position = 'absolute';
      container.style.left = '-9999px';
      container.style.width = '1px';
      container.style.height = '1px';
      container.style.overflow = 'hidden';
      document.body.appendChild(container);

      const iframe = document.createElement('iframe');
      iframe.src = `https://www.youtube.com/embed/${youtube[1]}?enablejsapi=1`;
      iframe.style.border = '0';
      container.appendChild(iframe);

      let timedOut = false;
      const timeout = window.setTimeout(() => {
        timedOut = true;
        setDetecting(false);
        setDetectError('لم يتم تحميل الفيديو في الوقت المحدد — حاول مرة أخرى أو أدخل المدة يدويًا.');
        document.body.removeChild(container);
      }, 15_000);

      const cleanup = () => {
        if (timedOut) return;
        window.clearTimeout(timeout);
        setDetecting(false);
        document.body.removeChild(container);
      };

      const w = window as any;
      const attach = () => {
        if (timedOut) return;
        try {
          const player = new w.YT.Player(iframe, {
            events: {
              onReady: () => {
                if (timedOut) return;
                const seconds = player.getDuration();
                if (seconds > 0) {
                  const mins = Math.round(seconds / 60);
                  setVideoMinutes(String(mins));
                  setDetectError('');
                } else {
                  setDetectError('تعذّر تحديد مدة الفيديو.');
                }
                cleanup();
              },
              onError: () => {
                if (timedOut) return;
                setDetectError('لا يمكن تضمين هذا الفيديو أو أنه غير متاح.');
                cleanup();
              },
            },
          });
        } catch {
          setDetectError('تعذّر تحميل مشغّل يوتيوب.');
          cleanup();
        }
      };

      if (w.YT?.Player) {
        attach();
      } else {
        (w as any).onYouTubeIframeAPIReady = attach;
        if (!document.querySelector('script[data-yt-iframe-api]')) {
          const tag = document.createElement('script');
          tag.src = 'https://www.youtube.com/iframe_api';
          tag.dataset.ytIframeApi = 'true';
          document.head.appendChild(tag);
        }
      }
      return;
    }

    // Direct file URL: create a hidden <video>, wait for loadedmetadata.
    if (/^https?:\/\/\S+\.(mp4|webm|ogg|m4v)(\?\S*)?$/i.test(url)) {
      setDetecting(true);
      setDetectError('');
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.src = url;
      let done = false;
      const timeout = window.setTimeout(() => {
        done = true;
        setDetecting(false);
        setDetectError('لم يستجب الملف في الوقت المحدد — حاول مرة أخرى أو أدخل المدة يدويًا.');
      }, 10_000);
      v.addEventListener('loadedmetadata', () => {
        if (done) return;
        window.clearTimeout(timeout);
        const secs = v.duration;
        if (Number.isFinite(secs) && secs > 0) {
          setVideoMinutes(String(Math.round(secs / 60)));
          setDetectError('');
        } else {
          setDetectError('تعذّرت قراءة مدة الملف.');
        }
        setDetecting(false);
      });
      v.addEventListener('error', () => {
        if (done) return;
        window.clearTimeout(timeout);
        setDetectError('تعذّر على المتصفح تحميل ملف الفيديو هذا.');
        setDetecting(false);
      });
      document.body.appendChild(v);
      return;
    }

    setDetectError('المدعوم هو روابط يوتيوب وملفات الفيديو المباشرة (mp4/webm/ogg) فقط.');
  };

  const loadUsers = (term: string, page: number) => {
    setUserLoading(true);
    setUserError('');
    api
      .listStudents({
        search: term || undefined,
        status: 'ACTIVE',
        page,
        pageSize: PICKER_PAGE_SIZE,
      })
      .then((result) => {
        setUsers((current) =>
          page === 1 ? result.students : [...current, ...result.students],
        );
        setUserTotal(result.meta.total);
        setUserPage(page);
      })
      .catch((err) => setUserError(message(err, 'تعذّر تحميل قائمة المستخدمين.')))
      .finally(() => setUserLoading(false));
  };

  const loadPaths = (term: string, page: number) => {
    setPathLoading(true);
    setPathError('');
    api
      .listLearningPaths({ search: term || undefined, page, pageSize: PICKER_PAGE_SIZE })
      .then((result) => {
        setPaths((current) =>
          page === 1 ? result.learningPaths : [...current, ...result.learningPaths],
        );
        setPathTotal(result.meta.total);
        setPathPage(page);
      })
      .catch((err) => setPathError(message(err, 'تعذّر تحميل المسارات التعليمية.')))
      .finally(() => setPathLoading(false));
  };

  useEffect(() => {
    if (activeOption !== 'assign') return;
    const timer = window.setTimeout(() => loadUsers(userTerm.trim(), 1), 300);
    return () => window.clearTimeout(timer);
  }, [activeOption, userTerm]);

  useEffect(() => {
    if (activeOption !== 'path') return;
    const timer = window.setTimeout(() => loadPaths(pathTerm.trim(), 1), 300);
    return () => window.clearTimeout(timer);
  }, [activeOption, pathTerm]);

  // Branch and job lists are reference data: one fetch per open of this window,
  // never retried in place so a failing endpoint cannot loop.
  useEffect(() => {
    if (activeOption !== 'assign' || referenceState !== 'idle') return;
    setReferenceState('loading');
    Promise.all([api.listBranches(), api.listJobs()])
      .then(([branchResult, jobResult]) => {
        setBranches(branchResult.branches);
        setJobs(jobResult.jobs);
        setReferenceState('ready');
      })
      .catch((err) => {
        setReferenceError(message(err, 'تعذّر تحميل قائمتي الفروع والمسميات الوظيفية.'));
        setReferenceState('error');
      });
  }, [activeOption, referenceState]);

  const openOption = (kind: OptionKind) => {
    if (busy) return;
    if (kind === 'assign') {
      setDraftCriteria(criteria);
      setUserTerm('');
      setUserError('');
    }
    if (kind === 'question') {
      setDraft(emptyQuestion(questionKey));
      setDraftError('');
    }
    if (kind === 'path') {
      setDraftPaths(selectedPaths);
      setPathTerm('');
    }
    setActiveOption(kind);
  };

  const handleOptionClose = () => {
    const previous = activeOption;
    setActiveOption(null);
    if (previous && dialogRef.current?.open) {
      document
        .querySelector<HTMLButtonElement>(`[data-ccm-option="${previous}"]`)
        ?.focus({ preventScroll: true });
    }
  };

  const togglePicked = (student: StudentListItem) => {
    const picked = draftCriteria.picked.some((item) => item.id === student.id);
    if (!picked && draftCriteria.picked.length >= ASSIGN_CAP) {
      setUserError(`يمكن تعيين ${ASSIGN_CAP} متدرّبًا فقط في عملية إنشاء واحدة.`);
      return;
    }
    setUserError('');
    setDraftCriteria((current) => ({
      ...current,
      picked: picked
        ? current.picked.filter((item) => item.id !== student.id)
        : [...current.picked, student],
    }));
  };

  /**
   * Group filters are ANDed by the API, so each checked group is its own
   * request and the results are unioned to keep the OR behaviour the form
   * promises.
   */
  const resolveCriteria = async (target: Criteria) => {
    const matched = new Map<string, StudentListItem>();
    for (const student of target.picked) matched.set(student.id, student);

    const queries: StudentListQuery[] = [
      ...target.branchIds.map((branchId) => ({ branchId })),
      ...target.jobIds.map((jobId) => ({ jobId })),
      ...target.genders.map((gender) => ({ gender })),
    ];
    for (const query of queries) {
      if (matched.size > ASSIGN_CAP) break;
      const result = await api.listStudents({
        ...query,
        status: 'ACTIVE',
        page: 1,
        pageSize: RESOLVE_PAGE_SIZE,
      });
      for (const student of result.students) matched.set(student.id, student);
    }
    return [...matched.values()];
  };

  const saveAssignment = async () => {
    if (resolving) return;
    setResolving(true);
    setUserError('');
    try {
      const resolved = await resolveCriteria(draftCriteria);
      if (resolved.length > ASSIGN_CAP) {
        setUserError(
          `هذا التحديد يطابق أكثر من ${ASSIGN_CAP} متدرّبًا نشطًا. قلّل المجموعات أو اختر المتدرّبين بشكل فردي.`,
        );
        return;
      }
      setCriteria(draftCriteria);
      setAssignedUsers(resolved);
      setActiveOption(null);
    } catch (err) {
      setUserError(message(err, 'تعذّر تحميل المتدرّبين المطابقين.'));
    } finally {
      setResolving(false);
    }
  };

  const saveQuestion = () => {
    const problem = questionError(draft);
    if (problem) {
      setDraftError(problem);
      return;
    }
    const saved: QuestionDraft = {
      ...draft,
      questionText: draft.questionText.trim(),
      choices: draft.choices.map((choice) => choice.trim()).filter(Boolean),
      trueAnswer: draft.trueAnswer.trim(),
    };
    const nextKey = questionKey + 1;
    setQuestions((current) => [...current, saved]);
    setQuestionKey(nextKey);
    setDraft(emptyQuestion(nextKey));
    setDraftError('');
    setActiveOption(null);
  };

  const changeDraft = (next: QuestionDraftValue) => {
    setDraftError('');
    setDraft((current) => ({ ...current, ...next }));
  };

  const validate = () => {
    const next: FieldErrors = {};
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3 || trimmedTitle.length > TITLE_MAX) {
      next.title = `يجب أن يكون العنوان بين 3 و ${TITLE_MAX} حرفًا.`;
    }
    if (!description.trim()) {
      next.description = 'الوصف حقل مطلوب.';
    } else if (description.trim().length > DESCRIPTION_MAX) {
      next.description = `يجب ألا يتجاوز الوصف ${DESCRIPTION_MAX} حرفًا.`;
    }
    const url = videoUrl.trim();
    if (!url) {
      next.videoUrl = 'الصق رابط الفيديو لهذا الكورس.';
    } else if (!/^https:\/\/\S+$/.test(url) && !/^http:\/\/\S+$/.test(url)) {
      next.videoUrl = 'يجب أن يكون رابطًا يبدأ بـ http أو https.';
    } else if (url.length > 500) {
      next.videoUrl = 'الرابط طويل جدًا (500 حرف كحد أقصى).';
    }
    if (videoMinutes !== '') {
      const minutes = Number(videoMinutes);
      if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
        next.videoMinutes = 'أدخل عددًا صحيحًا من الدقائق بين 0 و 1440.';
      }
    }
    const days = Number(defaultDuration);
    if (!Number.isInteger(days) || days < 1 || days > DEFAULT_DURATION_MAX) {
      next.defaultDuration = `أدخل عددًا صحيحًا من الأيام بين 1 و ${DEFAULT_DURATION_MAX}.`;
    }
    for (const item of questions) {
      const problem = questionError(item);
      if (problem) {
        next.questions = problem;
        break;
      }
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    if (busy) return;
    setFormError('');
    if (!validate()) return;
    if (assignedUsers.length > 0 && assignStartDate && !isFutureDateOnly(assignStartDate)) {
      setFormError('يجب اختيار تاريخ تعيين مستقبلي، أو ترك الحقل فارغًا لاستخدام تاريخ اليوم.');
      return;
    }

    const days = Number(defaultDuration);
    const minutes = videoMinutes === '' ? null : Number(videoMinutes);

    setBusy(true);
    setProgress('جارٍ إنشاء الكورس…');

    let course: CourseRecord;
    try {
      const result = await api.createCourse({
        title: title.trim(),
        description: description.trim(),
        videoUrl: videoUrl.trim(),
        videoDuration: minutes === null ? null : minutes * 60,
        defaultDurationDays: days,
        status,
      });
      course = result.course;
    } catch (err) {
      setBusy(false);
      setProgress('');
      if (err instanceof ApiError && err.code === 'DUPLICATE_RESOURCE') {
        setErrors((current) => ({ ...current, title: err.message }));
        return;
      }
      setFormError(message(err, 'تعذّر إنشاء الكورس.'));
      return;
    }

    const report: CourseCreateReport = {
      course,
      assigned: 0,
      alreadyOpen: 0,
      questions: 0,
      paths: [],
      failures: [],
    };

    const drafts = questions.filter(
      (item) => item.questionText.trim() && item.choices.some((choice) => choice.trim()),
    );
    for (const [index, item] of drafts.entries()) {
      setProgress(`جارٍ حفظ السؤال ${index + 1} من ${drafts.length}…`);
      try {
        await api.createQuestion(course.id, questionPayload(item));
        report.questions += 1;
      } catch (err) {
        report.failures.push(`السؤال ${index + 1}: ${message(err, 'لم يُحفظ')}`);
      }
    }

    for (const [index, student] of assignedUsers.entries()) {
      setProgress(`جارٍ تعيين المتدرّب ${index + 1} من ${assignedUsers.length}…`);
      try {
        await api.assignCourse(
          student.id,
          course.id,
          skippingPolicy,
          undefined,
          assignStartDate || undefined,
        );
        report.assigned += 1;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ASSIGNMENT_ALREADY_EXISTS') {
          report.alreadyOpen += 1;
        } else {
          report.failures.push(`${student.name}: ${message(err, 'لم يتم التعيين')}`);
        }
      }
    }

    for (const [index, target] of selectedPaths.entries()) {
      setProgress(`جارٍ تحديث المسار التعليمي ${index + 1} من ${selectedPaths.length}…`);
      try {
        // PUT replaces the whole listing, so the current courses are read back
        // and resent with the new one appended.
        const path = await api.getLearningPath(target.id);
        if (path.courses.length >= PATH_COURSE_CAP) {
          report.failures.push(`${target.name}: المسار ممتلئ (${PATH_COURSE_CAP} كورس)`);
          continue;
        }
        if (path.courses.some((entry) => entry.course.id === course.id)) continue;
        const entries: PathCourseEntry[] = [
          ...path.courses
            .slice()
            .sort((a, b) => a.courseOrder - b.courseOrder)
            .map((entry) => ({
              courseId: entry.course.id,
              durationDays: entry.course.durationDays,
            })),
          { courseId: course.id },
        ];
        await api.setPathCourses(target.id, entries);
        report.paths.push(target.name);
      } catch (err) {
        report.failures.push(`${target.name}: لم يتم تحديث المسار`);
      }
    }

    setBusy(false);
    setProgress('');
    onSuccess(report);
  };

  const configured: Record<OptionKind, boolean> = {
    assign: assignedUsers.length > 0,
    question: questions.length > 0,
    path: selectedPaths.length > 0,
  };

  const criteriaChips = [
    ...criteria.branchIds.map(
      (id) => `الفرع: ${branches.find((branch) => branch.id === id)?.name ?? id}`,
    ),
    ...criteria.jobIds.map((id) => `المسمى الوظيفي: ${jobs.find((job) => job.id === id)?.name ?? id}`),
    ...criteria.genders.map((gender) => `الجنس: ${gender === 'MALE' ? 'ذكر' : 'أنثى'}`),
  ];

  const saveOption = () => {
    if (activeOption === 'assign') void saveAssignment();
    if (activeOption === 'question') saveQuestion();
    if (activeOption === 'path') {
      setSelectedPaths(draftPaths);
      setActiveOption(null);
    }
  };

  const option = activeOption ? OPTIONS[activeOption] : null;

  return (
    <>
      <dialog
        className="ccm-modal"
        ref={dialogRef}
        aria-labelledby="ccmTitle"
        aria-describedby="ccmDescription"
        onClick={(event) => {
          if (event.target === dialogRef.current && !busy) dialogRef.current?.close();
        }}
        onCancel={(event) => {
          // Esc mid-submit would abandon a half-finished sequence of requests.
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          if (optionRef.current?.open) optionRef.current.close();
          resetForm();
          onClose();
        }}
      >
        <form
          className="ccm-shell"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <header className="ccm-header">
            <span className="ccm-mark">
              <Icon name="book" />
            </span>
            <div className="ccm-heading-copy">
              <div className="ccm-eyebrow">
                <span className="ccm-eyebrow-dot" /> إعداد الكورس
              </div>
              <h2 id="ccmTitle">إنشاء كورس جديد</h2>
              <p id="ccmDescription">أضف كورسًا تدريبيًا لفريق الصيدلية.</p>
            </div>
            <button
              className="ccm-close"
              type="button"
              aria-label="إغلاق نافذة إنشاء الكورس"
              disabled={busy}
              onClick={() => dialogRef.current?.close()}
            >
              ×
            </button>
          </header>

          <div className="ccm-scroll">
            <div className="ccm-form-grid">
              <div className="ccm-field ccm-full">
                <label htmlFor="ccmTitleInput">
                  عنوان الكورس <span className="ccm-required">*</span>
                </label>
                <input
                  id="ccmTitleInput"
                  className={`ccm-input${errors.title ? ' ccm-input-invalid' : ''}`}
                  dir="auto"
                  placeholder="مثال: أساسيات تقديم المشورة للمرضى"
                  autoComplete="off"
                  maxLength={TITLE_MAX}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
                {errors.title && <small className="ccm-invalid">{errors.title}</small>}
              </div>

              <div className="ccm-field ccm-full">
                <div className="ccm-label-row">
                  <label htmlFor="ccmDescription">
                    الوصف <span className="ccm-required">*</span>
                  </label>
                  <span className="ccm-counter">
                    {description.length} / {DESCRIPTION_MAX}
                  </span>
                </div>
                <textarea
                  id="ccmDescription"
                  className={`ccm-textarea${errors.description ? ' ccm-input-invalid' : ''}`}
                  dir="auto"
                  placeholder="اشرح بإيجاز ما سيكسبه المتدرّبون من هذا الكورس…"
                  maxLength={DESCRIPTION_MAX}
                  rows={3}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
                {errors.description && (
                  <small className="ccm-invalid">{errors.description}</small>
                )}
              </div>

              <div className="ccm-field ccm-full">
                <label htmlFor="ccmVideoUrl">
                  رابط الفيديو <span className="ccm-unit">(يوتيوب أو رابط فيديو مباشر)</span>
                </label>
                <div
                  className={`ccm-url-control${errors.videoUrl ? ' ccm-control-invalid' : ''}`}
                >
                  <Icon name="link" />
                  <input
                    id="ccmVideoUrl"
                    className="ccm-url-input"
                    dir="auto"
                    placeholder="https://youtube.com/watch?v=…"
                    autoComplete="off"
                    maxLength={500}
                    value={videoUrl}
                    onChange={(event) => setVideoUrl(event.target.value)}
                  />
                </div>
                <small className="ccm-help">
                  الصق رابط فيديو الكورس. يفتحه المتدرّبون من شاشة الدرس.
                </small>
                {errors.videoUrl && <small className="ccm-invalid">{errors.videoUrl}</small>}
              </div>

              <div className="ccm-field ccm-field-duration">
                <label htmlFor="ccmVideoMinutes">
                  مدة الفيديو <span className="ccm-unit">(دقيقة)</span>
                </label>
                <div className="ccm-compact-control">
                  <Icon name="clock" />
                  <input
                    id="ccmVideoMinutes"
                    className="ccm-inline-number"
                    type="number"
                    min={0}
                    max={1440}
                    step={1}
                    placeholder="0"
                    value={videoMinutes}
                    onChange={(event) => setVideoMinutes(event.target.value)}
                  />
                  <span>دقيقة</span>
                </div>
                <button
                  className="ccm-detect-btn"
                  type="button"
                  disabled={detecting || !videoUrl.trim()}
                  title="اقرأ المدة الفعلية من رابط الفيديو أعلاه"
                  onClick={() => detectDuration()}
                >
                  <Icon name={detecting ? 'clock' : 'search'} />
                  {detecting ? 'جارٍ القراءة…' : 'اكتشاف المدة'}
                </button>
                {detectError && (
                  <small className="ccm-invalid">{detectError}</small>
                )}
                {errors.videoMinutes && (
                  <small className="ccm-invalid">{errors.videoMinutes}</small>
                )}
              </div>

              <div className="ccm-field">
                <label htmlFor="ccmDefaultDuration">
                  المدة الافتراضية <span className="ccm-unit">(أيام)</span>{' '}
                  <span className="ccm-required">*</span>
                </label>
                <div className="ccm-suffix-control">
                  <Icon name="calendar" />
                  <input
                    id="ccmDefaultDuration"
                    className="ccm-inline-number"
                    type="number"
                    min={1}
                    max={DEFAULT_DURATION_MAX}
                    step={1}
                    value={defaultDuration}
                    onChange={(event) => setDefaultDuration(event.target.value)}
                  />
                  <span>أيام</span>
                </div>
                {errors.defaultDuration && (
                  <small className="ccm-invalid">{errors.defaultDuration}</small>
                )}
              </div>

              <div className="ccm-field ccm-field-status">
                <label htmlFor="ccmStatus">
                  حالة الكورس <span className="ccm-required">*</span>
                </label>
                <div className="ccm-select-control">
                  <span className={`ccm-status-dot is-${status.toLowerCase()}`} />
                  <select
                    id="ccmStatus"
                    className="ccm-status-select"
                    value={status}
                    onChange={(event) => setStatus(event.target.value as CourseStatus)}
                  >
                    {STATUSES.map((value) => (
                      <option key={value} value={value}>
                        {value === 'PUBLISHED' ? 'منشور' : value === 'DRAFT' ? 'مسودة' : 'مؤرشف'}
                      </option>
                    ))}
                  </select>
                  <span className="ccm-select-chevron">⌄</span>
                </div>
                <small className="ccm-help">الكورسات الجديدة تُنشر بشكل افتراضي.</small>
              </div>
            </div>

            <section className="ccm-options-section">
              <div className="ccm-options-heading">
                <div>
                  <h3>إعداد اختياري</h3>
                  <p>أبقِ الأمر بسيطًا الآن. أضف الاستهداف أو الأسئلة أو مسارًا عند الحاجة فقط.</p>
                </div>
                <span className="ccm-optional-tag">اختياري</span>
              </div>

              <div className="ccm-option-toolbar" role="group" aria-label="خيارات إضافية للكورس">
                {OPTION_ORDER.map((kind) => (
                  <button
                    key={kind}
                    className={`ccm-option-button ccm-option-${kind}${
                      configured[kind] ? ' has-selection' : ''
                    }`}
                    type="button"
                    data-ccm-option={kind}
                    aria-haspopup="dialog"
                    aria-pressed={configured[kind]}
                    aria-label={OPTIONS[kind].label}
                    title={`${OPTIONS[kind].hint}${
                      configured[kind] ? ' — تم الإعداد، اضغط للتعديل' : ' — اضغط للإعداد'
                    }`}
                    disabled={busy}
                    onClick={() => openOption(kind)}
                  >
                    <Icon name={OPTIONS[kind].icon} />
                    <span className="ccm-option-end" aria-hidden="true">
                      {configured[kind] ? '' : '+'}
                    </span>
                  </button>
                ))}
              </div>
              <p className="ccm-option-hint">
                اختر أيقونة لإعداد هذا الخيار في نافذة خاصة به. التفاصيل المحفوظة معروضة أدناه.
              </p>

              <div className="ccs-options" aria-live="polite">
                {assignedUsers.length > 0 && (
                  <section className="ccs-section ccs-users">
                    <header className="ccs-header">
                      <div>
                        <span className="ccs-icon ccs-icon-users">
                          <Icon name="users" />
                        </span>
                        <div>
                          <h4>المستخدمون المعيَّنون</h4>
                          <p>
                            {assignedUsers.length} {assignedUsers.length === 1 ? 'مستخدم مطابق' : 'مستخدمين مطابقين'}
                          </p>
                        </div>
                      </div>
                      <span className="ccs-count">{assignedUsers.length}</span>
                    </header>
                    <div className="ccs-skipping-row">
                      <label className="ccs-skipping-label">تخطي الفيديو للمتدرّبين:</label>
                      <button
                        type="button"
                        className={`ccs-switch ${skippingPolicy === 'ALLOWED' ? 'is-on' : 'is-off'}`}
                        onClick={() => setSkippingPolicy(skippingPolicy === 'ALLOWED' ? 'NOT_ALLOWED' : 'ALLOWED')}
                        disabled={busy}
                        title={skippingPolicy === 'ALLOWED' ? 'يمكن للمتدرّبين التخطي للأمام أو للخلف في الفيديو' : 'لا يمكن للمتدرّبين تخطي الفيديو'}
                        aria-label="تبديل سياسة تخطي الفيديو"
                      >
                        <span className="ccs-switch-handle" />
                      </button>
                      <span className={`ccs-switch-status ${skippingPolicy === 'ALLOWED' ? 'status-allowed' : 'status-blocked'}`}>
                        {skippingPolicy === 'ALLOWED' ? 'مسموح' : 'غير مسموح'}
                      </span>
                    </div>
                    <div className="ccs-date-row">
                      <label htmlFor="ccs-start-date">تاريخ التعيين (اختياري):</label>
                      <input
                        id="ccs-start-date"
                        type="date"
                        dir="ltr"
                        min={tomorrowLocalDate()}
                        value={assignStartDate}
                        disabled={busy}
                        onChange={(event) => {
                          setAssignStartDate(event.target.value);
                          setFormError('');
                        }}
                      />
                      {assignStartDate ? (
                        <button
                          type="button"
                          className="cas-date-clear"
                          disabled={busy}
                          onClick={() => {
                            setAssignStartDate('');
                            setFormError('');
                          }}
                        >
                          اليوم
                        </button>
                      ) : (
                        <span className="ccs-date-hint">اتركه فارغًا لتاريخ اليوم</span>
                      )}
                    </div>
                    {criteriaChips.length > 0 && (
                      <div className="ccs-chips">
                        {criteriaChips.map((chip) => (
                          <span key={chip}>{chip}</span>
                        ))}
                      </div>
                    )}
                    <div className="ccs-table ccs-users-table">
                      <div className="ccs-row ccs-row-head">
                        <span>الاسم</span>
                        <span>المسمى الوظيفي</span>
                        <span>الفرع</span>
                      </div>
                      {assignedUsers.map((student) => (
                        <div className="ccs-row" key={student.id}>
                          <span className="ccs-primary">
                            <span className="ccs-avatar">{initials(student.name)}</span>
                            <strong dir="auto">{student.name}</strong>
                          </span>
                          <span dir="auto">{student.job?.name ?? '—'}</span>
                          <span dir="auto">{student.branch?.name ?? '—'}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {questions.length > 0 && (
                  <section className="ccs-section ccs-questions">
                    <header className="ccs-header">
                      <div>
                        <span className="ccs-icon ccs-icon-questions">
                          <Icon name="review" />
                        </span>
                        <div>
                          <h4>الأسئلة المضافة</h4>
                          <p>نص السؤال والإجابة الصحيحة</p>
                        </div>
                      </div>
                      <span className="ccs-count">{questions.length}</span>
                    </header>
                    <div className="ccs-table ccs-questions-table">
                      <div className="ccs-row ccs-row-head">
                        <span />
                        <span>السؤال</span>
                        <span>الإجابة الصحيحة</span>
                      </div>
                      {questions.map((item, index) => (
                        <div className="ccs-row" key={item.key}>
                          <span className="ccs-index">{index + 1}</span>
                          <span className="ccs-question-text" dir="auto">
                            {item.questionText}
                          </span>
                          <span className="ccs-answer" dir="auto">
                            {item.trueAnswer}
                          </span>
                        </div>
                      ))}
                    </div>
                    {errors.questions && (
                      <small className="ccm-invalid ccs-error">{errors.questions}</small>
                    )}
                  </section>
                )}

                {selectedPaths.length > 0 && (
                  <section className="ccs-section ccs-paths">
                    <header className="ccs-header">
                      <div>
                        <span className="ccs-icon ccs-icon-paths">
                          <Icon name="path" />
                        </span>
                        <div>
                          <h4>مضاف إلى مسارات تعليمية</h4>
                          <p>المسارات الموجودة التي تتضمن هذا الكورس</p>
                        </div>
                      </div>
                      <span className="ccs-count">{selectedPaths.length}</span>
                    </header>
                    <div className="ccs-table ccs-paths-table">
                      <div className="ccs-row ccs-row-head">
                        <span>اسم المسار</span>
                        <span>عدد الكورسات</span>
                      </div>
                      {selectedPaths.map((path) => (
                        <div className="ccs-row" key={path.id}>
                          <span className="ccs-path-name">
                            <span className="ccs-path-icon">
                              <Icon name="path" />
                            </span>
                            <strong dir="auto">{path.name}</strong>
                          </span>
                          <span className="ccs-path-count">
                            {path.courseCount} <small>كورس</small>
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>

              {formError && (
                <div className="ccm-form-error" role="alert">
                  <Icon name="close" />
                  <span>{formError}</span>
                </div>
              )}
            </section>
          </div>

          <footer className="ccm-footer">
            <span className="ccm-required-note">
              <span className="ccm-required">*</span> حقول مطلوبة
              {progress ? ` · ${progress}` : ''}
            </span>
            <div className="ccm-footer-actions">
              <button
                className="ccm-secondary"
                type="button"
                disabled={busy}
                onClick={() => dialogRef.current?.close()}
              >
                إلغاء
              </button>
              <button className="ccm-primary" type="submit" disabled={busy}>
                <Icon name="check" />
                <span>{busy ? 'جارٍ الإنشاء…' : 'إنشاء الكورس'}</span>
              </button>
            </div>
          </footer>
        </form>
      </dialog>

      <dialog
        className="cco-dialog"
        ref={optionRef}
        aria-labelledby="ccoTitle"
        aria-describedby="ccoDescription"
        onClick={(event) => {
          if (event.target === optionRef.current && !resolving) optionRef.current?.close();
        }}
        onCancel={(event) => {
          if (resolving) event.preventDefault();
        }}
        onClose={handleOptionClose}
      >
        {option && activeOption && (
          <div className="cco-shell">
            <header className="cco-header">
              <span className={`cco-mark cco-mark-${activeOption}`}>
                <Icon name={option.icon} />
              </span>
              <div>
                <h2 id="ccoTitle">{option.title}</h2>
                <p id="ccoDescription">{option.description}</p>
              </div>
              <button
                className="ccm-close cco-close"
                type="button"
                aria-label="إغلاق هذه النافذة"
                disabled={resolving}
                onClick={() => optionRef.current?.close()}
              >
                ×
              </button>
            </header>

            <div className="cco-content">
              {activeOption === 'assign' && (
                <>
                  <section className="cco-group">
                    <h3>
                      مستخدمون محدّدون
                      <span>
                        {draftCriteria.picked.length} محدّد · {ASSIGN_CAP} كحد أقصى
                      </span>
                    </h3>
                    <label className="ccm-picker-search">
                      <Icon name="search" />
                      <input
                        name="createCourseUserSearch"
                        type="search"
                        dir="auto"
                        placeholder="ابحث بالاسم…"
                        autoComplete="off"
                        maxLength={120}
                        // readOnly stops Chrome from offering its saved-email autofill here.
                        readOnly
                        onFocus={(event) => event.target.removeAttribute('readonly')}
                        value={userTerm}
                        onChange={(event) => setUserTerm(event.target.value)}
                      />
                    </label>
                    <div className="cco-user-list">
                      <div className="ccm-data-table">
                        <div className="ccm-data-head">
                          <span />
                          <span>الاسم</span>
                          <span>المسمى الوظيفي</span>
                          <span>الفرع</span>
                        </div>
                        {users.map((student) => {
                          const checked = draftCriteria.picked.some(
                            (item) => item.id === student.id,
                          );
                          return (
                            <button
                              key={student.id}
                              className="ccm-data-row"
                              type="button"
                              aria-pressed={checked}
                              disabled={resolving}
                              onClick={() => togglePicked(student)}
                            >
                              <span className={`ccm-check${checked ? ' is-checked' : ''}`}>
                                {checked && <Icon name="check" />}
                              </span>
                              <span className="ccm-cell-name">
                                <b dir="auto">{student.name}</b>
                                <small dir="ltr">{student.phone}</small>
                              </span>
                              <span dir="auto">{student.job?.name ?? '—'}</span>
                              <span dir="auto">{student.branch?.name ?? '—'}</span>
                            </button>
                          );
                        })}
                        {!userLoading && users.length === 0 && (
                          <p className="ccm-panel-empty">لا يوجد متدرّبون نشطون بهذا الاسم.</p>
                        )}
                      </div>
                    </div>
                    <div className="ccm-panel-footer">
                      <span>
                        {userLoading
                          ? 'جارٍ تحميل المتدرّبين…'
                          : `عرض ${users.length} من ${userTotal}`}
                      </span>
                      {!userLoading && users.length < userTotal && (
                        <button
                          className="ccm-text-action"
                          type="button"
                          disabled={resolving}
                          onClick={() => loadUsers(userTerm.trim(), userPage + 1)}
                        >
                          تحميل المزيد من المستخدمين
                        </button>
                      )}
                    </div>
                  </section>

                  <div className="cco-groups">
                    <section className="cco-group">
                      <h3>
                        الفروع <span>{branches.length} خيار</span>
                      </h3>
                      <div className="cco-list">
                        {branches.map((branch) => (
                          <label className="cco-check" key={branch.id}>
                            <input
                              type="checkbox"
                              checked={draftCriteria.branchIds.includes(branch.id)}
                              disabled={resolving}
                              onChange={() =>
                                setDraftCriteria((current) => ({
                                  ...current,
                                  branchIds: toggled(current.branchIds, branch.id),
                                }))
                              }
                            />
                            <span dir="auto">{branch.name}</span>
                          </label>
                        ))}
                        {referenceState === 'loading' && (
                          <p className="ccm-panel-empty">جارٍ تحميل الفروع…</p>
                        )}
                      </div>
                    </section>

                    <section className="cco-group">
                      <h3>
                        المسميات الوظيفية <span>{jobs.length} خيار</span>
                      </h3>
                      <div className="cco-list">
                        {jobs.map((job) => (
                          <label className="cco-check" key={job.id}>
                            <input
                              type="checkbox"
                              checked={draftCriteria.jobIds.includes(job.id)}
                              disabled={resolving}
                              onChange={() =>
                                setDraftCriteria((current) => ({
                                  ...current,
                                  jobIds: toggled(current.jobIds, job.id),
                                }))
                              }
                            />
                            <span dir="auto">{job.name}</span>
                          </label>
                        ))}
                        {referenceState === 'loading' && (
                          <p className="ccm-panel-empty">جارٍ تحميل المسميات الوظيفية…</p>
                        )}
                      </div>
                    </section>

                    <section className="cco-group">
                      <h3>
                        الجنس <span>{GENDERS.length} خيار</span>
                      </h3>
                      <div className="cco-list">
                        {GENDERS.map((gender) => (
                          <label className="cco-check" key={gender}>
                            <input
                              type="checkbox"
                              checked={draftCriteria.genders.includes(gender)}
                              disabled={resolving}
                              onChange={() =>
                                setDraftCriteria((current) => ({
                                  ...current,
                                  genders: toggled(current.genders, gender),
                                }))
                              }
                            />
                            <span className="cco-gender">{gender === 'MALE' ? 'ذكر' : 'أنثى'}</span>
                          </label>
                        ))}
                      </div>
                    </section>
                  </div>

                  <p className="cco-note">
                    يتم تحويل المجموعات إلى المتدرّبين النشطين المطابقين لها عند الحفظ. يمكن تعيين
                    ما يصل إلى {ASSIGN_CAP} متدرّبًا في عملية إنشاء واحدة.
                  </p>
                  {(userError || referenceError) && (
                    <p className="cco-validation" role="alert">
                      {userError || referenceError}
                    </p>
                  )}
                </>
              )}

              {activeOption === 'question' && (
                <>
                  {questions.length > 0 && (
                    <section className="cco-added">
                      <h3>
                        المضافة إلى هذا الكورس <span>{questions.length}</span>
                      </h3>
                      <div className="cco-added-list">
                        {questions.map((item, index) => (
                          <div className="cco-added-row" key={item.key}>
                            <span className="cco-added-number">{index + 1}</span>
                            <span className="cco-added-copy">
                              <strong dir="auto">{item.questionText}</strong>
                              <small>
                                الإجابة الصحيحة: {item.trueAnswer} · نقطة التحقّق عند الدقيقة {item.checkpoint}
                              </small>
                            </span>
                            <button
                              className="cco-added-remove"
                              type="button"
                              onClick={() =>
                                setQuestions((current) =>
                                  current.filter((entry) => entry.key !== item.key),
                                )
                              }
                            >
                              إزالة
                            </button>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  <QuestionEditorFields
                    idPrefix="cco"
                    draft={draft}
                    error={draftError}
                    onChange={changeDraft}
                  />
                </>
              )}

              {activeOption === 'path' && (
                <>
                  <label className="ccm-picker-search">
                    <Icon name="search" />
                    <input
                      name="createCoursePathSearch"
                      type="search"
                      dir="auto"
                      placeholder="ابحث عن المسارات التعليمية…"
                      autoComplete="off"
                      maxLength={120}
                      // readOnly stops Chrome from offering its saved-email autofill here.
                      readOnly
                      onFocus={(event) => event.target.removeAttribute('readonly')}
                      value={pathTerm}
                      onChange={(event) => setPathTerm(event.target.value)}
                    />
                  </label>
                  <div className="cco-path-list">
                    {paths.map((path) => {
                      const checked = draftPaths.some((item) => item.id === path.id);
                      return (
                        <label className="cco-path-option" key={path.id}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setDraftPaths((current) =>
                                current.some((item) => item.id === path.id)
                                  ? current.filter((item) => item.id !== path.id)
                                  : [...current, path],
                              )
                            }
                          />
                          <span className="cco-path-copy">
                            <strong dir="auto">{path.name}</strong>
                            <small>
                              {path.courseCount} كورس · {path.assignedStudentCount} متدرّب
                            </small>
                          </span>
                          <Icon name="path" />
                        </label>
                      );
                    })}
                    {!pathLoading && paths.length === 0 && (
                      <p className="ccm-panel-empty">لا توجد مسارات تعليمية بهذا الاسم.</p>
                    )}
                  </div>
                  <div className="ccm-panel-footer">
                    <span>
                      {pathLoading
                        ? 'جارٍ تحميل المسارات…'
                        : `عرض ${paths.length} من ${pathTotal} · ${draftPaths.length} محدّد`}
                    </span>
                    {!pathLoading && paths.length < pathTotal && (
                      <button
                        className="ccm-text-action"
                        type="button"
                        onClick={() => loadPaths(pathTerm.trim(), pathPage + 1)}
                      >
                        تحميل المزيد من المسارات
                      </button>
                    )}
                  </div>
                  <p className="cco-note">
                    يمكن أن ينتمي الكورس إلى أكثر من مسار. يتم تحديث المسارات عند إنشاء الكورس.
                  </p>
                  {pathError && (
                    <p className="cco-validation" role="alert">
                      {pathError}
                    </p>
                  )}
                </>
              )}
            </div>

            <footer className="cco-footer">
              <button
                className="ccm-secondary"
                type="button"
                disabled={resolving}
                onClick={() => optionRef.current?.close()}
              >
                إلغاء
              </button>
              <button className="ccm-primary" type="button" disabled={resolving} onClick={saveOption}>
                <Icon name="check" />
                <span>{resolving ? 'جارٍ التحديد…' : option.save}</span>
              </button>
            </footer>
          </div>
        )}
      </dialog>
    </>
  );
}
