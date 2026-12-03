import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../contexts/AuthContext';
import WhatsAppButton from '../components/ui/WhatsAppButton';
import ReviewDialog, { initials } from '../features/submissions/ReviewDialog';
import { notifyDataChanged } from '../lib/events';
import type { AnalyticsOverview, AttentionKind, AttentionRow, LowPerformer } from '../types';

const MAX_SCORE = 10000;
const THRESHOLDS = [40, 50, 60, 70];
const DEFAULT_THRESHOLD = 50;
const ALL_BRANCHES = '';
const ALL_COURSES = '';
const AVATAR_TONES = ['avatar-peach', 'avatar-sage', 'avatar-rose'];

type AttentionKindFilter = 'ALL' | AttentionKind;
type AttentionSort = 'date_asc' | 'date_desc' | 'student' | 'course';
type LowSort = 'rate_asc' | 'rate_desc' | 'date_desc' | 'student';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Normalizes either YYYY-MM-DD or an ISO timestamp to local YYYY-MM-DD. */
function toDateKey(value: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (DATE_ONLY_PATTERN.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())}`;
}

/** Formats dates numerically as DD/MM/YYYY (e.g. 20/11/2026). */
function formatNumericalDate(value: string | null): string {
  const key = toDateKey(value);
  if (!key) return '—';
  const [year, month, day] = key.split('-');
  return `${day}/${month}/${year}`;
}

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

function isInCurrentMonth(value: string | null): boolean {
  const key = toDateKey(value);
  return key.length >= 7 && key.slice(0, 7) === currentMonthKey();
}

function attentionDateKey(entry: AttentionRow): string {
  return toDateKey(entry.kind === 'LATE' && entry.completedAt ? entry.completedAt : entry.dueDate);
}

function lowDateKey(entry: LowPerformer): string {
  return toDateKey(entry.completedAt ?? entry.dueDate);
}

interface AttentionGroup {
  userId: string;
  name: string;
  phone: string;
  branchName: string;
  overdueCount: number;
  lateCount: number;
  items: AttentionRow[];
}

interface LowGroup {
  userId: string;
  name: string;
  branchName: string;
  lowestRate: number;
  items: LowPerformer[];
}

export default function Analytics() {
  const { user } = useAuth();
  const { show, toastNode } = useToast();
  const isAdmin = user?.role === 'ADMIN';

  const leaderboardSectionRef = useRef<HTMLElement>(null);
  const attentionSectionRef = useRef<HTMLElement>(null);
  const lowSectionRef = useRef<HTMLElement>(null);

  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [branchId, setBranchId] = useState(ALL_BRANCHES);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reviewId, setReviewId] = useState('');
  const [redoingId, setRedoingId] = useState('');

  // Leaderboard search
  const [boardSearch, setBoardSearch] = useState('');

  // Attention ("متأخر أو تجاوز الموعد") filters & grouping
  const [attKind, setAttKind] = useState<AttentionKindFilter>('ALL');
  const [attThisMonth, setAttThisMonth] = useState(false);
  const [attSearch, setAttSearch] = useState('');
  const [attCourse, setAttCourse] = useState(ALL_COURSES);
  const [attFrom, setAttFrom] = useState('');
  const [attTo, setAttTo] = useState('');
  const [attSort, setAttSort] = useState<AttentionSort>('date_asc');
  const [attGrouped, setAttGrouped] = useState(false);
  const [attOpenGroups, setAttOpenGroups] = useState<Record<string, boolean>>({});

  // Low performers ("أقل من الحد المحدّد") filters & grouping
  const [lowThisMonth, setLowThisMonth] = useState(false);
  const [lowReviewableOnly, setLowReviewableOnly] = useState(false);
  const [lowSearch, setLowSearch] = useState('');
  const [lowCourse, setLowCourse] = useState(ALL_COURSES);
  const [lowSort, setLowSort] = useState<LowSort>('rate_asc');
  const [lowGrouped, setLowGrouped] = useState(false);
  const [lowOpenGroups, setLowOpenGroups] = useState<Record<string, boolean>>({});

  const loadOverview = useCallback(async (lowThreshold: number, branch: string) => {
    setLoading(true);
    try {
      setOverview(await api.getAnalyticsOverview(lowThreshold, branch || undefined));
      setError('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذّر تحميل الإحصائيات.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview(threshold, branchId);
  }, [loadOverview, threshold, branchId]);

  const closeReview = useCallback(() => setReviewId(''), []);

  const handleReviewed = useCallback(() => {
    notifyDataChanged();
    setReviewId('');
    void loadOverview(threshold, branchId);
  }, [loadOverview, threshold, branchId]);

  const handleRedo = async (row: LowPerformer) => {
    if (!row.submissionId) return;
    if (
      !confirm(
        `سيؤدي هذا إلى حذف التسليم وإعادة تعيين المهمّة للمتدرّب \u2068${row.name}\u2069. هل تريد المتابعة؟`,
      )
    ) {
      return;
    }

    setRedoingId(row.assignmentId);
    try {
      await api.redoSubmission(row.submissionId);
      show('تم حذف التسليم وإعادة تعيين المهمّة لإعادتها.');
      notifyDataChanged();
      void loadOverview(threshold, branchId);
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر تنفيذ الإعادة.', 'error');
    } finally {
      setRedoingId('');
    }
  };

  const scrollToSection = (ref: React.RefObject<HTMLElement | null>) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const leaderboard = overview?.leaderboard ?? [];
  const lateOrOverdue = overview?.attention.lateOrOverdue ?? [];
  const lowPerformers = overview?.attention.lowPerformers ?? [];
  const branches = overview?.branches ?? [];
  const top = leaderboard[0] ?? null;
  const rankedBranches = branches.filter((branch) => branch.averageScore !== null);
  const branchOptions = [...branches].sort((a, b) => a.branchName.localeCompare(b.branchName));

  // An admin's filter is their own choice; a manager's is whatever the payload came back scoped to.
  const activeBranch = branches.find(
    (branch) => branch.branchId === (isAdmin ? branchId : overview?.branchId),
  ) ?? null;
  const scopeNote = !isAdmin
    ? <>البيانات خاصة بفرعك: <bdi dir="auto">{activeBranch?.branchName ?? '—'}</bdi>.</>
    : activeBranch
      ? <>البيانات المعروضة للفرع: <bdi dir="auto">{activeBranch.branchName}</bdi>.</>
      : 'تُعرض بيانات جميع الفروع.';

  /* Leaderboard filtering -------------------------------------------------- */
  const filteredLeaderboard = useMemo(() => {
    const query = boardSearch.trim().toLowerCase();
    if (!query) return leaderboard;
    return leaderboard.filter(
      (entry) =>
        entry.name.toLowerCase().includes(query) ||
        entry.branchName.toLowerCase().includes(query),
    );
  }, [leaderboard, boardSearch]);

  /* Attention ("متأخر أو تجاوز الموعد") derived data ---------------------- */
  const attCourseOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of lateOrOverdue) {
      map.set(row.courseId, row.courseTitle);
    }
    return [...map.entries()]
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [lateOrOverdue]);

  const attCounts = useMemo(() => {
    let overdue = 0;
    let late = 0;
    let thisMonth = 0;
    for (const row of lateOrOverdue) {
      if (row.kind === 'OVERDUE') overdue += 1;
      else late += 1;
      if (isInCurrentMonth(attentionDateKey(row))) thisMonth += 1;
    }
    return { all: lateOrOverdue.length, overdue, late, thisMonth };
  }, [lateOrOverdue]);

  const hasAttFilters =
    attKind !== 'ALL' ||
    attThisMonth ||
    attSearch.trim() !== '' ||
    attCourse !== ALL_COURSES ||
    attFrom !== '' ||
    attTo !== '';

  const clearAttFilters = () => {
    setAttKind('ALL');
    setAttThisMonth(false);
    setAttSearch('');
    setAttCourse(ALL_COURSES);
    setAttFrom('');
    setAttTo('');
  };

  const filteredAttention = useMemo(() => {
    const query = attSearch.trim().toLowerCase();
    const list = lateOrOverdue.filter((entry) => {
      if (attKind !== 'ALL' && entry.kind !== attKind) return false;
      const dateKey = attentionDateKey(entry);
      if (attThisMonth && !isInCurrentMonth(dateKey)) return false;
      if (attCourse && entry.courseId !== attCourse) return false;
      if (attFrom && (!dateKey || dateKey < attFrom)) return false;
      if (attTo && (!dateKey || dateKey > attTo)) return false;
      if (query) {
        const match =
          entry.name.toLowerCase().includes(query) ||
          entry.phone.toLowerCase().includes(query) ||
          entry.courseTitle.toLowerCase().includes(query) ||
          entry.branchName.toLowerCase().includes(query);
        if (!match) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (attSort === 'date_asc') {
        return attentionDateKey(a).localeCompare(attentionDateKey(b)) || a.name.localeCompare(b.name);
      }
      if (attSort === 'date_desc') {
        return attentionDateKey(b).localeCompare(attentionDateKey(a)) || a.name.localeCompare(b.name);
      }
      if (attSort === 'student') {
        return a.name.localeCompare(b.name) || attentionDateKey(a).localeCompare(attentionDateKey(b));
      }
      return a.courseTitle.localeCompare(b.courseTitle) || a.name.localeCompare(b.name);
    });
  }, [lateOrOverdue, attKind, attThisMonth, attCourse, attFrom, attTo, attSearch, attSort]);

  const attentionGroups = useMemo<AttentionGroup[]>(() => {
    const map = new Map<string, AttentionGroup>();
    for (const row of filteredAttention) {
      let group = map.get(row.userId);
      if (!group) {
        group = {
          userId: row.userId,
          name: row.name,
          phone: row.phone,
          branchName: row.branchName,
          overdueCount: 0,
          lateCount: 0,
          items: [],
        };
        map.set(row.userId, group);
      }
      if (row.kind === 'OVERDUE') group.overdueCount += 1;
      else group.lateCount += 1;
      group.items.push(row);
    }
    return [...map.values()].sort(
      (a, b) => b.overdueCount - a.overdueCount || b.items.length - a.items.length || a.name.localeCompare(b.name),
    );
  }, [filteredAttention]);

  const allAttGroupsExpanded =
    attentionGroups.length > 0 && attentionGroups.every((group) => Boolean(attOpenGroups[group.userId]));

  const toggleAllAttGroups = () => {
    if (allAttGroupsExpanded) {
      setAttOpenGroups({});
    } else {
      const next: Record<string, boolean> = {};
      for (const group of attentionGroups) next[group.userId] = true;
      setAttOpenGroups(next);
    }
  };

  /* Low performers ("أقل من الحد المحدّد") derived data ------------------- */
  const lowCourseOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of lowPerformers) {
      map.set(row.courseId, row.courseTitle);
    }
    return [...map.entries()]
      .map(([id, title]) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [lowPerformers]);

  const lowCounts = useMemo(() => {
    let thisMonth = 0;
    let reviewable = 0;
    for (const row of lowPerformers) {
      if (isInCurrentMonth(lowDateKey(row))) thisMonth += 1;
      if (row.submissionId) reviewable += 1;
    }
    return { all: lowPerformers.length, thisMonth, reviewable };
  }, [lowPerformers]);

  const hasLowFilters =
    lowThisMonth || lowReviewableOnly || lowSearch.trim() !== '' || lowCourse !== ALL_COURSES;

  const clearLowFilters = () => {
    setLowThisMonth(false);
    setLowReviewableOnly(false);
    setLowSearch('');
    setLowCourse(ALL_COURSES);
  };

  const filteredLow = useMemo(() => {
    const query = lowSearch.trim().toLowerCase();
    const list = lowPerformers.filter((entry) => {
      if (lowThisMonth && !isInCurrentMonth(lowDateKey(entry))) return false;
      if (lowReviewableOnly && !entry.submissionId) return false;
      if (lowCourse && entry.courseId !== lowCourse) return false;
      if (query) {
        const match =
          entry.name.toLowerCase().includes(query) ||
          entry.courseTitle.toLowerCase().includes(query) ||
          entry.branchName.toLowerCase().includes(query);
        if (!match) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (lowSort === 'rate_asc') return a.performanceRate - b.performanceRate || a.name.localeCompare(b.name);
      if (lowSort === 'rate_desc') return b.performanceRate - a.performanceRate || a.name.localeCompare(b.name);
      if (lowSort === 'date_desc') return lowDateKey(b).localeCompare(lowDateKey(a)) || a.performanceRate - b.performanceRate;
      return a.name.localeCompare(b.name) || a.performanceRate - b.performanceRate;
    });
  }, [lowPerformers, lowThisMonth, lowReviewableOnly, lowCourse, lowSearch, lowSort]);

  const lowGroups = useMemo<LowGroup[]>(() => {
    const map = new Map<string, LowGroup>();
    for (const row of filteredLow) {
      let group = map.get(row.userId);
      if (!group) {
        group = {
          userId: row.userId,
          name: row.name,
          branchName: row.branchName,
          lowestRate: row.performanceRate,
          items: [],
        };
        map.set(row.userId, group);
      }
      group.lowestRate = Math.min(group.lowestRate, row.performanceRate);
      group.items.push(row);
    }
    return [...map.values()].sort(
      (a, b) => b.items.length - a.items.length || a.lowestRate - b.lowestRate || a.name.localeCompare(b.name),
    );
  }, [filteredLow]);

  const allLowGroupsExpanded =
    lowGroups.length > 0 && lowGroups.every((group) => Boolean(lowOpenGroups[group.userId]));

  const toggleAllLowGroups = () => {
    if (allLowGroupsExpanded) {
      setLowOpenGroups({});
    } else {
      const next: Record<string, boolean> = {};
      for (const group of lowGroups) next[group.userId] = true;
      setLowOpenGroups(next);
    }
  };

  return (
    <>
      <section className="course-hero" aria-labelledby="analyticsTitle">
        <div className="course-hero-copy">
          <div className="course-breadcrumb">
            <Link to={isAdmin ? '/dashboard' : '/me'}>{isAdmin ? 'لوحة التحكم' : 'تعلّمي'}</Link>
            <Icon name="chevron" />
            <span>{isAdmin ? 'الإحصائيات' : 'إحصائيات الفرع'}</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> تحليل معدل الأداء
          </div>
          <h1 id="analyticsTitle">
            {isAdmin ? 'الإحصائيات' : 'إحصائيات الفرع'}
            <span className="title-period">.</span>
          </h1>
          <p>
            {isAdmin
              ? 'تعرّف على المتفوّقين ومن يحتاجون إلى الدعم، واطّلع على معدل الأداء لكل فرع.'
              : 'تعرّف على المتفوّقين ومن يحتاجون إلى الدعم في فرعك.'}
          </p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="sparkles" />
            </span>
            {scopeNote}
          </div>
        </div>
        <div className="course-illustration" aria-hidden="true">
          <svg viewBox="0 0 370 190" role="img">
            <defs>
              <linearGradient id="analyticsBar" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#FFA45E" />
                <stop offset="1" stopColor="#E97832" />
              </linearGradient>
              <linearGradient id="analyticsLeaf" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#86A57A" />
                <stop offset="1" stopColor="#477451" />
              </linearGradient>
            </defs>
            <circle cx="228" cy="96" r="82" fill="#F9EFE4" />
            <circle cx="292" cy="118" r="60" fill="#E8F0E2" />
            <path d="M40 152h290" stroke="#D8C7B4" strokeWidth="3" strokeLinecap="round" />
            <rect x="62" y="104" width="34" height="48" rx="9" fill="#DDE8D8" />
            <rect x="112" y="78" width="34" height="74" rx="9" fill="url(#analyticsLeaf)" />
            <rect x="162" y="56" width="34" height="96" rx="9" fill="#B9CDAF" />
            <rect x="212" y="34" width="34" height="118" rx="9" fill="url(#analyticsBar)" />
            <path d="M74 92c26-34 62-52 108-56" stroke="#E97832" strokeWidth="3" strokeLinecap="round" fill="none" strokeDasharray="5 7" />
            <circle cx="188" cy="34" r="6" fill="#E97832" />
            <path d="M272 118c14-30 34-44 58-46-6 27-24 42-58 46Z" fill="#62875E" />
            <circle cx="46" cy="52" r="4" fill="#D7AC7E" />
            <circle cx="322" cy="46" r="5" fill="#E97832" opacity=".6" />
          </svg>
        </div>
      </section>

      {error && (
        <div className="dashboard-error" role="alert">
          <Icon name="close" />
          <span>{error}</span>
        </div>
      )}

      <section className="an-controls" aria-label="تصفية الإحصائيات">
        {isAdmin ? (
          <label className="an-branch-filter">
            <span>الفرع</span>
            <select
              value={branchId}
              onChange={(event) => {
                setBranchId(event.target.value);
                setAttCourse(ALL_COURSES);
                setLowCourse(ALL_COURSES);
              }}
            >
              <option value={ALL_BRANCHES}>كل الفروع</option>
              {branchOptions.map((branch) => (
                <option key={branch.branchId} value={branch.branchId} dir="auto">
                  {branch.branchName}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="an-branch-filter">
            <span>الفرع</span>
            <span className="an-branch-locked"><bdi dir="auto">{activeBranch?.branchName ?? '—'}</bdi></span>
          </div>
        )}
        <span className="an-controls-note">
          {loading && overview ? 'جارٍ التحديث…' : 'تُحدّث الدرجات عند إكمال الكورسات.'}
        </span>
      </section>

      <section className="stats-grid" aria-label="ملخّص الإحصائيات">
        <button
          type="button"
          className="stat-card stat-sage an-stat-jump"
          onClick={() => scrollToSection(leaderboardSectionRef)}
        >
          <span className="stat-icon icon-soft-green">
            <Icon name="users" />
          </span>
          <span className="stat-copy">
            <strong className="stat-number">{loading && !overview ? '—' : leaderboard.length}</strong>
            <span className="stat-label">المتدرّبون في الترتيب</span>
            <span className="stat-note">
              {activeBranch ? <>في <bdi dir="auto">{activeBranch.branchName}</bdi></> : 'كل من كُلّف بكورسات'}
            </span>
          </span>
        </button>
        <div className="stat-card stat-orange">
          <span className="stat-icon icon-orange">
            <Icon name="award" />
          </span>
          <span className="stat-copy">
            <strong className="stat-number">{top ? top.score.toLocaleString('ar-EG-u-nu-latn') : '—'}</strong>
            <span className="stat-label">أعلى درجة</span>
            <span className="stat-note note-orange">
              <Icon name="user" />
              {top ? <bdi dir="auto">{top.name}</bdi> : 'لا توجد درجات بعد'}
            </span>
          </span>
        </div>
        <button
          type="button"
          className="stat-card stat-cream an-stat-jump"
          onClick={() => scrollToSection(attentionSectionRef)}
        >
          <span className="stat-icon icon-brown">
            <Icon name="clock" />
          </span>
          <span className="stat-copy">
            <strong className="stat-number">{lateOrOverdue.length}</strong>
            <span className="stat-label">تحتاج إلى متابعة</span>
            <span className="stat-note">
              كورسات متأخرة أو تجاوزت الموعد
            </span>
          </span>
        </button>
        <button
          type="button"
          className="stat-card stat-green an-stat-jump"
          onClick={() => scrollToSection(lowSectionRef)}
        >
          <span className="stat-icon icon-green">
            <Icon name="activity" />
          </span>
          <span className="stat-copy">
            <strong className="stat-number">{lowPerformers.length}</strong>
            <span className="stat-label">أقل من <bdi dir="ltr">{threshold}%</bdi></span>
            <span className="stat-note note-green">
              كورسات دون الحد المحدّد
            </span>
          </span>
        </button>
      </section>

      {/* Leaderboard ------------------------------------------------------- */}
      <section ref={leaderboardSectionRef} className="requests-panel an-panel" aria-labelledby="leaderboardTitle">
        <div className="requests-header">
          <div className="requests-heading-left">
            <span className="requests-title-icon">
              <Icon name="award" />
            </span>
            <div>
              <div className="section-kicker">قائمة المتصدّرين</div>
              <h2 id="leaderboardTitle">أفضل المتدرّبين</h2>
              <p>الترتيب حسب درجة معدل الأداء، من أصل {MAX_SCORE.toLocaleString('ar-EG-u-nu-latn')}.</p>
            </div>
          </div>
          <span className="an-header-note">
            {boardSearch.trim()
              ? `عرض ${filteredLeaderboard.length} من ${leaderboard.length}`
              : `عدد المتدرّبين في الترتيب: ${leaderboard.length}`}
          </span>
        </div>

        {leaderboard.length > 0 && (
          <div className="an-toolbar">
            <label className="an-search">
              <Icon name="search" />
              <input
                type="search"
                dir="auto"
                placeholder="ابحث باسم المتدرّب أو الفرع…"
                aria-label="بحث في قائمة أفضل المتدرّبين"
                value={boardSearch}
                onChange={(event) => setBoardSearch(event.target.value)}
              />
            </label>
            {boardSearch.trim() && (
              <button type="button" className="an-clear-btn" onClick={() => setBoardSearch('')}>
                مسح البحث
              </button>
            )}
          </div>
        )}

        {loading && !overview ? (
          <div className="requests-loading">جارٍ تحميل قائمة المتصدّرين…</div>
        ) : leaderboard.length > 0 ? (
          filteredLeaderboard.length > 0 ? (
            <div className="an-scroll-box">
              <div className="an-list">
                <div className={`an-board-head an-sticky-head${isAdmin ? '' : ' is-scoped'}`} aria-hidden="true">
                  <span>الترتيب</span>
                  <span>المتدرّب</span>
                  {isAdmin && <span className="an-num">الفرع</span>}
                  <span className="an-num">مكتملة</span>
                  <span className="an-num">النسبة</span>
                  <span className="an-num">الدرجة</span>
                </div>
                {filteredLeaderboard.map((entry, index) => (
                  <article
                    className={`an-board-row${isAdmin ? '' : ' is-scoped'}`}
                    key={entry.userId}
                  >
                    <span
                      className={`an-rank${entry.rank <= 3 ? ` an-rank-${entry.rank}` : ''}`}
                    >
                      {entry.rank}
                    </span>
                    <div className="an-person">
                      <span className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                        <bdi dir="auto">{initials(entry.name)}</bdi>
                      </span>
                      <div className="an-person-copy">
                        <Link className="an-profile-link" to={`/users/${entry.userId}/profile`}>
                          <bdi dir="auto">{entry.name}</bdi>
                        </Link>
                        <span><bdi dir="auto">{entry.branchName}</bdi></span>
                      </div>
                    </div>
                    {isAdmin && (
                      <span className="an-cell an-num">
                        الترتيب: {entry.branchRank} من {entry.branchTotal}
                      </span>
                    )}
                    <span className="an-cell an-num">
                      <bdi dir="ltr">{entry.coursesCompleted}/{entry.totalCoursesAssigned}</bdi>
                    </span>
                    <span className="an-cell an-num"><bdi dir="ltr">{entry.completionRate}%</bdi></span>
                    <span className="an-score an-num">
                      <bdi dir="ltr">{entry.score.toLocaleString('ar-EG-u-nu-latn')}
                      <small>/{MAX_SCORE.toLocaleString('ar-EG-u-nu-latn')}</small></bdi>
                    </span>
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <div className="empty-requests">
              <span className="empty-icon">
                <Icon name="search" />
              </span>
              <strong>لا توجد نتائج مطابقة</strong>
              <p>جرّب البحث باسم متدرّب أو فرع آخر.</p>
            </div>
          )
        ) : (
          <div className="empty-requests">
            <span className="empty-icon">
              <Icon name="award" />
            </span>
            <strong>لا توجد درجات بعد</strong>
            <p>تظهر قائمة المتصدّرين عندما يبدأ المتدرّبون بإكمال الكورسات.</p>
          </div>
        )}
      </section>

      {/* Attention: Late or Overdue (Full-width Option A) ------------------ */}
      <section ref={attentionSectionRef} className="requests-panel an-panel" aria-labelledby="attentionTitle">
        <div className="requests-header">
          <div className="requests-heading-left">
            <span className="requests-title-icon an-icon-warm">
              <Icon name="clock" />
            </span>
            <div>
              <div className="section-kicker">تحتاج إلى متابعة</div>
              <h2 id="attentionTitle">متأخر أو تجاوز الموعد</h2>
              <p>جميع الكورسات التي تجاوزت الموعد النهائي أو اكتملت متأخرة مع إمكانية التصفية والتجميع حسب المتدرّب.</p>
            </div>
          </div>
          <span className="an-header-note">
            {attGrouped
              ? `${attentionGroups.length} متدرّب · ${filteredAttention.length} من ${lateOrOverdue.length} كورس`
              : `عرض ${filteredAttention.length} من ${lateOrOverdue.length} كورس`}
          </span>
        </div>

        {lateOrOverdue.length > 0 && (
          <div className="an-toolbar an-toolbar-stack">
            <div className="an-toolbar-row">
              <div className="an-chips" role="group" aria-label="تصفية حسب حالة التأخير">
                <button
                  type="button"
                  className={`filter-chip${attKind === 'ALL' ? ' is-selected' : ''}`}
                  aria-pressed={attKind === 'ALL'}
                  onClick={() => setAttKind('ALL')}
                >
                  الكل <span>{attCounts.all}</span>
                </button>
                <button
                  type="button"
                  className={`filter-chip${attKind === 'OVERDUE' ? ' is-selected' : ''}`}
                  aria-pressed={attKind === 'OVERDUE'}
                  onClick={() => setAttKind('OVERDUE')}
                >
                  تجاوز الموعد <span>{attCounts.overdue}</span>
                </button>
                <button
                  type="button"
                  className={`filter-chip${attKind === 'LATE' ? ' is-selected' : ''}`}
                  aria-pressed={attKind === 'LATE'}
                  onClick={() => setAttKind('LATE')}
                >
                  أُنجز متأخرًا <span>{attCounts.late}</span>
                </button>
                <button
                  type="button"
                  className={`filter-chip an-month-chip${attThisMonth ? ' is-selected' : ''}`}
                  aria-pressed={attThisMonth}
                  onClick={() => setAttThisMonth((current) => !current)}
                >
                  <Icon name="calendar" />
                  هذا الشهر <span>{attCounts.thisMonth}</span>
                </button>
              </div>

              <div className="an-toolbar-end">
                <button
                  type="button"
                  className={`an-group-toggle${attGrouped ? ' is-active' : ''}`}
                  aria-pressed={attGrouped}
                  onClick={() => setAttGrouped((current) => !current)}
                >
                  <Icon name="users" />
                  <span>تجميع حسب المتدرّب</span>
                </button>
                {attGrouped && attentionGroups.length > 0 && (
                  <button
                    type="button"
                    className="an-clear-btn"
                    onClick={toggleAllAttGroups}
                  >
                    {allAttGroupsExpanded ? 'طي الكل' : 'توسيع الكل'}
                  </button>
                )}
              </div>
            </div>

            <div className="an-toolbar-row">
              <label className="an-search">
                <Icon name="search" />
                <input
                  type="search"
                  dir="auto"
                  placeholder="ابحث بالمتدرّب أو رقم الهاتف أو الكورس…"
                  aria-label="بحث في قائمة متأخر أو تجاوز الموعد"
                  value={attSearch}
                  onChange={(event) => setAttSearch(event.target.value)}
                />
              </label>

              <label className="an-select-field">
                <span>الكورس</span>
                <select
                  aria-label="تصفية المتأخرين حسب الكورس"
                  value={attCourse}
                  onChange={(event) => setAttCourse(event.target.value)}
                >
                  <option value={ALL_COURSES}>كل الكورسات</option>
                  {attCourseOptions.map((course) => (
                    <option key={course.id} value={course.id} dir="auto">
                      {course.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="an-date-field">
                <span>من</span>
                <input
                  type="date"
                  aria-label="تاريخ المتابعة من"
                  value={attFrom}
                  onChange={(event) => setAttFrom(event.target.value)}
                />
              </label>
              <label className="an-date-field">
                <span>إلى</span>
                <input
                  type="date"
                  aria-label="تاريخ المتابعة إلى"
                  value={attTo}
                  onChange={(event) => setAttTo(event.target.value)}
                />
              </label>

              <label className="an-select-field">
                <span>ترتيب</span>
                <select
                  aria-label="ترتيب قائمة المتابعة"
                  value={attSort}
                  onChange={(event) => setAttSort(event.target.value as AttentionSort)}
                >
                  <option value="date_asc">الأقدم موعدًا</option>
                  <option value="date_desc">الأحدث موعدًا</option>
                  <option value="student">اسم المتدرّب</option>
                  <option value="course">اسم الكورس</option>
                </select>
              </label>

              {hasAttFilters && (
                <button type="button" className="an-clear-btn" onClick={clearAttFilters}>
                  مسح الفلاتر
                </button>
              )}
            </div>
          </div>
        )}

        {loading && !overview ? (
          <div className="requests-loading">جارٍ تحميل قائمة المتابعة…</div>
        ) : lateOrOverdue.length > 0 ? (
          filteredAttention.length === 0 ? (
            <div className="empty-requests">
              <span className="empty-icon">
                <Icon name="search" />
              </span>
              <strong>لا توجد عناصر تطابق التصفية</strong>
              <p>جرّب تعديل خيارات البحث أو الفلترة لعرض المزيد من المتدرّبين.</p>
              <button type="button" className="clear-filters-button" onClick={clearAttFilters}>
                مسح الفلاتر
              </button>
            </div>
          ) : attGrouped ? (
            <div className="an-scroll-box an-groups-box">
              <div className="an-groups">
                {attentionGroups.map((group, index) => {
                  const isOpen = Boolean(attOpenGroups[group.userId]);
                  return (
                    <article className="an-group-card" key={group.userId}>
                      <div className="an-group-head">
                        <button
                          type="button"
                          className="an-group-trigger"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setAttOpenGroups((prev) => ({ ...prev, [group.userId]: !prev[group.userId] }))
                          }
                        >
                          <span className={`an-group-caret${isOpen ? ' is-open' : ''}`}>
                            <Icon name="chevron" />
                          </span>
                          <span className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                            <bdi dir="auto">{initials(group.name)}</bdi>
                          </span>
                          <div className="an-person-copy">
                            <strong><bdi dir="auto">{group.name}</bdi></strong>
                            <span><bdi dir="auto">{group.branchName}</bdi></span>
                          </div>
                          <div className="an-group-badges">
                            {group.overdueCount > 0 && (
                              <span className="an-flag an-flag-overdue">
                                <bdi dir="ltr">{group.overdueCount}</bdi> تجاوز الموعد
                              </span>
                            )}
                            {group.lateCount > 0 && (
                              <span className="an-flag an-flag-late">
                                <bdi dir="ltr">{group.lateCount}</bdi> أُنجز متأخرًا
                              </span>
                            )}
                          </div>
                        </button>
                        <div className="an-group-actions">
                          <Link className="an-group-profile-link" to={`/users/${group.userId}/profile`}>
                            الملف
                          </Link>
                          <WhatsAppButton phoneNumber={group.phone} label="تواصل" />
                        </div>
                      </div>
                      {isOpen && (
                        <div className="an-group-items">
                          {group.items.map((entry) => (
                            <div className="an-group-subrow" key={entry.assignmentId}>
                              <strong dir="auto">{entry.courseTitle}</strong>
                              <span
                                className={`an-flag an-flag-${entry.kind === 'OVERDUE' ? 'overdue' : 'late'}`}
                              >
                                {entry.kind === 'OVERDUE' ? 'تجاوز الموعد' : 'أُنجز متأخرًا'}
                              </span>
                              <span className="an-subrow-date">
                                {entry.kind === 'OVERDUE' ? 'آخر موعد: ' : 'تاريخ الإكمال: '}
                                <bdi dir="ltr">
                                  {formatNumericalDate(
                                    entry.kind === 'OVERDUE' ? entry.dueDate : entry.completedAt,
                                  )}
                                </bdi>
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="an-scroll-box">
              <div className="an-list">
                <div className="an-alert-head an-sticky-head" aria-hidden="true">
                  <span>المتدرّب</span>
                  <span>الكورس</span>
                  <span>الحالة</span>
                  <span className="an-num">تواصل</span>
                </div>
                {filteredAttention.map((entry) => (
                  <article className="an-alert-row" key={entry.assignmentId}>
                    <div className="an-person-copy">
                      <Link className="an-profile-link" to={`/users/${entry.userId}/profile`}>
                        <bdi dir="auto">{entry.name}</bdi>
                      </Link>
                      <span><bdi dir="auto">{entry.branchName}</bdi></span>
                    </div>
                    <div className="an-person-copy">
                      <strong><bdi dir="auto">{entry.courseTitle}</bdi></strong>
                    </div>
                    <div className="an-status-cell">
                      <span
                        className={`an-flag an-flag-${entry.kind === 'OVERDUE' ? 'overdue' : 'late'}`}
                      >
                        {entry.kind === 'OVERDUE' ? 'تجاوز الموعد' : 'أُنجز متأخرًا'}
                      </span>
                      <small>
                        {entry.kind === 'OVERDUE' ? 'آخر موعد للتسليم: ' : 'تاريخ الإكمال: '}
                        <bdi dir="ltr">
                          {formatNumericalDate(
                            entry.kind === 'OVERDUE' ? entry.dueDate : entry.completedAt,
                          )}
                        </bdi>
                      </small>
                    </div>
                    <div className="an-contact-cell">
                      <WhatsAppButton phoneNumber={entry.phone} label="تواصل" />
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )
        ) : (
          <div className="empty-requests">
            <span className="empty-icon">
              <Icon name="check" />
            </span>
            <strong>الجميع ملتزمون بالمواعيد</strong>
            <p>لا توجد حاليًا مهمّات تجاوزت الموعد أو اكتملت متأخرة.</p>
          </div>
        )}
      </section>

      {/* Low performance (Full-width Option A) ----------------------------- */}
      <section ref={lowSectionRef} className="requests-panel an-panel" aria-labelledby="lowTitle">
        <div className="requests-header">
          <div className="requests-heading-left">
            <span className="requests-title-icon an-icon-red">
              <Icon name="activity" />
            </span>
            <div>
              <div className="section-kicker">معدل أداء منخفض</div>
              <h2 id="lowTitle">أقل من الحد المحدّد</h2>
              <p>كورسات مكتملة بدرجات أقل من النسبة المحدّدة مع التصفية والتجميع حسب المتدرّب.</p>
            </div>
          </div>
          <span className="an-header-note">
            {lowGrouped
              ? `${lowGroups.length} متدرّب · ${filteredLow.length} من ${lowPerformers.length} كورس`
              : `عرض ${filteredLow.length} من ${lowPerformers.length} كورس`}
          </span>
        </div>

        <div className="an-toolbar an-toolbar-stack">
          <div className="an-toolbar-row">
            <div className="an-chips" role="group" aria-label="الحد الأدنى لمعدل الأداء">
              {THRESHOLDS.map((value) => {
                const selected = threshold === value;
                return (
                  <button
                    key={value}
                    type="button"
                    className={`filter-chip${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setThreshold(value)}
                  >
                    أقل من <bdi dir="ltr">{value}%</bdi>
                  </button>
                );
              })}
              <button
                type="button"
                className={`filter-chip an-month-chip${lowThisMonth ? ' is-selected' : ''}`}
                aria-pressed={lowThisMonth}
                onClick={() => setLowThisMonth((current) => !current)}
              >
                <Icon name="calendar" />
                هذا الشهر <span>{lowCounts.thisMonth}</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  className={`filter-chip${lowReviewableOnly ? ' is-selected' : ''}`}
                  aria-pressed={lowReviewableOnly}
                  onClick={() => setLowReviewableOnly((current) => !current)}
                >
                  قابل للمراجعة <span>{lowCounts.reviewable}</span>
                </button>
              )}
            </div>

            <div className="an-toolbar-end">
              <button
                type="button"
                className={`an-group-toggle${lowGrouped ? ' is-active' : ''}`}
                aria-pressed={lowGrouped}
                onClick={() => setLowGrouped((current) => !current)}
              >
                <Icon name="users" />
                <span>تجميع حسب المتدرّب</span>
              </button>
              {lowGrouped && lowGroups.length > 0 && (
                <button type="button" className="an-clear-btn" onClick={toggleAllLowGroups}>
                  {allLowGroupsExpanded ? 'طي الكل' : 'توسيع الكل'}
                </button>
              )}
            </div>
          </div>

          {lowPerformers.length > 0 && (
            <div className="an-toolbar-row">
              <label className="an-search">
                <Icon name="search" />
                <input
                  type="search"
                  dir="auto"
                  placeholder="ابحث باسم المتدرّب أو الكورس…"
                  aria-label="بحث في قائمة أقل من الحد المحدّد"
                  value={lowSearch}
                  onChange={(event) => setLowSearch(event.target.value)}
                />
              </label>

              <label className="an-select-field">
                <span>الكورس</span>
                <select
                  aria-label="تصفية الدرجات المنخفضة حسب الكورس"
                  value={lowCourse}
                  onChange={(event) => setLowCourse(event.target.value)}
                >
                  <option value={ALL_COURSES}>كل الكورسات</option>
                  {lowCourseOptions.map((course) => (
                    <option key={course.id} value={course.id} dir="auto">
                      {course.title}
                    </option>
                  ))}
                </select>
              </label>

              <label className="an-select-field">
                <span>ترتيب</span>
                <select
                  aria-label="ترتيب قائمة الدرجات المنخفضة"
                  value={lowSort}
                  onChange={(event) => setLowSort(event.target.value as LowSort)}
                >
                  <option value="rate_asc">الأقل نسبة أولًا</option>
                  <option value="rate_desc">الأعلى نسبة أولًا</option>
                  <option value="date_desc">الأحدث إكمالًا</option>
                  <option value="student">اسم المتدرّب</option>
                </select>
              </label>

              {hasLowFilters && (
                <button type="button" className="an-clear-btn" onClick={clearLowFilters}>
                  مسح الفلاتر
                </button>
              )}
            </div>
          )}
        </div>

        {loading && !overview ? (
          <div className="requests-loading">جارٍ تحميل قائمة معدلات الأداء المنخفضة…</div>
        ) : lowPerformers.length > 0 ? (
          filteredLow.length === 0 ? (
            <div className="empty-requests">
              <span className="empty-icon">
                <Icon name="search" />
              </span>
              <strong>لا توجد عناصر تطابق التصفية</strong>
              <p>جرّب تعديل خيارات البحث أو الفلترة لعرض المزيد من النتائج.</p>
              <button type="button" className="clear-filters-button" onClick={clearLowFilters}>
                مسح الفلاتر
              </button>
            </div>
          ) : lowGrouped ? (
            <div className="an-scroll-box an-groups-box">
              <div className="an-groups">
                {lowGroups.map((group, index) => {
                  const isOpen = Boolean(lowOpenGroups[group.userId]);
                  return (
                    <article className="an-group-card" key={group.userId}>
                      <div className="an-group-head">
                        <button
                          type="button"
                          className="an-group-trigger"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setLowOpenGroups((prev) => ({ ...prev, [group.userId]: !prev[group.userId] }))
                          }
                        >
                          <span className={`an-group-caret${isOpen ? ' is-open' : ''}`}>
                            <Icon name="chevron" />
                          </span>
                          <span className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                            <bdi dir="auto">{initials(group.name)}</bdi>
                          </span>
                          <div className="an-person-copy">
                            <strong><bdi dir="auto">{group.name}</bdi></strong>
                            <span><bdi dir="auto">{group.branchName}</bdi></span>
                          </div>
                          <div className="an-group-badges">
                            <span className="an-flag an-flag-overdue">
                              <bdi dir="ltr">{group.items.length}</bdi> {group.items.length === 1 ? 'كورس' : 'كورسات'}
                            </span>
                            <span className="an-group-lowest">
                              أقل نسبة: <bdi dir="ltr">{Math.round(group.lowestRate)}%</bdi>
                            </span>
                          </div>
                        </button>
                        <div className="an-group-actions">
                          <Link className="an-group-profile-link" to={`/users/${group.userId}/profile`}>
                            الملف
                          </Link>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="an-group-items">
                          {group.items.map((entry) => (
                            <div className="an-group-subrow an-group-subrow-low" key={entry.assignmentId}>
                              <div className="an-person-copy">
                                <strong dir="auto">{entry.courseTitle}</strong>
                                <span>
                                  تاريخ الإكمال: <bdi dir="ltr">{formatNumericalDate(entry.completedAt)}</bdi>
                                </span>
                              </div>
                              <span className="an-rate">
                                <bdi dir="ltr">{Math.round(entry.performanceRate)}%</bdi>
                              </span>
                              {isAdmin && (
                                <div className="an-actions-cell">
                                  <button
                                    type="button"
                                    className="course-action action-review"
                                    disabled={!entry.submissionId}
                                    title={
                                      entry.submissionId
                                        ? 'مراجعة التسليم'
                                        : 'لا يوجد تسليم مسجّل لهذا الكورس'
                                    }
                                    onClick={() => entry.submissionId && setReviewId(entry.submissionId)}
                                  >
                                    <Icon name="eye" />
                                    <span>مراجعة</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="course-action action-redo"
                                    disabled={!entry.submissionId || redoingId === entry.assignmentId}
                                    title={
                                      entry.submissionId
                                        ? 'حذف التسليم وإعادة تعيين هذا الكورس'
                                        : 'لا يوجد تسليم مسجّل لهذا الكورس'
                                    }
                                    onClick={() => void handleRedo(entry)}
                                  >
                                    <Icon name="trash" />
                                    <span>{redoingId === entry.assignmentId ? 'جارٍ إعادة التعيين…' : 'إعادة'}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="an-scroll-box">
              <div className="an-list">
                <div className={`an-low-head an-sticky-head${isAdmin ? '' : ' is-scoped'}`} aria-hidden="true">
                  <span>المتدرّب</span>
                  <span>الكورس</span>
                  <span className="an-num">النسبة</span>
                  {isAdmin && <span className="an-num">الإجراءات</span>}
                </div>
                {filteredLow.map((entry) => (
                  <article
                    className={`an-low-row${isAdmin ? '' : ' is-scoped'}`}
                    key={entry.assignmentId}
                  >
                    <div className="an-person-copy">
                      <Link className="an-profile-link" to={`/users/${entry.userId}/profile`}>
                        <bdi dir="auto">{entry.name}</bdi>
                      </Link>
                      <span><bdi dir="auto">{entry.branchName}</bdi></span>
                    </div>
                    <div className="an-person-copy">
                      <strong><bdi dir="auto">{entry.courseTitle}</bdi></strong>
                      <span>
                        تاريخ الإكمال: <bdi dir="ltr">{formatNumericalDate(entry.completedAt)}</bdi>
                      </span>
                    </div>
                    <span className="an-rate an-num"><bdi dir="ltr">{Math.round(entry.performanceRate)}%</bdi></span>
                    {isAdmin && (
                      <div className="an-actions-cell">
                        <button
                          type="button"
                          className="course-action action-review"
                          disabled={!entry.submissionId}
                          title={
                            entry.submissionId
                              ? 'مراجعة التسليم'
                              : 'لا يوجد تسليم مسجّل لهذا الكورس'
                          }
                          onClick={() => entry.submissionId && setReviewId(entry.submissionId)}
                        >
                          <Icon name="eye" />
                          <span>مراجعة</span>
                        </button>
                        <button
                          type="button"
                          className="course-action action-redo"
                          disabled={!entry.submissionId || redoingId === entry.assignmentId}
                          title={
                            entry.submissionId
                              ? 'حذف التسليم وإعادة تعيين هذا الكورس'
                              : 'لا يوجد تسليم مسجّل لهذا الكورس'
                          }
                          onClick={() => void handleRedo(entry)}
                        >
                          <Icon name="trash" />
                          <span>{redoingId === entry.assignmentId ? 'جارٍ إعادة التعيين…' : 'إعادة'}</span>
                        </button>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          )
        ) : (
          <div className="empty-requests">
            <span className="empty-icon">
              <Icon name="check" />
            </span>
            <strong>لا توجد درجات منخفضة</strong>
            <p>لا توجد حاليًا كورسات مكتملة بدرجات أقل من <bdi dir="ltr">{threshold}%</bdi>.</p>
          </div>
        )}
      </section>

      {/* Branch comparison ------------------------------------------------- */}
      <section className="requests-panel an-panel" aria-labelledby="branchTitle">
        <div className="requests-header">
          <div className="requests-heading-left">
            <span className="requests-title-icon an-icon-sage">
              <Icon name="users" />
            </span>
            <div>
              <div className="section-kicker">مقارنة الفروع</div>
              <h2 id="branchTitle">متوسط الدرجات حسب الفرع</h2>
              <p>المتوسط محسوب للمتدرّبين الذين أكملوا كورسًا واحدًا على الأقل.</p>
            </div>
          </div>
          <span className="an-header-note">
            {isAdmin
              ? `عدد الفروع في المقارنة: ${rankedBranches.length} من ${branches.length}`
              : <><bdi dir="auto">{activeBranch?.branchName ?? '—'}</bdi> فقط</>}
          </span>
        </div>

        {loading && !overview ? (
          <div className="requests-loading">جارٍ تحميل مقارنة الفروع…</div>
        ) : branches.length > 0 ? (
          <div className="an-branches">
            {branches.map((branch) => {
              const average = branch.averageScore;
              const width = average === null ? 0 : Math.max(2, (average / MAX_SCORE) * 100);
              return (
                <div className="an-branch-row" key={branch.branchId}>
                  <span className="an-branch-name" title={branch.branchName}>
                    <bdi dir="auto">{branch.branchName}</bdi>
                  </span>
                  <span className="an-bar-track">
                    <span
                      className={`an-bar-fill${average === null ? ' is-empty' : ''}`}
                      style={{ width: `${width}%` }}
                    />
                  </span>
                  <span className="an-branch-score">
                    {average === null ? '—' : average.toLocaleString('ar-EG-u-nu-latn')}
                  </span>
                  <span className="an-branch-learners">
                    عدد المتدرّبين: {branch.learnerCount}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="empty-requests">
            <span className="empty-icon">
              <Icon name="users" />
            </span>
            <strong>لا توجد فروع بعد</strong>
            <p>أضف فروعًا لمقارنة متوسط معدل الأداء بينها.</p>
          </div>
        )}
      </section>

      <footer className="page-footer">
        <span>بوابة التعلُّم الصيدلي</span>
        <span>
          <i /> تعلّم أفضل، ورعاية أفضل.
        </span>
      </footer>

      {reviewId && (
        <ReviewDialog
          submissionId={reviewId}
          show={show}
          onClose={closeReview}
          onReviewed={handleReviewed}
        />
      )}

      {toastNode}
    </>
  );
}
