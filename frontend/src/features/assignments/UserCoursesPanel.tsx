import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { api } from '../../services/api/client';
import { Icon } from '../../components/ui/Icons';
import type { AdminAssignment, AssignmentStatus } from '../../types';

const PAGE_SIZE = 100;

const STATUS_META: Record<AssignmentStatus, { label: string; tone: string }> = {
  NOT_STARTED: { label: 'لم تبدأ', tone: 'not-started' },
  IN_PROGRESS: { label: 'قيد التنفيذ', tone: 'in-progress' },
  COMPLETED: { label: 'مكتملة', tone: 'completed' },
};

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

interface UserCoursesPanelProps {
  userId: string;
  userName: string;
  anchorEl: HTMLElement;
  onClose: () => void;
}

/** Floating read-only peek at one learner's courses, anchored under the row's button. */
export default function UserCoursesPanel({ userId, userName, anchorEl, onClose }: UserCoursesPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const [rows, setRows] = useState<AdminAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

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
  }, [reposition, loading, error, rows.length]);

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

  const completed = rows.filter((row) => row.status === 'COMPLETED').length;
  const inProgress = rows.filter((row) => row.status === 'IN_PROGRESS').length;
  const notStarted = rows.filter((row) => row.status === 'NOT_STARTED').length;

  return (
    <>
      <div className="ucp-backdrop" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        className="ucp-panel"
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
              {!loading && !error && <span className="ucp-count"><bdi dir="ltr">{rows.length}</bdi></span>}
            </span>
            <strong className="ucp-name" dir="auto">{userName}</strong>
          </div>
          <button type="button" className="icon-button ucp-close" aria-label="إغلاق" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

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
          </div>
        ) : (
          <>
            <div className="ucp-summary" aria-label="ملخص حالات الكورسات">
              <span className="ucp-summary-item ucp-summary-completed">
                <bdi dir="ltr">{completed}</bdi> مكتملة
              </span>
              <span className="ucp-summary-item ucp-summary-in-progress">
                <bdi dir="ltr">{inProgress}</bdi> قيد التنفيذ
              </span>
              <span className="ucp-summary-item ucp-summary-not-started">
                <bdi dir="ltr">{notStarted}</bdi> لم تبدأ
              </span>
            </div>

            <div className="ucp-list">
              {rows.map((assignment, index) => {
                const visual = courseVisual(assignment.course.id);
                const status = STATUS_META[assignment.status];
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
                        {assignment.hidden && <em className="ucp-hidden-tag">مخفي</em>}
                      </span>
                    </div>
                    <span className="ucp-score">
                      {assignment.status === 'COMPLETED' && typeof assignment.performanceRate === 'number' ? (
                        <span className="sp-performance-badge">
                          <bdi dir="ltr">{assignment.performanceRate.toFixed(1)}%</bdi>
                        </span>
                      ) : (
                        <span className="sp-performance-pending">—</span>
                      )}
                    </span>
                  </article>
                );
              })}
            </div>

            <div className="ucp-foot">
              <Icon name="award" />
              <span>تظهر الدرجة بعد إكمال الكورس، وتُحتسب من سرعة الإنجاز وإجابات الأسئلة.</span>
            </div>
          </>
        )}
      </div>
    </>
  );
}