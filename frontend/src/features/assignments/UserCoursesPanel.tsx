import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { api } from '../../services/api/client';
import { Icon } from '../../components/ui/Icons';
import { isFutureDateOnly, tomorrowLocalDate } from '../../lib/dates';
import { notifyDataChanged } from '../../lib/events';
import type {
  AdminAssignment,
  AssignmentStatus,
  CourseListItem,
  CourseStatus,
} from '../../types';

const PAGE_SIZE = 100;
const MIN_DURATION_DAYS = 1;
const MAX_DURATION_DAYS = 365;

type StatusFilter = 'ALL' | AssignmentStatus;
type DeadlineBucket = 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK' | 'COMPLETED_LATE' | 'COMPLETED_ON_TIME';
type DeadlineFilter = 'ALL' | 'OVERDUE' | 'DUE_SOON' | 'ON_TRACK' | 'COMPLETED_LATE';

const STATUS_META: Record<AssignmentStatus, { label: string; tone: string }> = {
  NOT_STARTED: { label: 'لم تبدأ', tone: 'not-started' },
  IN_PROGRESS: { label: 'قيد التنفيذ', tone: 'in-progress' },
  COMPLETED: { label: 'مكتملة', tone: 'completed' },
};

const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  DRAFT: 'مسودة',
  PUBLISHED: 'منشور',
  ARCHIVED: 'مؤرشف',
};

const DEADLINE_FILTERS: Array<{ value: DeadlineFilter; label: string }> = [
  { value: 'ALL', label: 'كل المواعيد' },
  { value: 'OVERDUE', label: 'متأخر' },
  { value: 'DUE_SOON', label: 'قريب (≤ يومين)' },
  { value: 'ON_TRACK', label: 'في الموعد' },
  { value: 'COMPLETED_LATE', label: 'أُنجز متأخرًا' },
];

// The API has no course art, so a stable icon is derived from the course id.
const COURSE_VISUALS = [
  { icon: 'shield', tone: 'tone-green' },
  { icon: 'pill', tone: 'tone-orange' },
  { icon: 'heart', tone: 'tone-brown' },
  { icon: 'stethoscope', tone: 'tone-sand' },
  { icon: 'activity', tone: 'tone-blue' },
  { icon: 'medical', tone: 'tone-orange' },
  { icon: 'leaf', tone: 'tone-sage' },
  { icon: 'book', tone: 'tone-blue' },
];

function courseVisual(id: string) {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) sum += id.charCodeAt(index);
  return COURSE_VISUALS[sum % COURSE_VISUALS.length];
}

function clampDays(value: number): number {
  if (!Number.isFinite(value)) return MIN_DURATION_DAYS;
  return Math.max(MIN_DURATION_DAYS, Math.min(MAX_DURATION_DAYS, Math.round(value)));
}

function parseDateOnly(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

/** Formats YYYY-MM-DD as DD/MM/YYYY (e.g. 20/11/2026). */
function formatNumericalDate(value: string): string {
  const datePart = value.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return value;
  const [year, month, day] = parts;
  return `${day.padStart(2, '0')}/${month.padStart(2, '0')}/${year}`;
}

function daysUntilDue(dueDate: string): number {
  const due = parseDateOnly(dueDate);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due.getTime() - today.getTime()) / 86_400_000);
}

interface DeadlineInfo {
  bucket: DeadlineBucket;
  tone: 'overdue' | 'soon' | 'normal' | 'late' | 'done';
  date: string;
  tag: string;
}

function getDeadlineInfo(assignment: AdminAssignment): DeadlineInfo {
  const date = formatNumericalDate(assignment.dueDate);

  if (assignment.status === 'COMPLETED') {
    if (assignment.completedLate) {
      return { bucket: 'COMPLETED_LATE', tone: 'late', date, tag: 'أُنجز متأخرًا' };
    }
    return { bucket: 'COMPLETED_ON_TIME', tone: 'done', date, tag: '' };
  }

  const days = daysUntilDue(assignment.dueDate);
  if (assignment.overdue || days < 0) {
    return { bucket: 'OVERDUE', tone: 'overdue', date, tag: 'متأخر' };
  }
  if (days <= 2) {
    const tag = days === 0 ? 'اليوم' : days === 1 ? 'غدًا' : 'خلال يومين';
    return { bucket: 'DUE_SOON', tone: 'soon', date, tag };
  }
  // Open & > 2 days left
  return { bucket: 'ON_TRACK', tone: 'normal', date, tag: '' };
}

