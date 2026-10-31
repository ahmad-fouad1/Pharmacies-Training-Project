import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../contexts/AuthContext';
import WhatsAppButton from '../components/ui/WhatsAppButton';
import ReviewDialog, { initials } from '../features/submissions/ReviewDialog';
import { notifyDataChanged } from '../lib/events';
import type { AnalyticsOverview, LowPerformer } from '../types';

const MAX_SCORE = 10000;
const THRESHOLDS = [40, 50, 60, 70];
const DEFAULT_THRESHOLD = 50;
const ALL_BRANCHES = '';
const SECTION_LIMIT = 10;
const AVATAR_TONES = ['avatar-peach', 'avatar-sage', 'avatar-rose'];

function formatDate(value: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Lists are capped so the page stays scannable; the toggle reveals the rest. */
function visibleRows<T>(rows: T[], expanded: boolean) {
  return expanded ? rows : rows.slice(0, SECTION_LIMIT);
}

function ShowAllButton({
  total,
  expanded,
  onToggle,
  label,
}: {
  total: number;
  expanded: boolean;
  onToggle: () => void;
  label: string;
}) {
  if (total <= SECTION_LIMIT) return null;
  return (
    <button type="button" className="an-show-all" onClick={onToggle}>
      {expanded ? `عرض أول ${SECTION_LIMIT} عناصر` : `عرض كل ${label} — العدد: ${total}`}
    </button>
  );
}

export default function Analytics() {
  const { user } = useAuth();
  const { show, toastNode } = useToast();
  const isAdmin = user?.role === 'ADMIN';
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [branchId, setBranchId] = useState(ALL_BRANCHES);
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reviewId, setReviewId] = useState('');
  const [redoingId, setRedoingId] = useState('');
  const [expanded, setExpanded] = useState({ board: false, attention: false, low: false });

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
            <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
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
        <div className="stat-card stat-sage">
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
        </div>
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
        <div className="stat-card stat-cream">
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
        </div>
        <div className="stat-card stat-green">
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
        </div>
      </section>

      {/* Leaderboard ------------------------------------------------------- */}
      <section className="requests-panel an-panel" aria-labelledby="leaderboardTitle">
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
          <span className="an-header-note">عدد المتدرّبين في الترتيب: {leaderboard.length}</span>
        </div>

        {loading && !overview ? (
          <div className="requests-loading">جارٍ تحميل قائمة المتصدّرين…</div>
        ) : leaderboard.length > 0 ? (
          <>
            <div className="an-list">
              <div className={`an-board-head${isAdmin ? '' : ' is-scoped'}`} aria-hidden="true">
                <span>الترتيب</span>
                <span>المتدرّب</span>
                {isAdmin && <span className="an-num">الفرع</span>}
                <span className="an-num">مكتملة</span>
                <span className="an-num">النسبة</span>
                <span className="an-num">الدرجة</span>
              </div>
              {visibleRows(leaderboard, expanded.board).map((entry, index) => (
                <article
                  className={`an-board-row${isAdmin ? '' : ' is-scoped'}`}
                  key={entry.userId}
                >
                  <span
                    className={`an-rank${index < 3 && entry.rank <= 3 ? ` an-rank-${entry.rank}` : ''}`}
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
            <ShowAllButton
              total={leaderboard.length}
              expanded={expanded.board}
              label="المتدرّبين"
              onToggle={() => setExpanded((current) => ({ ...current, board: !current.board }))}
            />
          </>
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

      {/* Attention + low performance -------------------------------------- */}
      <div className="an-grid">
        <section className="requests-panel an-panel" aria-labelledby="attentionTitle">
          <div className="requests-header">
            <div className="requests-heading-left">
              <span className="requests-title-icon an-icon-warm">
                <Icon name="clock" />
              </span>
              <div>
                <div className="section-kicker">تحتاج إلى متابعة</div>
                <h2 id="attentionTitle">متأخر أو تجاوز الموعد</h2>
                <p>صف لكل كورس تجاوز آخر موعد للتسليم.</p>
              </div>
            </div>
          </div>

          {loading && !overview ? (
            <div className="requests-loading">جارٍ تحميل قائمة المتابعة…</div>
          ) : lateOrOverdue.length > 0 ? (
            <>
              <div className="an-list">
                <div className="an-alert-head" aria-hidden="true">
                  <span>المتدرّب</span>
                  <span>الكورس</span>
                  <span>الحالة</span>
                  <span className="an-num">تواصل</span>
                </div>
                {visibleRows(lateOrOverdue, expanded.attention).map((entry) => (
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
                        {entry.kind === 'OVERDUE' ? 'تجاوز الموعد' : 'متأخر'}
                      </span>
                      <small>
                        {entry.kind === 'OVERDUE'
                          ? `آخر موعد للتسليم: ${formatDate(entry.dueDate)}`
                          : `تاريخ الإكمال: ${formatDate(entry.completedAt)}`}
                      </small>
                    </div>
                    <div className="an-contact-cell">
                      <WhatsAppButton phoneNumber={entry.phone} label="تواصل" />
                    </div>
                  </article>
                ))}
              </div>
              <ShowAllButton
                total={lateOrOverdue.length}
                expanded={expanded.attention}
                label="الكورسات"
                onToggle={() =>
                  setExpanded((current) => ({ ...current, attention: !current.attention }))
                }
              />
            </>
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

        <section className="requests-panel an-panel" aria-labelledby="lowTitle">
          <div className="requests-header">
            <div className="requests-heading-left">
              <span className="requests-title-icon an-icon-red">
                <Icon name="activity" />
              </span>
              <div>
                <div className="section-kicker">معدل أداء منخفض</div>
                <h2 id="lowTitle">أقل من الحد المحدّد</h2>
                <p>كورسات مكتملة بدرجات أقل من النسبة المحدّدة.</p>
              </div>
            </div>
          </div>

          <div className="an-thresholds" role="group" aria-label="الحد الأدنى لمعدل الأداء">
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
          </div>

          {loading && !overview ? (
            <div className="requests-loading">جارٍ تحميل قائمة معدلات الأداء المنخفضة…</div>
          ) : lowPerformers.length > 0 ? (
            <>
              <div className="an-list">
                <div className={`an-low-head${isAdmin ? '' : ' is-scoped'}`} aria-hidden="true">
                  <span>المتدرّب</span>
                  <span>الكورس</span>
                  <span className="an-num">النسبة</span>
                  {isAdmin && <span className="an-num">الإجراءات</span>}
                </div>
                {visibleRows(lowPerformers, expanded.low).map((entry) => (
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
                      <span>تاريخ الإكمال: {formatDate(entry.completedAt)}</span>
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
              <ShowAllButton
                total={lowPerformers.length}
                expanded={expanded.low}
                label="الكورسات"
                onToggle={() => setExpanded((current) => ({ ...current, low: !current.low }))}
              />
            </>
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
      </div>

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
