import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ApiError, api } from '../../services/api/client';
import type { StudentListQuery } from '../../services/api/client';
import { Icon } from '../../components/ui/Icons';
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
const QUESTION_MAX = 8;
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
    label: 'Assign this course to users or groups',
    hint: 'Assign to users or groups',
    title: 'Assign this course',
    description:
      'Choose one or more users or groups. Leave everything unchecked to keep it unassigned for now.',
    save: 'Save assignment',
  },
  question: {
    icon: 'review',
    label: 'Add a question to this course',
    hint: 'Add question',
    title: 'Add a course question',
    description: 'Create a multiple-choice question to include with the course.',
    save: 'Add question',
  },
  path: {
    icon: 'path',
    label: 'Add this course to a learning path',
    hint: 'Add to path',
    title: 'Add course to a path',
    description: 'Choose one or more existing learning paths for this course.',
    save: 'Save paths',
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

interface QuestionDraft {
  key: number;
  questionText: string;
  choices: string[];
  trueAnswer: string;
  checkpoint: string;
}

const emptyQuestion = (key: number): QuestionDraft => ({
  key,
  questionText: '',
  choices: ['', ''],
  trueAnswer: '',
  checkpoint: '1',
});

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

/** Mirrors the checks the create request would fail on, before it is sent. */
function questionError(item: QuestionDraft) {
  const named = item.choices.map((choice) => choice.trim()).filter(Boolean);
  if (item.questionText.trim().length < 3) {
    return 'Each question needs at least 3 characters.';
  }
  if (named.length < 2) return 'Each question needs at least two answer choices.';
  if (new Set(named).size !== named.length) {
    return 'Answer choices within a question must differ.';
  }
  if (!item.trueAnswer.trim() || !named.includes(item.trueAnswer.trim())) {
    return 'Mark the correct answer for each question.';
  }
  const checkpoint = Number(item.checkpoint);
  if (!Number.isInteger(checkpoint) || checkpoint < 1 || checkpoint > 50) {
    return 'Checkpoint must be a whole number of minutes between 1 and 50.';
  }
  return '';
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
      .catch((err) => setUserError(message(err, 'The user list could not be loaded.')))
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
      .catch((err) => setPathError(message(err, 'The learning paths could not be loaded.')))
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
        setReferenceError(message(err, 'The branch and job lists could not be loaded.'));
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
      setUserError(`Only ${ASSIGN_CAP} students can be assigned in one creation.`);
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
          `That selection matches more than ${ASSIGN_CAP} active students. Narrow the groups or pick individual users.`,
        );
        return;
      }
      setCriteria(draftCriteria);
      setAssignedUsers(resolved);
      setActiveOption(null);
    } catch (err) {
      setUserError(message(err, 'The matching students could not be loaded.'));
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

  const patchDraft = (patch: Partial<QuestionDraft>) => {
    setDraftError('');
    setDraft((current) => ({ ...current, ...patch }));
  };

  const patchDraftChoice = (index: number, value: string) => {
    setDraftError('');
    setDraft((current) => {
      const choices = current.choices.map((choice, position) =>
        position === index ? value : choice,
      );
      // The marked answer follows the text it points at, or it stops
      // matching any choice once that choice is edited.
      const trueAnswer =
        current.trueAnswer === current.choices[index] ? value : current.trueAnswer;
      return { ...current, choices, trueAnswer };
    });
  };

  const addDraftChoice = () => {
    setDraft((current) =>
      current.choices.length < QUESTION_MAX
        ? { ...current, choices: [...current.choices, ''] }
        : current,
    );
  };

  const removeDraftChoice = (index: number) => {
    setDraft((current) => {
      if (current.choices.length <= 2) return current;
      const removed = current.choices[index];
      return {
        ...current,
        choices: current.choices.filter((_, position) => position !== index),
        trueAnswer: current.trueAnswer === removed ? '' : current.trueAnswer,
      };
    });
  };

  const validate = () => {
    const next: FieldErrors = {};
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 3 || trimmedTitle.length > TITLE_MAX) {
      next.title = `Use between 3 and ${TITLE_MAX} characters.`;
    }
    if (!description.trim()) {
      next.description = 'A description is required.';
    } else if (description.trim().length > DESCRIPTION_MAX) {
      next.description = `Keep the description under ${DESCRIPTION_MAX} characters.`;
    }
    const url = videoUrl.trim();
    if (!url) {
      next.videoUrl = 'Paste the video URL for this course.';
    } else if (!/^https:\/\/\S+$/.test(url) && !/^http:\/\/\S+$/.test(url)) {
      next.videoUrl = 'The link must start with http:// or https://.';
    } else if (url.length > 500) {
      next.videoUrl = 'The link is too long (500 characters max).';
    }
    if (videoMinutes !== '') {
      const minutes = Number(videoMinutes);
      if (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
        next.videoMinutes = 'Enter whole minutes between 0 and 1440.';
      }
    }
    const days = Number(defaultDuration);
    if (!Number.isInteger(days) || days < 1 || days > DEFAULT_DURATION_MAX) {
      next.defaultDuration = `Enter whole days between 1 and ${DEFAULT_DURATION_MAX}.`;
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

    const days = Number(defaultDuration);
    const minutes = videoMinutes === '' ? null : Number(videoMinutes);

    setBusy(true);
    setProgress('Creating the course…');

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
      setFormError(message(err, 'The course could not be created.'));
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
      setProgress(`Saving question ${index + 1} of ${drafts.length}…`);
      try {
        await api.createQuestion(course.id, {
          questionText: item.questionText.trim(),
          choices: item.choices,
          trueAnswer: item.trueAnswer,
          checkpoint: Number(item.checkpoint),
          isActive: true,
        });
        report.questions += 1;
      } catch (err) {
        report.failures.push(`question ${index + 1}: ${message(err, 'not saved')}`);
      }
    }

    for (const [index, student] of assignedUsers.entries()) {
      setProgress(`Assigning to students ${index + 1} of ${assignedUsers.length}…`);
      try {
        await api.assignCourse(student.id, course.id);
        report.assigned += 1;
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ASSIGNMENT_ALREADY_OPEN') {
          report.alreadyOpen += 1;
        } else {
          report.failures.push(`${student.name}: ${message(err, 'not assigned')}`);
        }
      }
    }

    for (const [index, target] of selectedPaths.entries()) {
      setProgress(`Updating learning path ${index + 1} of ${selectedPaths.length}…`);
      try {
        // PUT replaces the whole listing, so the current courses are read back
        // and resent with the new one appended.
        const path = await api.getLearningPath(target.id);
        if (path.courses.length >= PATH_COURSE_CAP) {
          report.failures.push(`${target.name}: path is full (${PATH_COURSE_CAP} courses)`);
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
        report.failures.push(`${target.name}: path not updated`);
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
      (id) => `Branch: ${branches.find((branch) => branch.id === id)?.name ?? id}`,
    ),
    ...criteria.jobIds.map((id) => `Job: ${jobs.find((job) => job.id === id)?.name ?? id}`),
    ...criteria.genders.map((gender) => `Gender: ${gender.toLowerCase()}`),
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
                <span className="ccm-eyebrow-dot" /> COURSE SETUP
              </div>
              <h2 id="ccmTitle">Create New Course</h2>
              <p id="ccmDescription">Add a training course for your pharmacy team.</p>
            </div>
            <button
              className="ccm-close"
              type="button"
              aria-label="Close course creation"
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
                  Course title <span className="ccm-required">*</span>
                </label>
                <input
                  id="ccmTitleInput"
                  className={`ccm-input${errors.title ? ' ccm-input-invalid' : ''}`}
                  placeholder="e.g. Patient Counseling Essentials"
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
                    Description <span className="ccm-required">*</span>
                  </label>
                  <span className="ccm-counter">
                    {description.length} / {DESCRIPTION_MAX}
                  </span>
                </div>
                <textarea
                  id="ccmDescription"
                  className={`ccm-textarea${errors.description ? ' ccm-input-invalid' : ''}`}
                  placeholder="Briefly explain what learners will gain from this course…"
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
                  Video URL <span className="ccm-unit">(YouTube or direct video link)</span>
                </label>
                <div
                  className={`ccm-url-control${errors.videoUrl ? ' ccm-control-invalid' : ''}`}
                >
                  <Icon name="link" />
                  <input
                    id="ccmVideoUrl"
                    className="ccm-url-input"
                    placeholder="https://youtube.com/watch?v=…"
                    autoComplete="off"
                    maxLength={500}
                    value={videoUrl}
                    onChange={(event) => setVideoUrl(event.target.value)}
                  />
                </div>
                <small className="ccm-help">
                  Paste the course video link. Learners open it from their lesson view.
                </small>
                {errors.videoUrl && <small className="ccm-invalid">{errors.videoUrl}</small>}
              </div>

              <div className="ccm-field ccm-field-duration">
                <label htmlFor="ccmVideoMinutes">
                  Video duration <span className="ccm-unit">(min)</span>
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
                  <span>min</span>
                </div>
                {errors.videoMinutes && (
                  <small className="ccm-invalid">{errors.videoMinutes}</small>
                )}
              </div>

              <div className="ccm-field">
                <label htmlFor="ccmDefaultDuration">
                  Default duration <span className="ccm-unit">(days)</span>{' '}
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
                  <span>days</span>
                </div>
                {errors.defaultDuration && (
                  <small className="ccm-invalid">{errors.defaultDuration}</small>
                )}
              </div>

              <div className="ccm-field ccm-field-status">
                <label htmlFor="ccmStatus">
                  Course status <span className="ccm-required">*</span>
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
                        {value}
                      </option>
                    ))}
                  </select>
                  <span className="ccm-select-chevron">⌄</span>
                </div>
                <small className="ccm-help">New courses are published by default.</small>
              </div>
            </div>

            <section className="ccm-options-section">
              <div className="ccm-options-heading">
                <div>
                  <h3>Optional setup</h3>
                  <p>Keep it simple now. Add targeting, questions, or a path only when needed.</p>
                </div>
                <span className="ccm-optional-tag">OPTIONAL</span>
              </div>

              <div className="ccm-option-toolbar" role="group" aria-label="Additional course options">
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
                      configured[kind] ? ' — configured, click to edit' : ' — click to configure'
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
                Select an icon to configure that option in its own window. Saved details are
                listed below.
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
                          <h4>Assigned users</h4>
                          <p>
                            {assignedUsers.length} matching user
                            {assignedUsers.length === 1 ? '' : 's'}
                          </p>
                        </div>
                      </div>
                      <span className="ccs-count">{assignedUsers.length}</span>
                    </header>
                    {criteriaChips.length > 0 && (
                      <div className="ccs-chips">
                        {criteriaChips.map((chip) => (
                          <span key={chip}>{chip}</span>
                        ))}
                      </div>
                    )}
                    <div className="ccs-table ccs-users-table">
                      <div className="ccs-row ccs-row-head">
                        <span>Name</span>
                        <span>Job</span>
                        <span>Branch</span>
                      </div>
                      {assignedUsers.map((student) => (
                        <div className="ccs-row" key={student.id}>
                          <span className="ccs-primary">
                            <span className="ccs-avatar">{initials(student.name)}</span>
                            <strong>{student.name}</strong>
                          </span>
                          <span>{student.job?.name ?? '—'}</span>
                          <span>{student.branch?.name ?? '—'}</span>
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
                          <h4>Questions added</h4>
                          <p>Question text and correct answer</p>
                        </div>
                      </div>
                      <span className="ccs-count">{questions.length}</span>
                    </header>
                    <div className="ccs-table ccs-questions-table">
                      <div className="ccs-row ccs-row-head">
                        <span />
                        <span>Question</span>
                        <span>True answer</span>
                      </div>
                      {questions.map((item, index) => (
                        <div className="ccs-row" key={item.key}>
                          <span className="ccs-index">{index + 1}</span>
                          <span className="ccs-question-text">
                            {item.questionText}
                          </span>
                          <span className="ccs-answer">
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
                          <h4>Added to learning paths</h4>
                          <p>Existing paths that include this course</p>
                        </div>
                      </div>
                      <span className="ccs-count">{selectedPaths.length}</span>
                    </header>
                    <div className="ccs-table ccs-paths-table">
                      <div className="ccs-row ccs-row-head">
                        <span>Path name</span>
                        <span>Number of courses</span>
                      </div>
                      {selectedPaths.map((path) => (
                        <div className="ccs-row" key={path.id}>
                          <span className="ccs-path-name">
                            <span className="ccs-path-icon">
                              <Icon name="path" />
                            </span>
                            <strong>{path.name}</strong>
                          </span>
                          <span className="ccs-path-count">
                            {path.courseCount} <small>courses</small>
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
              <span className="ccm-required">*</span> Required fields
              {progress ? ` · ${progress}` : ''}
            </span>
            <div className="ccm-footer-actions">
              <button
                className="ccm-secondary"
                type="button"
                disabled={busy}
                onClick={() => dialogRef.current?.close()}
              >
                Cancel
              </button>
              <button className="ccm-primary" type="submit" disabled={busy}>
                <Icon name="check" />
                <span>{busy ? 'Creating…' : 'Create Course'}</span>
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
                aria-label="Close this window"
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
                      Specific users
                      <span>
                        {draftCriteria.picked.length} picked · {ASSIGN_CAP} max
                      </span>
                    </h3>
                    <label className="ccm-picker-search">
                      <Icon name="search" />
                      <input
                        type="search"
                        placeholder="Search users by name…"
                        autoComplete="off"
                        maxLength={120}
                        value={userTerm}
                        onChange={(event) => setUserTerm(event.target.value)}
                      />
                    </label>
                    <div className="cco-user-list">
                      <div className="ccm-data-table">
                        <div className="ccm-data-head">
                          <span />
                          <span>Name</span>
                          <span>Job</span>
                          <span>Branch</span>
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
                                <b>{student.name}</b>
                                <small>{student.phone}</small>
                              </span>
                              <span>{student.job?.name ?? '—'}</span>
                              <span>{student.branch?.name ?? '—'}</span>
                            </button>
                          );
                        })}
                        {!userLoading && users.length === 0 && (
                          <p className="ccm-panel-empty">No active students match that name.</p>
                        )}
                      </div>
                    </div>
                    <div className="ccm-panel-footer">
                      <span>
                        {userLoading
                          ? 'Loading students…'
                          : `Showing ${users.length} of ${userTotal}`}
                      </span>
                      {!userLoading && users.length < userTotal && (
                        <button
                          className="ccm-text-action"
                          type="button"
                          disabled={resolving}
                          onClick={() => loadUsers(userTerm.trim(), userPage + 1)}
                        >
                          Load more users
                        </button>
                      )}
                    </div>
                  </section>

                  <div className="cco-groups">
                    <section className="cco-group">
                      <h3>
                        Branches <span>{branches.length} options</span>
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
                            <span>{branch.name}</span>
                          </label>
                        ))}
                        {referenceState === 'loading' && (
                          <p className="ccm-panel-empty">Loading branches…</p>
                        )}
                      </div>
                    </section>

                    <section className="cco-group">
                      <h3>
                        Job titles <span>{jobs.length} options</span>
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
                            <span>{job.name}</span>
                          </label>
                        ))}
                        {referenceState === 'loading' && (
                          <p className="ccm-panel-empty">Loading job titles…</p>
                        )}
                      </div>
                    </section>

                    <section className="cco-group">
                      <h3>
                        Gender <span>{GENDERS.length} options</span>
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
                            <span className="cco-gender">{gender.toLowerCase()}</span>
                          </label>
                        ))}
                      </div>
                    </section>
                  </div>

                  <p className="cco-note">
                    Groups are resolved into the active students who match them when you save.
                    Up to {ASSIGN_CAP} students can be assigned in one creation.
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
                        Added to this course <span>{questions.length}</span>
                      </h3>
                      <div className="cco-added-list">
                        {questions.map((item, index) => (
                          <div className="cco-added-row" key={item.key}>
                            <span className="cco-added-number">{index + 1}</span>
                            <span className="cco-added-copy">
                              <strong>{item.questionText}</strong>
                              <small>
                                Correct: {item.trueAnswer} · Checkpoint at minute {item.checkpoint}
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
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}

                  <div className="cco-editor">
                    <div>
                      <label className="cco-question-label" htmlFor="ccoQuestionText">
                        Question text <span className="ccm-required">*</span>
                      </label>
                      <textarea
                        id="ccoQuestionText"
                        className="ccm-textarea"
                        placeholder="Write a clear question for learners…"
                        maxLength={200}
                        value={draft.questionText}
                        onChange={(event) => patchDraft({ questionText: event.target.value })}
                      />
                    </div>

                    <div>
                      <div className="cco-answer-head">
                        <label>
                          Answer options{' '}
                          <span className="ccm-unit">(mark the correct answer)</span>
                        </label>
                        <button
                          className="ccm-text-action"
                          type="button"
                          disabled={draft.choices.length >= QUESTION_MAX}
                          onClick={addDraftChoice}
                        >
                          Add choice
                        </button>
                      </div>
                      <div className="cco-answers">
                        {draft.choices.map((choice, position) => {
                          const correct =
                            choice.trim() !== '' && draft.trueAnswer === choice.trim();
                          return (
                            <div
                              className={`cco-answer${correct ? ' is-correct' : ''}`}
                              key={position}
                            >
                              <input
                                type="radio"
                                name="ccoTrueAnswer"
                                checked={correct}
                                onChange={() => patchDraft({ trueAnswer: choice.trim() })}
                                aria-label={`Mark option ${position + 1} as the correct answer`}
                              />
                              <input
                                className="cco-answer-text"
                                type="text"
                                placeholder={`Option ${String.fromCharCode(65 + position)}`}
                                maxLength={200}
                                value={choice}
                                onChange={(event) =>
                                  patchDraftChoice(position, event.target.value)
                                }
                              />
                              <button
                                className="cco-answer-remove"
                                type="button"
                                aria-label={`Remove option ${position + 1}`}
                                disabled={draft.choices.length <= 2}
                                onClick={() => removeDraftChoice(position)}
                              >
                                ×
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="cco-meta-row">
                      <label htmlFor="ccoCheckpoint">
                        Checkpoint at <span className="ccm-unit">(minutes into the video, 1–50)</span>
                      </label>
                      <input
                        id="ccoCheckpoint"
                        className="ccm-input"
                        type="number"
                        min={1}
                        max={50}
                        step={1}
                        value={draft.checkpoint}
                        onChange={(event) => patchDraft({ checkpoint: event.target.value })}
                      />
                    </div>

                    <p className="cco-validation" aria-live="polite">
                      {draftError || 'Two choices minimum; mark one as correct.'}
                    </p>
                  </div>
                </>
              )}

              {activeOption === 'path' && (
                <>
                  <label className="ccm-picker-search">
                    <Icon name="search" />
                    <input
                      type="search"
                      placeholder="Search learning paths…"
                      autoComplete="off"
                      maxLength={120}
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
                            <strong>{path.name}</strong>
                            <small>
                              {path.courseCount} courses · {path.assignedStudentCount} learners
                            </small>
                          </span>
                          <Icon name="path" />
                        </label>
                      );
                    })}
                    {!pathLoading && paths.length === 0 && (
                      <p className="ccm-panel-empty">No learning paths match that name.</p>
                    )}
                  </div>
                  <div className="ccm-panel-footer">
                    <span>
                      {pathLoading
                        ? 'Loading paths…'
                        : `Showing ${paths.length} of ${pathTotal} · ${draftPaths.length} selected`}
                    </span>
                    {!pathLoading && paths.length < pathTotal && (
                      <button
                        className="ccm-text-action"
                        type="button"
                        onClick={() => loadPaths(pathTerm.trim(), pathPage + 1)}
                      >
                        Load more paths
                      </button>
                    )}
                  </div>
                  <p className="cco-note">
                    A course can belong to more than one path. The paths are updated when the
                    course is created.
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
                Cancel
              </button>
              <button className="ccm-primary" type="button" disabled={resolving} onClick={saveOption}>
                <Icon name="check" />
                <span>{resolving ? 'Resolving…' : option.save}</span>
              </button>
            </footer>
          </div>
        )}
      </dialog>
    </>
  );
}