function sortAssignments(list: AdminAssignment[]): AdminAssignment[] {
  return [...list].sort((a, b) => {
    const dueCmp = a.dueDate.localeCompare(b.dueDate);
    if (dueCmp !== 0) return dueCmp;
    return a.id.localeCompare(b.id);
  });
}

interface DaysWheelProps {
  courseTitle: string;
  value: number;
  disabled?: boolean;
  onChange: (next: number) => void;
}

/** Compact scrollable wheel picker for selecting assignment duration in days. */
function DaysWheel({ courseTitle, value, disabled, onChange }: DaysWheelProps) {
  const step = (delta: number) => {
    if (disabled) return;
    onChange(clampDays(value + delta));
  };

  const prev = value > MIN_DURATION_DAYS ? value - 1 : null;
  const next = value < MAX_DURATION_DAYS ? value + 1 : null;

  return (
    <div
      className="ucp-wheel"
      onWheel={(event) => {
        if (disabled) return;
        event.preventDefault();
        step(event.deltaY > 0 ? 1 : -1);
      }}
      title="مرّر عجلة الفأرة أو استخدم الأسهم لتحديد المدة الافتراضية بالأيام"
    >
      <span className="ucp-wheel-label">المدة الافتراضية</span>
      <div className="ucp-wheel-drum" role="group" aria-label={`المدة الافتراضية لكورس ${courseTitle}`}>
        <button
          type="button"
          className="ucp-wheel-step ucp-wheel-prev"
          disabled={disabled || prev === null}
          aria-label={`تقليل مدة ${courseTitle} إلى ${prev ?? value} يوم`}
          onClick={() => step(-1)}
        >
          {prev !== null ? <bdi dir="ltr">{prev}</bdi> : '·'}
        </button>

        <div className="ucp-wheel-current">
          <input
            type="number"
            className="ucp-wheel-input"
            dir="ltr"
            min={MIN_DURATION_DAYS}
            max={MAX_DURATION_DAYS}
            step={1}
            disabled={disabled}
            aria-label={`المدة الافتراضية بالأيام لكورس ${courseTitle}`}
            value={value}
            onChange={(event) => {
              const parsed = Number.parseInt(event.target.value, 10);
              if (!Number.isNaN(parsed)) onChange(clampDays(parsed));
            }}
          />
          <span className="ucp-wheel-unit">يوم</span>
        </div>

        <button
          type="button"
          className="ucp-wheel-step ucp-wheel-next"
          disabled={disabled || next === null}
          aria-label={`زيادة مدة ${courseTitle} إلى ${next ?? value} يوم`}
          onClick={() => step(1)}
        >
          {next !== null ? <bdi dir="ltr">{next}</bdi> : '·'}
        </button>
      </div>
    </div>
  );
}

interface CourseDatePickerProps {
  courseTitle: string;
  value: string;
  disabled?: boolean;
  onChange: (next: string) => void;
}

