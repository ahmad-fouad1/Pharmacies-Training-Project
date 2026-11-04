import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import { notifyDataChanged } from '../lib/events';
import PathAssignmentModal, {
  type PathAssignmentReport,
} from '../features/assignments/PathAssignmentModal';
import type {
  CourseListItem,
  CourseStatus,
  LearningPathListItem,
  PaginationMeta,
  PathAutoAssign,
  PathAutoRule,
  PathCoursesChange,
  PathDetail,
  ReferenceItem,
} from '../types';

const PAGE_SIZE = 10;
const MAX_PATH_COURSES = 50;
const MIN_DURATION_DAYS = 1;
const MAX_DURATION_DAYS = 365;
const PICKER_LIMIT = 40;
const PATH_TONES = ['tone-orange', 'tone-sage', 'tone-brown', 'tone-blue'];

const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  DRAFT: 'مسودة',
  PUBLISHED: 'منشور',
  ARCHIVED: 'مؤرشف',
};

/** One editable row inside the manage dialog. */
interface ManagedCourse {
  courseId: string;
  title: string;
  status: CourseStatus;
  defaultDurationDays: number;
  /** Blank means "no override" — the course default is used. */
  durationInput: string;
}

type NameMode = 'create' | 'rename';

/** Auto-assignment editing state; GENDER rules are OR-ed with JOB rules. */
interface AutoAssignState {
  enabled: boolean;
  gender: '' | 'MALE' | 'FEMALE';
  jobIds: string[];
}

const EMPTY_AUTO_ASSIGN: AutoAssignState = { enabled: false, gender: '', jobIds: [] };

function autoRulesFromState(state: AutoAssignState): PathAutoRule[] {
  const rules: PathAutoRule[] = [];
  if (state.gender) rules.push({ kind: 'GENDER', value: state.gender });
  for (const jobId of state.jobIds) rules.push({ kind: 'JOB' as const, value: jobId });
  return rules;
}

function stateFromAutoAssign(autoAssign: PathAutoAssign): AutoAssignState {
  const state: AutoAssignState = { enabled: autoAssign.enabled, gender: '', jobIds: [] };
  for (const rule of autoAssign.rules) {
    if (rule.kind === 'GENDER' && (rule.value === 'MALE' || rule.value === 'FEMALE')) {
      state.gender = rule.value;
    } else if (rule.kind === 'JOB') {
      state.jobIds.push(rule.value);
    }
  }
  return state;
}

const GENDER_OPTIONS: Array<{ value: AutoAssignState['gender']; label: string }> = [
  { value: '', label: 'أي جنس' },
  { value: 'MALE', label: 'ذكر' },
  { value: 'FEMALE', label: 'أنثى' },
];

/** Short audience description, e.g. "الذكور أو أصحاب وظيفة صيدلي". */
function summarizeAutoAssign(autoAssign: PathAutoAssign, jobs: ReferenceItem[]): string {
  if (!autoAssign.enabled) return 'معطّل';
  const parts: string[] = [];
  const gender = autoAssign.rules.find((rule) => rule.kind === 'GENDER');
  if (gender?.value === 'MALE') parts.push('الذكور');
  if (gender?.value === 'FEMALE') parts.push('الإناث');
  const jobIds = autoAssign.rules
    .filter((rule) => rule.kind === 'JOB')
    .map((rule) => rule.value);
  if (jobIds.length > 0) {
    const names = jobIds
      .map((id) => jobs.find((job) => job.id === id)?.name)
      .filter((name): name is string => Boolean(name));
    parts.push(names.length > 0 ? `أصحاب وظيفة ${names.join('، ')}` : 'أصحاب وظائف محددة');
  }
  if (parts.length === 0) return 'كل المتدرّبين الجدد';
  return parts.join(' أو ');
}