/** Compact per-course future date picker button placed beside the duration wheel. */
function CourseDatePicker({ courseTitle, value, disabled, onChange }: CourseDatePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const openPicker = () => {
    const el = inputRef.current;
    if (!el || disabled) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback for browsers or environments where showPicker is blocked.
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div className="ucp-date-picker">
      <span className="ucp-wheel-label">تاريخ التعيين</span>
      <div className="ucp-date-control">
        <button
          type="button"
          className={`ucp-date-btn${value ? ' has-value' : ''}`}
          disabled={disabled}
          title={
            value
              ? `تاريخ التعيين: ${formatNumericalDate(value)}`
              : 'اختر تاريخ تعيين مستقبلي (الافتراضي: اليوم)'
          }
          aria-label={`اختيار تاريخ التعيين لكورس ${courseTitle}`}
          onClick={openPicker}
        >
          <Icon name="calendar" />
          <span>{value ? <bdi dir="ltr">{formatNumericalDate(value)}</bdi> : 'اليوم'}</span>
        </button>
        {value && (
          <button
            type="button"
            className="ucp-date-clear"
            disabled={disabled}
            aria-label={`إعادة تاريخ التعيين إلى اليوم لكورس ${courseTitle}`}
            title="إعادة إلى تاريخ اليوم"
            onClick={() => onChange('')}
          >
            ×
          </button>
        )}
        <input
          ref={inputRef}
          className="ucp-date-native"
          type="date"
          dir="ltr"
          tabIndex={-1}
          min={tomorrowLocalDate()}
          value={value}
          disabled={disabled}
          aria-label={`تاريخ التعيين لكورس ${courseTitle}`}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
    </div>
  );
}

interface UserCoursesPanelProps {
  userId: string;
  userName: string;
  anchorEl: HTMLElement;
  onClose: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

/** Floating panel to inspect, filter, delete, and assign courses for one learner. */
export default function UserCoursesPanel({
  userId,
  userName,
  anchorEl,
  onClose,
  onNotify,
}: UserCoursesPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const [rows, setRows] = useState<AdminAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [deletingId, setDeletingId] = useState('');

  // Filters for assigned courses
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [deadlineFilter, setDeadlineFilter] = useState<DeadlineFilter>('ALL');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');

  // Assign-courses extension pane state
  const [assignOpen, setAssignOpen] = useState(false);
  const [catalog, setCatalog] = useState<CourseListItem[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [courseSearch, setCourseSearch] = useState('');
  const [durationByCourse, setDurationByCourse] = useState<Record<string, number>>({});
  const [startDateByCourse, setStartDateByCourse] = useState<Record<string, string>>({});
  const [assigningCourseId, setAssigningCourseId] = useState('');
  const [assignError, setAssignError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      const collected: AdminAssignment[] = [];
      let page = 1;
      for (;;) {
        const result = await api.listAssignments({ userId, page, pageSize: PAGE_SIZE });
        if (cancelled) return;
        collected.push(...result.assignments);
        if (
          collected.length >= result.meta.total ||
          result.assignments.length === 0 ||
          page >= result.meta.pageCount
        ) {
          break;
        }
        page += 1;
      }
      setRows(collected);
      setLoading(false);
    })().catch((err) => {
      if (cancelled) return;
      setError(err instanceof Error ? err.message : 'تعذّر تحميل كورسات هذا المستخدم.');
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, attempt]);

  // Load full course catalog lazily when the assign pane is opened.
  useEffect(() => {
    if (!assignOpen || catalogLoaded) return;
    let cancelled = false;
    setCatalogLoading(true);
    setCatalogError('');
    (async () => {
      const collected: CourseListItem[] = [];
      let page = 1;
      for (;;) {
        const result = await api.listCourses({ page, pageSize: PAGE_SIZE });
        if (cancelled) return;
        collected.push(...result.courses);
        if (
          collected.length >= result.meta.total ||
          result.courses.length === 0 ||
          page >= result.meta.pageCount
        ) {
          break;
        }
        page += 1;
      }
      setCatalog(collected);
      setCatalogLoaded(true);
      setCatalogLoading(false);
    })().catch((err) => {
      if (cancelled) return;
      setCatalogError(err instanceof Error ? err.message : 'تعذّر تحميل قائمة الكورسات المتاحة.');
      setCatalogLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [assignOpen, catalogLoaded, catalogAttempt]);

  const statusCounts = useMemo(() => {
    let completed = 0;
    let inProgress = 0;
    let notStarted = 0;
    for (const row of rows) {
      if (row.status === 'COMPLETED') completed += 1;
      else if (row.status === 'IN_PROGRESS') inProgress += 1;
      else notStarted += 1;
    }
    return {
      ALL: rows.length,
      COMPLETED: completed,
      IN_PROGRESS: inProgress,
      NOT_STARTED: notStarted,
    };
  }, [rows]);

  const deadlineCounts = useMemo(() => {
    const counts: Record<DeadlineFilter, number> = {
      ALL: rows.length,
      OVERDUE: 0,
      DUE_SOON: 0,
      ON_TRACK: 0,
      COMPLETED_LATE: 0,
    };
    for (const row of rows) {
      const bucket = getDeadlineInfo(row).bucket;
      if (bucket in counts) {
        counts[bucket as DeadlineFilter] += 1;
      }
    }
    return counts;
  }, [rows]);

  const hasActiveFilters =
    statusFilter !== 'ALL' || deadlineFilter !== 'ALL' || dueFrom !== '' || dueTo !== '';

  const filteredRows = useMemo(() => {
    return rows.filter((assignment) => {
      if (statusFilter !== 'ALL' && assignment.status !== statusFilter) return false;
      if (deadlineFilter !== 'ALL' && getDeadlineInfo(assignment).bucket !== deadlineFilter) {
        return false;
      }
      const dateKey = assignment.dueDate.slice(0, 10);
      if (dueFrom && dateKey < dueFrom) return false;
      if (dueTo && dateKey > dueTo) return false;
      return true;
    });
  }, [rows, statusFilter, deadlineFilter, dueFrom, dueTo]);

  const assignedCourseIds = useMemo(() => new Set(rows.map((row) => row.courseId)), [rows]);

  const unassignedCourses = useMemo(() => {
    const query = courseSearch.trim().toLowerCase();
    return catalog.filter((course) => {
      if (assignedCourseIds.has(course.id)) return false;
      if (!query) return true;
      return course.title.toLowerCase().includes(query);
    });
  }, [catalog, assignedCourseIds, courseSearch]);

  const clearFilters = () => {
    setStatusFilter('ALL');
    setDeadlineFilter('ALL');
    setDueFrom('');
    setDueTo('');
  };

  const handleDelete = async (assignment: AdminAssignment) => {
    if (deletingId) return;
    const confirmed = window.confirm(
      assignment.status === 'COMPLETED'
        ? `هل تريد إزالة \u2068${userName}\u2069 من كورس \u2068${assignment.course.title}\u2069؟\n\nسيؤدي ذلك إلى حذف المهمّة والتسليم وكل الإجابات. ستُحذف درجة هذا الكورس وسينخفض المعدل العام للمتدرّب. لا يمكن التراجع عن ذلك.`
        : `هل تريد إزالة \u2068${userName}\u2069 من كورس \u2068${assignment.course.title}\u2069؟\n\nسيؤدي ذلك إلى حذف المهمّة وكل ما قُدّم لها من تسليمات وإجابات. لا يمكن التراجع عن ذلك.`,
    );
    if (!confirmed) return;

    setDeletingId(assignment.id);
    setActionError('');
    try {
      await api.removeAssignment(assignment.id);
      setRows((current) => current.filter((item) => item.id !== assignment.id));
      notifyDataChanged();
      onNotify?.(`تم حذف كورس \u2068${assignment.course.title}\u2069 من \u2068${userName}\u2069.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذّر حذف الكورس.';
      setActionError(msg);
      onNotify?.(msg, 'error');
    } finally {
      setDeletingId('');
    }
  };

  const handleAssign = async (course: CourseListItem) => {
    if (assigningCourseId) return;
    const courseStartDate = startDateByCourse[course.id] ?? '';
    if (courseStartDate && !isFutureDateOnly(courseStartDate)) {
      setAssignError('يجب اختيار تاريخ مستقبلي، أو ترك الحقل فارغًا لاستخدام تاريخ اليوم.');
      return;
    }
    const durationDays = clampDays(durationByCourse[course.id] ?? course.defaultDurationDays);
    setAssigningCourseId(course.id);
    setAssignError('');
    try {
      const result = courseStartDate
        ? await api.assignCourse(userId, course.id, undefined, durationDays, courseStartDate)
        : await api.assignCourse(userId, course.id, undefined, durationDays);
      if (result?.assignment && result.assignment.course) {
        setRows((current) => sortAssignments([...current, result.assignment]));
      } else {
        setAttempt((n) => n + 1);
      }
      notifyDataChanged();
      onNotify?.(`تم تعيين كورس \u2068${course.title}\u2069 للمتدرّب \u2068${userName}\u2069.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذّر تعيين الكورس.';
      setAssignError(msg);
      onNotify?.(msg, 'error');
    } finally {
      setAssigningCourseId('');
    }
  };

  const reposition = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (!anchorEl.isConnected) {
      onClose();
      return;
    }
    const rect = anchorEl.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    // Fixed elements live in the layout viewport, whose origin an RTL classic
    // scrollbar shifts sideways; innerWidth/100vw overstate it by that width.
    const offsetX = panelRect.left - (parseFloat(panel.style.left) || 0);
    const offsetY = panelRect.top - (parseFloat(panel.style.top) || 0);
    const margin = 12;
    const gap = 8;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;

    let left: number;
    let top: number;
    // Above 980px the directory is in its desktop table layout; there the panel
    // is a centered floating card. At/below it (card layout) it stays anchored
    // to the row button so it remains tied to the learner on small screens.
    if (viewportWidth > 980) {
      left = (viewportWidth - width) / 2;
      top = (viewportHeight - height) / 2;
    } else {
      const anchorRight = rect.right - offsetX;
      const anchorTop = rect.top - offsetY;
      const anchorBottom = rect.bottom - offsetY;
      left = anchorRight - width;
      top = anchorBottom + gap;
      if (top + height > viewportHeight - margin) {
        const above = anchorTop - gap - height;
        if (above >= margin || anchorTop > viewportHeight - anchorBottom) top = above;
      }
    }
    left = Math.max(margin, Math.min(left, viewportWidth - width - margin));
    top = Math.max(margin, Math.min(top, viewportHeight - height - margin));

    setPos((current) =>
      current && current.top === top && current.left === left ? current : { top, left },
    );
  }, [anchorEl, onClose]);

  useLayoutEffect(() => {
    reposition();
  }, [reposition, loading, error, rows.length, filteredRows.length, assignOpen, unassignedCourses.length]);

  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reposition);
    };
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [reposition]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Focus must wait for the first position: a visibility:hidden panel refuses
  // focus in real browsers, and the mount-time effect runs before reposition.
  const positioned = pos !== null;
  useEffect(() => {
    if (!positioned) return;
    panelRef.current?.focus();
    return () => {
      if (anchorEl.isConnected) anchorEl.focus();
    };
  }, [positioned, anchorEl]);

  // A directory reload can replace the anchor row while the panel is open.
  useEffect(() => {
    if (!anchorEl.isConnected) onClose();
  });

  return (
    <>
      <div className="ucp-backdrop" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        className={`ucp-panel${assignOpen ? ' ucp-panel-expanded' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={`كورسات ${userName}`}
        tabIndex={-1}
        style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      >
        <div className="ucp-header">
          <span className="ucp-mark">
            <Icon name="book" />
          </span>
          <div className="ucp-heading">
            <span className="ucp-title">
              كورسات المتدرّب
              {!loading && !error && (
                <span className="ucp-count">
                  <bdi dir="ltr">{rows.length}</bdi>
                </span>
              )}
            </span>
            <strong className="ucp-name" dir="auto">{userName}</strong>
          </div>
          <div className="ucp-header-actions">
            <button
              type="button"
              className={`ucp-assign-toggle${assignOpen ? ' is-open' : ''}`}
              aria-expanded={assignOpen}
              onClick={() => {
                setAssignOpen((open) => !open);
                setAssignError('');
              }}
            >
              <Icon name={assignOpen ? 'close' : 'plus'} />
              <span>{assignOpen ? 'إغلاق التعيين' : 'تعيين كورسات'}</span>
            </button>
            <button type="button" className="icon-button ucp-close" aria-label="إغلاق" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
        </div>

        <div className={`ucp-body${assignOpen ? ' is-split' : ''}`}>
          <section className="ucp-assigned-pane" aria-label="الكورسات المسندة">
            {loading ? (
              <div className="requests-loading ucp-loading">جارٍ تحميل الكورسات…</div>
            ) : error ? (
              <div className="ucp-state" role="alert">
                <span className="empty-state-icon">
                  <Icon name="close" />
                </span>
                <strong>تعذّر تحميل الكورسات</strong>
                <p dir="auto">{error}</p>
                <button type="button" className="clear-filters-button" onClick={() => setAttempt((n) => n + 1)}>
                  إعادة المحاولة
                </button>
              </div>
            ) : rows.length === 0 ? (
              <div className="ucp-state">
                <span className="empty-state-icon">
                  <Icon name="sparkles" />
                </span>
                <strong>لا توجد كورسات مسندة</strong>
                <p>لم تُسند أي كورسات لهذا المستخدم بعد.</p>
                {!assignOpen && (
                  <button
                    type="button"
                    className="clear-filters-button"
                    onClick={() => setAssignOpen(true)}
                  >
                    تعيين كورسات الآن
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="ucp-filters">
                  <div className="ucp-summary" role="group" aria-label="تصفية حسب حالة الكورس">
                    <button
                      type="button"
                      className={`ucp-summary-item ucp-summary-all${statusFilter === 'ALL' ? ' is-selected' : ''}`}
                      aria-pressed={statusFilter === 'ALL'}
                      onClick={() => setStatusFilter('ALL')}
                    >
                      <bdi dir="ltr">{statusCounts.ALL}</bdi> الكل
                    </button>
                    <button
                      type="button"
                      className={`ucp-summary-item ucp-summary-completed${statusFilter === 'COMPLETED' ? ' is-selected' : ''}`}
                      aria-pressed={statusFilter === 'COMPLETED'}
                      onClick={() => setStatusFilter('COMPLETED')}
                    >
                      <bdi dir="ltr">{statusCounts.COMPLETED}</bdi> مكتملة
                    </button>
                    <button
                      type="button"
                      className={`ucp-summary-item ucp-summary-in-progress${statusFilter === 'IN_PROGRESS' ? ' is-selected' : ''}`}
                      aria-pressed={statusFilter === 'IN_PROGRESS'}
                      onClick={() => setStatusFilter('IN_PROGRESS')}
                    >
                      <bdi dir="ltr">{statusCounts.IN_PROGRESS}</bdi> قيد التنفيذ
                    </button>
                    <button
                      type="button"
                      className={`ucp-summary-item ucp-summary-not-started${statusFilter === 'NOT_STARTED' ? ' is-selected' : ''}`}
                      aria-pressed={statusFilter === 'NOT_STARTED'}
                      onClick={() => setStatusFilter('NOT_STARTED')}
                    >
                      <bdi dir="ltr">{statusCounts.NOT_STARTED}</bdi> لم تبدأ
                    </button>
                  </div>

                  <div className="ucp-deadline-filters">
                    <div className="ucp-deadline-chips" role="group" aria-label="تصفية حسب الموعد النهائي">
                      {DEADLINE_FILTERS.map((filter) => {
                        const selected = deadlineFilter === filter.value;
                        return (
                          <button
                            key={filter.value}
                            type="button"
                            className={`ucp-filter-chip${selected ? ' is-selected' : ''}`}
                            aria-pressed={selected}
                            onClick={() => setDeadlineFilter(filter.value)}
                          >
                            <span>{filter.label}</span>
                            <span className="ucp-chip-count">
                              <bdi dir="ltr">{deadlineCounts[filter.value]}</bdi>
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="ucp-date-range">
                      <label className="ucp-date-field">
                        <span>من</span>
                        <input
                          type="date"
                          aria-label="الموعد من تاريخ"
                          value={dueFrom}
                          onChange={(event) => setDueFrom(event.target.value)}
                        />
                      </label>
                      <label className="ucp-date-field">
                        <span>إلى</span>
                        <input
                          type="date"
                          aria-label="الموعد إلى تاريخ"
                          value={dueTo}
                          onChange={(event) => setDueTo(event.target.value)}
                        />
                      </label>
                      {hasActiveFilters && (
                        <button type="button" className="ucp-clear-btn" onClick={clearFilters}>
                          مسح الفلاتر
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {actionError && (
                  <div className="ucp-inline-error" role="alert">
                    <Icon name="close" />
                    <span>{actionError}</span>
                  </div>
                )}

                {hasActiveFilters && (
                  <div className="ucp-filter-status">
                    عرض <bdi dir="ltr">{filteredRows.length}</bdi> من <bdi dir="ltr">{rows.length}</bdi>
                  </div>
                )}

                {filteredRows.length === 0 ? (
                  <div className="ucp-state ucp-state-filtered">
                    <span className="empty-state-icon">
                      <Icon name="search" />
                    </span>
                    <strong>لا توجد كورسات تطابق التصفية</strong>
                    <p>جرّب تغيير حالة الكورس أو نطاق الموعد النهائي.</p>
                    <button type="button" className="clear-filters-button" onClick={clearFilters}>
                      مسح الفلاتر
                    </button>
                  </div>
                ) : (
                  <div className="ucp-list">
                    {filteredRows.map((assignment, index) => {
                      const visual = courseVisual(assignment.course.id);
                      const status = STATUS_META[assignment.status];
                      const deadline = getDeadlineInfo(assignment);
                      const isDeleting = deletingId === assignment.id;
                      return (
                        <article
                          key={assignment.id}
                          className="ucp-row"
                          style={{ animationDelay: `${Math.min(index, 8) * 24}ms` }}
                        >
                          <span className={`course-category-icon ucp-icon ${visual.tone}`}>
                            <Icon name={visual.icon} />
                          </span>
                          <div className="ucp-copy">
                            <strong className="ucp-course-title" dir="auto">{assignment.course.title}</strong>
                            <span className="ucp-meta">
                              <span className={`sp-status sp-status-${status.tone}`}>{status.label}</span>
                              <span className={`ucp-deadline ucp-deadline-${deadline.tone}`}>
                                <Icon name="calendar" />
                                <bdi dir="ltr">{deadline.date}</bdi>
                                {deadline.tag && <em className="ucp-deadline-tag">{deadline.tag}</em>}
                              </span>
                              {assignment.hidden && <em className="ucp-hidden-tag">مخفي</em>}
                            </span>
                          </div>
                          <div className="ucp-row-end">
                            <span className="ucp-score">
                              {assignment.status === 'COMPLETED' && typeof assignment.performanceRate === 'number' ? (
                                <span className="sp-performance-badge">
                                  <bdi dir="ltr">{assignment.performanceRate.toFixed(1)}%</bdi>
                                </span>
                              ) : (
                                <span className="sp-performance-pending">—</span>
                              )}
                            </span>
                            <button
                              type="button"
                              className={`ucp-delete-btn${isDeleting ? ' is-busy' : ''}`}
                              disabled={Boolean(deletingId)}
                              aria-label={`حذف كورس ${assignment.course.title}`}
                              title={
                                assignment.status === 'COMPLETED'
                                  ? `حذف ${assignment.course.title} — يُحذف التسليم والإجابات والدرجة`
                                  : `حذف ${assignment.course.title} — يُحذف التسليم والإجابات`
                              }
                              onClick={() => void handleDelete(assignment)}
                            >
                              <Icon name="trash" />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                <div className="ucp-foot">
                  <Icon name="award" />
                  <span>تظهر الدرجة بعد إكمال الكورس، وتُحتسب من سرعة الإنجاز وإجابات الأسئلة.</span>
                </div>
              </>
            )}
          </section>

          {assignOpen && (
            <section className="ucp-assign-pane" aria-label="تعيين كورسات غير مسندة">
              <div className="ucp-assign-head">
                <div className="ucp-assign-title-row">
                  <strong>الكورسات غير المسندة</strong>
                  {!catalogLoading && !catalogError && (
                    <span className="ucp-count">
                      <bdi dir="ltr">{unassignedCourses.length}</bdi>
                    </span>
                  )}
                </div>
                <label className="ucp-assign-search">
                  <Icon name="search" />
                  <input
                    type="search"
                    dir="auto"
                    placeholder="ابحث عن كورس لتعيينه…"
                    aria-label="ابحث في الكورسات غير المسندة"
                    value={courseSearch}
                    onChange={(event) => setCourseSearch(event.target.value)}
                  />
                </label>
              </div>

              {assignError && (
                <div className="ucp-inline-error" role="alert">
                  <Icon name="close" />
                  <span>{assignError}</span>
                </div>
              )}

              {catalogLoading ? (
                <div className="requests-loading ucp-loading">جارٍ تحميل الكورسات المتاحة…</div>
              ) : catalogError ? (
                <div className="ucp-state" role="alert">
                  <span className="empty-state-icon">
                    <Icon name="close" />
                  </span>
                  <strong>تعذّر تحميل الكورسات المتاحة</strong>
                  <p dir="auto">{catalogError}</p>
                  <button
                    type="button"
                    className="clear-filters-button"
                    onClick={() => {
                      setCatalogLoaded(false);
                      setCatalogAttempt((n) => n + 1);
                    }}
                  >
                    إعادة المحاولة
                  </button>
                </div>
              ) : unassignedCourses.length === 0 ? (
                <div className="ucp-state">
                  <span className="empty-state-icon">
                    <Icon name="sparkles" />
                  </span>
                  <strong>
                    {courseSearch.trim() ? 'لا توجد نتائج مطابقة' : 'كل الكورسات مسندة بالفعل'}
                  </strong>
                  <p>
                    {courseSearch.trim()
                      ? 'جرّب كلمة بحث مختلفة.'
                      : 'هذا المتدرّب مسند إليه جميع الكورسات المتاحة.'}
                  </p>
                </div>
              ) : (
                <div className="ucp-assign-list">
                  {unassignedCourses.map((course) => {
                    const visual = courseVisual(course.id);
                    const daysValue = clampDays(
                      durationByCourse[course.id] ?? course.defaultDurationDays,
                    );
                    const isAssigning = assigningCourseId === course.id;
                    return (
                      <article key={course.id} className="ucp-assign-row">
                        <span className={`course-category-icon ucp-icon ${visual.tone}`}>
                          <Icon name={visual.icon} />
                        </span>
                        <div className="ucp-assign-copy">
                          <strong className="ucp-course-title" dir="auto">{course.title}</strong>
                          <span className="ucp-assign-sub">
                            <span>الافتراضي: <bdi dir="ltr">{course.defaultDurationDays}</bdi> يوم</span>
                            {course.status !== 'PUBLISHED' && (
                              <em className="ucp-hidden-tag">{COURSE_STATUS_LABEL[course.status]}</em>
                            )}
                          </span>
                        </div>
                        <DaysWheel
                          courseTitle={course.title}
                          value={daysValue}
                          disabled={Boolean(assigningCourseId)}
                          onChange={(nextDays) =>
                            setDurationByCourse((prev) => ({ ...prev, [course.id]: nextDays }))
                          }
                        />
                        <CourseDatePicker
                          courseTitle={course.title}
                          value={startDateByCourse[course.id] ?? ''}
                          disabled={Boolean(assigningCourseId)}
                          onChange={(nextDate) => {
                            setStartDateByCourse((prev) => ({ ...prev, [course.id]: nextDate }));
                            setAssignError('');
                          }}
                        />
                        <button
                          type="button"
                          className="ucp-assign-btn"
                          disabled={Boolean(assigningCourseId)}
                          aria-label={`تعيين كورس ${course.title}`}
                          onClick={() => void handleAssign(course)}
                        >
                          <Icon name="plus" />
                          <span>{isAssigning ? 'جارٍ…' : 'تعيين'}</span>
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