function AutoAssignEditor({
  value,
  onChange,
  jobs,
  onSave,
  dirty = false,
}: {
  value: AutoAssignState;
  onChange: (next: AutoAssignState) => void;
  jobs: ReferenceItem[];
  /** Present only in the manage dialog, where the path already exists. */
  onSave?: () => Promise<void>;
  dirty?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
    },
    [],
  );

  const change = (next: AutoAssignState) => {
    setSaved(false);
    onChange(next);
  };

  const save = async () => {
    if (!onSave || busy || saved) return;
    setBusy(true);
    try {
      await onSave();
      setSaved(true);
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setSaved(false), 1800);
    } catch {
      // The caller surfaces the error toast.
    } finally {
      setBusy(false);
    }
  };

  const audience = summarizeAutoAssign({ enabled: true, rules: autoRulesFromState(value) }, jobs);
  return (
    <div
      className={`lp-auto-section${value.enabled ? ' is-enabled' : ''}${saved ? ' is-just-saved' : ''}`}
    >
      <div className="lp-auto-head">
        <div className="lp-auto-copy">
          <strong>إسناد تلقائي للمتدرّبين الجدد</strong>
          <small>
            {value.enabled
              ? 'عند قبول حساب جديد يُسنَد المسار تلقائيًا لمن يطابق الشروط أدناه.'
              : 'معطّل — لن يُسنَد المسار لأي متدرّب جديد تلقائيًا.'}
          </small>
        </div>
        <label className="lp-auto-switch">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(event) => change({ ...value, enabled: event.target.checked })}
          />
          <span className="lp-auto-knob" aria-hidden="true" />
        </label>
      </div>
      {value.enabled && (
        <div className="lp-auto-rules">
          <p className="lp-auto-summary">
            <Icon name="users" />
            سيُسنَد المسار إلى: {audience}.
          </p>
          <div className="lp-auto-field">
            <span>الجنس (اختياري)</span>
            <div className="lp-auto-pills">
              {GENDER_OPTIONS.map((option) => (
                <button
                  key={option.value || 'any'}
                  type="button"
                  className={`lp-auto-pill${value.gender === option.value ? ' is-selected' : ''}`}
                  aria-pressed={value.gender === option.value}
                  onClick={() => change({ ...value, gender: option.value })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className="lp-auto-field">
            <span>الوظائف (اختياري)</span>
            {jobs.length === 0 ? (
              <small>لا توجد وظائف متاحة للاختيار.</small>
            ) : (
              <div className="lp-auto-jobs">
                {jobs.map((job) => {
                  const checked = value.jobIds.includes(job.id);
                  return (
                    <button
                      key={job.id}
                      type="button"
                      className={`lp-auto-job${checked ? ' is-selected' : ''}`}
                      aria-pressed={checked}
                      onClick={() =>
                        change({
                          ...value,
                          jobIds: checked
                            ? value.jobIds.filter((id) => id !== job.id)
                            : [...value.jobIds, job.id],
                        })
                      }
                    >
                      <span dir="auto">{job.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <small>يُسنَد المسار إذا طابق المتدرّب الجنس المحدد أو إحدى هذه الوظائف.</small>
          </div>
        </div>
      )}
      {onSave && (
        <div className="lp-auto-save-row">
          <button
            type="button"
            className={`button lp-auto-save${saved ? ' is-saved' : dirty ? ' button-accept is-dirty' : ' button-outline'}`}
            disabled={busy}
            onClick={() => void save()}
          >
            <Icon name={saved ? 'check' : 'save'} />
            {busy ? 'جارٍ الحفظ…' : saved ? 'تم الحفظ' : 'حفظ الإسناد'}
          </button>
        </div>
      )}
    </div>
  );
}

function pathTone(id: string) {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) sum += id.charCodeAt(index);
  return PATH_TONES[sum % PATH_TONES.length];
}

function days(count: number) {
  return `عدد الأيام: ${count}`;
}

function plural(count: number, word: string) {
  return `عدد ${word}: ${count}`;
}

function describeChanges(changes: PathCoursesChange, orderChanged: boolean) {
  const parts: string[] = [];
  if (changes.added) parts.push(plural(changes.added, 'الكورسات المضافة'));
  if (changes.removed) parts.push(plural(changes.removed, 'الكورسات المحذوفة'));
  if (changes.durationUpdated) {
    parts.push(plural(changes.durationUpdated, 'المدد المحدّثة'));
  }
  if (orderChanged) parts.push('تم تحديث الترتيب');
  return parts;
}

export default function LearningPaths() {
  const { show, toastNode } = useToast();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<LearningPathListItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [totalPaths, setTotalPaths] = useState(0);
  const [jobs, setJobs] = useState<ReferenceItem[]>([]);

  /* Create / rename dialog -------------------------------------------------- */
  const [nameMode, setNameMode] = useState<NameMode | null>(null);
  const [nameTarget, setNameTarget] = useState<LearningPathListItem | null>(null);
  const [nameValue, setNameValue] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  const [autoState, setAutoState] = useState<AutoAssignState>(EMPTY_AUTO_ASSIGN);
  const nameRef = useRef<HTMLDialogElement>(null);

  /* Manage dialog ----------------------------------------------------------- */
  const [manageId, setManageId] = useState('');
  const [manageName, setManageName] = useState('');
  const [manageStats, setManageStats] = useState<PathDetail['stats'] | null>(null);
  const [managed, setManaged] = useState<ManagedCourse[]>([]);
  const [originalOrder, setOriginalOrder] = useState<string[]>([]);
  const [manageLoading, setManageLoading] = useState(false);
  const [manageBusy, setManageBusy] = useState(false);
  const [manageAuto, setManageAuto] = useState<AutoAssignState>(EMPTY_AUTO_ASSIGN);
  const [originalAuto, setOriginalAuto] = useState<PathAutoAssign | null>(null);
  const manageRef = useRef<HTMLDialogElement>(null);

  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerResults, setPickerResults] = useState<CourseListItem[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);

  /* Delete dialog ----------------------------------------------------------- */
  const [deleteTarget, setDeleteTarget] = useState<LearningPathListItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const deleteRef = useRef<HTMLDialogElement>(null);

  /* Assign dialog ----------------------------------------------------------- */
  const [assignTarget, setAssignTarget] = useState<LearningPathListItem | null>(null);

  /* Data loading ----------------------------------------------------------- */
  useEffect(() => {
    let cancelled = false;
    api
      .listJobs()
      .then((result) => {
        if (!cancelled) setJobs(result.jobs);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .learningPathCount()
      .then((result) => {
        if (!cancelled) setTotalPaths(result.meta.total);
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
      .listLearningPaths({
        search: search || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (cancelled) return;
        setRows(result.learningPaths);
        setMeta(result.meta);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'تعذّر تحميل المسارات التعليمية.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [search, page, reload]);

  /* Manage dialog state helpers -------------------------------------------- */
  const resetManage = useCallback(() => {
    setManageId('');
    setManageName('');
    setManageStats(null);
    setManaged([]);
    setOriginalOrder([]);
    setManageAuto(EMPTY_AUTO_ASSIGN);
    setOriginalAuto(null);
    setPickerSearch('');
    setPickerResults([]);
  }, []);

  const closeManage = useCallback(() => {
    manageRef.current?.close();
    resetManage();
  }, [resetManage]);

  const openManage = (path: LearningPathListItem) => {
    setManageName(path.name);
    setManageStats(null);
    setManaged([]);
    setOriginalOrder([]);
    setPickerSearch('');
    setPickerResults([]);
    setManageId(path.id);
    manageRef.current?.showModal();
  };

  useEffect(() => {
    if (!manageId) return;
    let cancelled = false;
    setManageLoading(true);
    api
      .getLearningPath(manageId)
      .then((detail) => {
        if (cancelled) return;
        setManageName(detail.name);
        setManageStats(detail.stats ?? null);
        setManageAuto(stateFromAutoAssign(detail.autoAssign));
        setOriginalAuto(detail.autoAssign);
        const list: ManagedCourse[] = detail.courses.map((entry) => ({
          courseId: entry.course.id,
          title: entry.course.title,
          status: entry.course.status,
          defaultDurationDays:
            entry.course.defaultDurationDays ?? entry.course.effectiveDurationDays,
          durationInput:
            entry.course.durationDays === null ? '' : String(entry.course.durationDays),
        }));
        setManaged(list);
        setOriginalOrder(list.map((item) => item.courseId));
      })
      .catch((err) => {
        if (cancelled) return;
        show(err instanceof Error ? err.message : 'تعذّر تحميل المسار.', 'error');
        closeManage();
      })
      .finally(() => {
        if (!cancelled) setManageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [manageId, show, closeManage]);

  /* Course picker: search the catalogue while the dialog is open. */
  useEffect(() => {
    if (!manageId) return;
    const timer = window.setTimeout(() => {
      setPickerLoading(true);
      api
        .listCourses({ search: pickerSearch.trim() || undefined, pageSize: 100 })
        .then((result) => setPickerResults(result.courses))
        .catch(() => setPickerResults([]))
        .finally(() => setPickerLoading(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [manageId, pickerSearch]);

  /* Actions ---------------------------------------------------------------- */
  const openCreate = () => {
    setNameMode('create');
    setNameTarget(null);
    setNameValue('');
    setAutoState(EMPTY_AUTO_ASSIGN);
    nameRef.current?.showModal();
  };

  const openRename = (path: LearningPathListItem) => {
    setNameMode('rename');
    setNameTarget(path);
    setNameValue(path.name);
    nameRef.current?.showModal();
  };

  const closeName = () => {
    nameRef.current?.close();
    setNameMode(null);
    setNameTarget(null);
    setNameValue('');
  };

  const submitName = async () => {
    const value = nameValue.trim();
    if (value.length < 3 || value.length > 120) {
      show('يجب أن يتراوح طول الاسم بين 3 و120 حرفًا.', 'error');
      return;
    }
    setNameBusy(true);
    try {
      if (nameMode === 'create') {
        const autoAssign = autoState.enabled
          ? { enabled: true, rules: autoRulesFromState(autoState) }
          : undefined;
        await api.createLearningPath(value, autoAssign);
        show(
          autoAssign
            ? `تم إنشاء «\u2068${value}\u2069» · الإسناد التلقائي: ${summarizeAutoAssign(autoAssign, jobs)}. أضف إليه الكورسات الآن.`
            : `تم إنشاء «\u2068${value}\u2069». أضف إليه الكورسات الآن.`,
        );
      } else if (nameTarget) {
        await api.renameLearningPath(nameTarget.id, value);
        show('تم تغيير اسم المسار.');
      }
      notifyDataChanged();
      closeName();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر حفظ التغيير.', 'error');
    } finally {
      setNameBusy(false);
    }
  };

  const openDelete = (path: LearningPathListItem) => {
    setDeleteTarget(path);
    deleteRef.current?.showModal();
  };

  const closeDelete = () => {
    deleteRef.current?.close();
    setDeleteTarget(null);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api.deleteLearningPath(deleteTarget.id);
      show(`تم حذف «\u2068${deleteTarget.name}\u2069».`);
      notifyDataChanged();
      closeDelete();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر حذف المسار.', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  /* Assign dialog helpers -------------------------------------------------- */
  const openAssign = (path: LearningPathListItem) => {
    setAssignTarget(path);
  };

  // Assignment bumps the per-path student counts, so the report reloads the
  // list and separates a clean result from a partial one.
  const handleAssigned = (report: PathAssignmentReport) => {
    setAssignTarget(null);
    setReload((current) => current + 1);
    notifyDataChanged();

    const parts = [`«\u2068${report.title}\u2069»`];
    if (report.assigned) parts.push(`عدد المتدرّبين المكلّفين حديثًا: ${report.assigned}`);
    const changed = parts.length > 1;
    if (report.alreadyAssigned) {
      parts.push(`عدد المتدرّبين المكلّفين به مسبقًا: ${report.alreadyAssigned}`);
    }
    const summary = changed ? parts.join(' · ') : `لا توجد مهمّات جديدة للمسار ${parts[0]}`;

    if (report.failures.length) {
      const detail = report.failures.slice(0, 2).join('؛ ');
      const extra = report.failures.length > 2 ? ` (وحالات أخرى: ${report.failures.length - 2})` : '';
      show(`${summary}. لم يكتمل: ${detail}${extra}`, 'error');
    } else {
      show(summary);
    }
  };

  /* Manage dialog helpers -------------------------------------------------- */
  const pickerOptions = useMemo(() => {
    const chosen = new Set(managed.map((item) => item.courseId));
    return pickerResults.filter((course) => !chosen.has(course.id));
  }, [pickerResults, managed]);

  const addCourse = (course: CourseListItem) => {
    if (managed.length >= MAX_PATH_COURSES) {
      show(`الحد الأقصى لعدد الكورسات في المسار: ${MAX_PATH_COURSES}.`, 'error');
      return;
    }
    setManaged((current) => [
      ...current,
      {
        courseId: course.id,
        title: course.title,
        status: course.status,
        defaultDurationDays: course.defaultDurationDays,
        durationInput: '',
      },
    ]);
  };

  const moveCourse = (index: number, delta: number) => {
    setManaged((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removeCourse = (courseId: string) => {
    setManaged((current) => current.filter((item) => item.courseId !== courseId));
  };

  const setDuration = (courseId: string, value: string) => {
    setManaged((current) =>
      current.map((item) =>
        item.courseId === courseId ? { ...item, durationInput: value } : item,
      ),
    );
  };

  const saveManage = async () => {
    for (const item of managed) {
      const raw = item.durationInput.trim();
      if (raw === '') continue;
      const value = Number(raw);
      if (
        !Number.isInteger(value) ||
        value < MIN_DURATION_DAYS ||
        value > MAX_DURATION_DAYS
      ) {
        show(
          `\u2068${item.title}\u2069: يجب أن تكون المدة عددًا صحيحًا من الأيام بين ${MIN_DURATION_DAYS} و${MAX_DURATION_DAYS}.`,
          'error',
        );
        return;
      }
    }

    setManageBusy(true);
    try {
      const entries = managed.map((item) => ({
        courseId: item.courseId,
        durationDays: item.durationInput.trim() === '' ? null : Number(item.durationInput),
      }));
      const { changes } = await api.setPathCourses(manageId, entries);
      const orderChanged =
        managed.map((item) => item.courseId).join(',') !== originalOrder.join(',');

      const nextAuto: PathAutoAssign = {
        enabled: manageAuto.enabled,
        rules: autoRulesFromState(manageAuto),
      };
      const autoChanged =
        !originalAuto ||
        nextAuto.enabled !== originalAuto.enabled ||
        JSON.stringify(nextAuto.rules) !== JSON.stringify(originalAuto.rules);
      if (autoChanged) {
        await api.setPathAutoAssign(manageId, nextAuto);
      }

      const parts = describeChanges(changes, orderChanged);
      if (autoChanged) parts.push(`الإسناد التلقائي: ${summarizeAutoAssign(nextAuto, jobs)}`);
      const summary = parts.length
        ? `تم تحديث المسار · ${parts.join(' · ')}`
        : 'تم حفظ المسار — دون تغييرات.';

      if (changes.cancelledAssignments > 0) {
        show(
          `${summary}. ${plural(changes.cancelledAssignments, 'المهمّات المفتوحة التي أُلغيت')}.`,
          'error',
        );
      } else {
        show(summary);
      }
      notifyDataChanged();
      closeManage();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر حفظ المسار.', 'error');
    } finally {
      setManageBusy(false);
    }
  };

  const autoDirty = useMemo(() => {
    if (!originalAuto) return false;
    const next: PathAutoAssign = {
      enabled: manageAuto.enabled,
      rules: autoRulesFromState(manageAuto),
    };
    return (
      next.enabled !== originalAuto.enabled ||
      JSON.stringify(next.rules) !== JSON.stringify(originalAuto.rules)
    );
  }, [manageAuto, originalAuto]);

  const saveManageAuto = async () => {
    const nextAuto: PathAutoAssign = {
      enabled: manageAuto.enabled,
      rules: autoRulesFromState(manageAuto),
    };
    try {
      await api.setPathAutoAssign(manageId, nextAuto);
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر حفظ الإسناد التلقائي.', 'error');
      throw err;
    }
    setOriginalAuto(nextAuto);
    notifyDataChanged();
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setPage(1);
  };

  const total = meta?.total ?? 0;
  const pageCount = Math.max(1, meta?.pageCount ?? 1);
  const start = (page - 1) * PAGE_SIZE;

  return (
    <>
      <section className="course-hero" aria-labelledby="pathsPageTitle">
        <div className="course-hero-copy">
          <div className="course-breadcrumb">
            <Link to="/dashboard">لوحة التحكم</Link>
            <Icon name="chevron" />
            <span>المسارات التعليمية</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> المنهج التدريبي
          </div>
          <h1 id="pathsPageTitle">
            المسارات التعليمية<span className="title-period">.</span>
          </h1>
          <p>رتّب الكورسات في مسارات تعليمية تقود الفريق من الدرس الأول إلى الإتقان.</p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="path" />
            </span>
            {totalPaths > 0
              ? `${plural(totalPaths, 'المسارات التعليمية المنظّمة حتى الآن')}.`
              : 'أنشئ مسارك الأول لتوجيه فريق كامل معًا.'}
          </div>        </div>
        <div className="course-illustration" aria-hidden="true">
          <svg viewBox="0 0 370 190" role="img">
            <circle cx="222" cy="96" r="84" fill="#F9EFE4" />
            <circle cx="286" cy="118" r="62" fill="#E8F0E2" />
            <path
              d="M30 150h150M30 108h110M30 66h70"
              stroke="#E4D6C6"
              strokeWidth="10"
              strokeLinecap="round"
            />
            <path
              d="M30 150h150M30 108h110M30 66h70"
              stroke="#F3E4D3"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <circle cx="196" cy="150" r="17" fill="#86A57A" stroke="#5E8751" strokeWidth="2" />
            <path d="m189 150 5 5 9-11" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" fill="none" />
            <circle cx="150" cy="108" r="17" fill="#F6C89A" stroke="#D8A97F" strokeWidth="2" />
            <path d="M150 100v16M144 108h12" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
            <circle cx="108" cy="66" r="17" fill="#DDE8D8" stroke="#91B07F" strokeWidth="2" />
            <path d="M101 66h14M108 59v14" stroke="#62875E" strokeWidth="3" strokeLinecap="round" />
            <path d="M252 44c26 0 46 20 46 44" stroke="#E97832" strokeWidth="3" strokeDasharray="7 7" fill="none" />
            <circle cx="298" cy="44" r="6" fill="#E97832" />
            <circle cx="258" cy="150" r="5" fill="#D7AC7E" />
            <circle cx="330" cy="60" r="4" fill="#91B07F" />
          </svg>
        </div>
      </section>

      <section className="course-panel" aria-label="قائمة المسارات التعليمية">
        <div className="course-toolbar">
          <div className="lp-count-chip">
            <Icon name="path" />
            <span>{plural(totalPaths, 'المسارات التعليمية')}</span>
          </div>
          <div className="course-toolbar-actions">
            <label className="course-search" htmlFor="pathSearch">
              <Icon name="search" />
              <input
                id="pathSearch"
                name="pathsPageSearch"
                type="search" dir="auto"
                placeholder="ابحث عن المسارات..."
                autoComplete="off"
                maxLength={120}
                // readOnly stops Chrome from offering its saved-email autofill here.
                readOnly
                onFocus={(event) => event.target.removeAttribute('readonly')}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
            </label>
            <button className="create-course-button" type="button" onClick={openCreate}>
              <Icon name="plus" />
              <span>إنشاء مسار</span>
            </button>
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
              <div className="lp-table-head" aria-hidden="true">
                <span className="lp-number-head">#</span>
                <span>المسار التعليمي</span>
                <span>الكورسات</span>
                <span>المتدرّبون</span>
                <span className="lp-heading-end">الإجراءات</span>
              </div>

              {loading ? (
                <div className="requests-loading">جارٍ تحميل المسارات التعليمية…</div>
              ) : rows.length > 0 ? (
                <div className="lp-rows">
                  {rows.map((path, index) => (
                    <article key={path.id} className="lp-row">
                      <span className="lp-number">{start + index + 1}</span>
                      <div className="lp-main">
                        <span className={`course-category-icon ${pathTone(path.id)}`}>
                          <Icon name="path" />
                        </span>
                        <div className="lp-title-copy">
                          <strong><bdi dir="auto">{path.name}</bdi></strong>
                          <span>
                            {path.courseCount === 0
                              ? 'لا توجد كورسات بعد'
                              : plural(path.courseCount, 'الكورسات')}
                            {path.autoAssign.enabled && (
                              <em
                                className="lp-auto-tag"
                                title={summarizeAutoAssign(path.autoAssign, jobs)}
                              >
                                إسناد تلقائي
                              </em>
                            )}
                          </span>
                        </div>
                      </div>
                      <div className="lp-metric">
                        <Icon name="book" />
                        <strong>{path.courseCount.toLocaleString('ar-EG-u-nu-latn')}</strong>
                      </div>
                      <div className="lp-metric">
                        <Icon name="users" />
                        <strong>{path.assignedStudentCount.toLocaleString('ar-EG-u-nu-latn')}</strong>
                      </div>
                      <div className="lp-actions">
                        <button
                          type="button"
                          className="course-action action-review"
                          onClick={() => openManage(path)}
                        >
                          <Icon name="edit" />
                          <span>إدارة</span>
                        </button>
                        <button
                          type="button"
                          className="course-action action-assign"
                          onClick={() => openAssign(path)}
                        >
                          <Icon name="users" />
                          <span>تعيين</span>
                        </button>
                        <button
                          type="button"
                          className="course-action action-update"
                          onClick={() => openRename(path)}
                        >
                          <Icon name="edit" />
                          <span>تغيير الاسم</span>
                        </button>
                        <button
                          type="button"
                          className="course-action action-danger"
                          onClick={() => openDelete(path)}
                        >
                          <Icon name="trash" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="course-empty-state">
                  <span className="empty-state-icon">
                    <Icon name="search" />
                  </span>
                  <strong>لم يتم العثور على مسارات تعليمية</strong>
                  <p>جرّب اسمًا آخر، أو أنشئ مسارًا جديدًا للبدء.</p>
                  <button type="button" className="clear-filters-button" onClick={clearFilters}>
                    مسح البحث
                  </button>
                </div>
              )}

              <footer className="course-table-footer">
                <span>
                  {total === 0
                    ? 'لا توجد مسارات تطابق بحثك'
                    : <>عرض <bdi dir="ltr">{start + 1}–{Math.min(start + PAGE_SIZE, total)}</bdi> من إجمالي المسارات التعليمية: {total}</>}
                </span>
                {total > 0 && (
                  <nav className="pagination" aria-label="صفحات المسارات التعليمية">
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
          <i /> كورسات مرتّبة في مسار واضح
        </span>
      </footer>

      {/* Create / rename dialog ---------------------------------------------- */}
      <dialog
        ref={nameRef}
        className="request-dialog"
        onClose={() => {
          setNameMode(null);
          setNameTarget(null);
          setNameValue('');
        }}
      >
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name={nameMode === 'rename' ? 'edit' : 'plus'} />
          </div>
          <button type="button" className="icon-button" aria-label="إغلاق" onClick={closeName}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">
            {nameMode === 'rename' ? 'تغيير اسم المسار' : 'مسار تعليمي جديد'}
          </div>
          <h2>{nameMode === 'rename' ? 'تغيير اسم المسار' : 'إنشاء مسار تعليمي'}</h2>
          <label className="lp-field">
            <span>اسم المسار</span>
            <input
              type="text" dir="auto"
              maxLength={120}
              placeholder="مثال: تأهيل الصيادلة الجدد"
              value={nameValue}
              onChange={(event) => setNameValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submitName();
              }}
            />
            <small><bdi dir="ltr">{nameValue.trim().length}/120</bdi> · 3 أحرف على الأقل</small>
          </label>
          {nameMode === 'create' && (
            <AutoAssignEditor value={autoState} onChange={setAutoState} jobs={jobs} />
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeName}>
            إلغاء
          </button>
          <button
            type="button"
            className="button button-accept"
            disabled={nameBusy || nameValue.trim().length < 3}
            onClick={() => void submitName()}
          >
            <Icon name={nameMode === 'rename' ? 'check' : 'plus'} />
            {nameMode === 'rename' ? 'حفظ الاسم' : 'إنشاء مسار'}
          </button>
        </div>
      </dialog>

      {/* Manage courses dialog ----------------------------------------------- */}
      <dialog ref={manageRef} className="request-dialog lp-manage-dialog" onClose={closeManage}>
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="path" />
          </div>
          <button type="button" className="icon-button" aria-label="إغلاق" onClick={closeManage}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">إدارة الكورسات</div>
          <h2><bdi dir="auto">{manageName || 'المسار التعليمي'}</bdi></h2>

          {manageLoading ? (
            <div className="requests-loading">جارٍ تحميل المسار…</div>
          ) : (
            <>
              {manageStats &&
                manageStats.notStarted +
                  manageStats.inProgress +
                  manageStats.completed +
                  manageStats.cancelled >
                  0 && (
                  <p className="dialog-note">
                    <Icon name="users" />
                    حالات مهمّات المتدرّبين في هذا المسار: مكتملة: {manageStats.completed} ·{' '}
                    قيد التنفيذ: {manageStats.inProgress} · لم تبدأ: {manageStats.notStarted} ·{' '}
                    ملغاة: {manageStats.cancelled}.
                  </p>
                )}

              <p className="sp-replace-warning">
                <Icon name="close" />
                يستبدل الحفظ قائمة الكورسات بالكامل. حذف كورس يلغي أي مهمّات مفتوحة
                مرتبطة به، لذا أعد الترتيب أو احذف بحذر.
              </p>

              <AutoAssignEditor
                value={manageAuto}
                onChange={setManageAuto}
                jobs={jobs}
                onSave={saveManageAuto}
                dirty={autoDirty}
              />

              <div className="lp-manage-list">
                {managed.length === 0 ? (
                  <p className="lp-empty-inline">لا توجد كورسات بعد. أضف كورسًا أدناه لبدء المسار.</p>
                ) : (
                  managed.map((item, index) => (
                    <div className="lp-course-item" key={item.courseId}>
                      <span className="lp-course-order">{index + 1}</span>
                      <div className="lp-course-copy">
                        <strong><bdi dir="auto">{item.title}</bdi></strong>
                        <span>
                          {COURSE_STATUS_LABEL[item.status]} · المدة الافتراضية —{' '}
                          {days(item.defaultDurationDays)}
                        </span>
                      </div>
                      <label className="lp-duration">
                        <span>عدد الأيام</span>
                        <input
                          type="number" dir="ltr"
                          min={MIN_DURATION_DAYS}
                          max={MAX_DURATION_DAYS}
                          step={1}
                          placeholder={String(item.defaultDurationDays)}
                          value={item.durationInput}
                          onChange={(event) => setDuration(item.courseId, event.target.value)}
                        />
                      </label>
                      <div className="lp-course-move">
                        <button
                          type="button"
                          className="lp-move-button"
                          aria-label={`نقل \u2068${item.title}\u2069 لأعلى`}
                          disabled={index === 0}
                          onClick={() => moveCourse(index, -1)}
                        >
                          <Icon name="chevron" />
                        </button>
                        <button
                          type="button"
                          className="lp-move-button lp-move-down"
                          aria-label={`نقل \u2068${item.title}\u2069 لأسفل`}
                          disabled={index === managed.length - 1}
                          onClick={() => moveCourse(index, 1)}
                        >
                          <Icon name="chevron" />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="button button-remove"
                        aria-label={`حذف \u2068${item.title}\u2069`}
                        onClick={() => removeCourse(item.courseId)}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="lp-picker">
                <div className="lp-picker-head">
                  <span>إضافة كورس</span>
                  <span dir="ltr">
                    {managed.length}/{MAX_PATH_COURSES}
                  </span>
                </div>
                <label className="course-search lp-picker-search">
                  <Icon name="search" />
                  <input
                    name="pathCoursePickerSearch"
                    type="search" dir="auto"
                    placeholder="ابحث في دليل الكورسات..."
                    autoComplete="off"
                    maxLength={120}
                    // readOnly stops Chrome from offering its saved-email autofill here.
                    readOnly
                    onFocus={(event) => event.target.removeAttribute('readonly')}
                    value={pickerSearch}
                    onChange={(event) => setPickerSearch(event.target.value)}
                  />
                </label>

                {pickerLoading ? (
                  <div className="requests-loading">جارٍ البحث عن الكورسات…</div>
                ) : pickerOptions.length === 0 ? (
                  <p className="lp-empty-inline">
                    {pickerResults.length === 0
                      ? 'لا توجد كورسات تطابق هذا البحث.'
                      : 'كل الكورسات المطابقة موجودة بالفعل في هذا المسار.'}
                  </p>
                ) : (
                  <ul className="lp-picker-list">
                    {pickerOptions.slice(0, PICKER_LIMIT).map((course) => (
                      <li className="lp-picker-item" key={course.id}>
                        <div className="lp-course-copy">
                          <strong><bdi dir="auto">{course.title}</bdi></strong>
                          <span>
                            {COURSE_STATUS_LABEL[course.status]} · المدة الافتراضية —{' '}
                            {days(course.defaultDurationDays)}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="course-action action-accept"
                          disabled={managed.length >= MAX_PATH_COURSES}
                          onClick={() => addCourse(course)}
                        >
                          <Icon name="plus" />
                          <span>إضافة</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeManage}>
            إلغاء
          </button>
          <button
            type="button"
            className="button button-accept"
            disabled={manageBusy || manageLoading}
            onClick={() => void saveManage()}
          >
            <Icon name="check" />
            {manageBusy ? 'جارٍ الحفظ…' : 'حفظ الكورسات'}
          </button>
        </div>
      </dialog>

      {/* Delete dialog -------------------------------------------------------- */}
      <dialog
        ref={deleteRef}
        className="request-dialog"
        onClose={() => setDeleteTarget(null)}
      >
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="trash" />
          </div>
          <button type="button" className="icon-button" aria-label="إغلاق" onClick={closeDelete}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">حذف المسار</div>
          <h2>هل تريد حذف هذا المسار التعليمي؟</h2>
          {deleteTarget && (
            <>
              <p className="lp-delete-name"><bdi dir="auto">{deleteTarget.name}</bdi></p>
              <p className="lp-delete-note">
                {plural(deleteTarget.courseCount, 'الكورسات')} ·{' '}
                {plural(deleteTarget.assignedStudentCount, 'المتدرّبين المكلّفين بالمسار')}.
                لا يمكن حذفه ما دامت هناك مهمّات نشطة للمتدرّبين فيه.
              </p>
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeDelete}>
            الاحتفاظ بالمسار
          </button>
          <button
            type="button"
            className="button button-accept lp-danger-button"
            disabled={deleteBusy}
            onClick={() => void confirmDelete()}
          >
            <Icon name="trash" />
            {deleteBusy ? 'جارٍ الحذف…' : 'حذف المسار'}
          </button>
        </div>
      </dialog>

      <PathAssignmentModal
        target={assignTarget}
        onClose={() => setAssignTarget(null)}
        onSuccess={handleAssigned}
      />

      {toastNode}
    </>
  );
}
