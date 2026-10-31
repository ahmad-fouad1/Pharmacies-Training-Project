import { Icon } from '../../components/ui/Icons';
import type { LearningStats, StudentDashboard } from '../../types';

interface ProfileViewProps {
  /** The learner the numbers belong to. */
  name: string;
  /** True when the viewer is looking at their own page; otherwise the copy speaks about the learner. */
  self: boolean;
  /** A manager's view hides portfolio-wide ranks, which their branch-scoped payload never covers. */
  showGlobalRank: boolean;
  dashboard: StudentDashboard | null;
  stats: LearningStats | null;
}

function formatHours(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins} دقيقة`;
  if (mins === 0) return `${hours} ساعة`;
  return `${hours} ساعة ${mins} دقيقة`;
}

function formatDuration(seconds: number) {
  if (seconds === 0) return '—';
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.round(seconds % 60);
  if (hours > 0) return mins > 0 ? `${hours} ساعة ${mins} دقيقة` : `${hours} ساعة`;
  if (mins > 0) return `${mins} دقيقة ${secs} ثانية`;
  return `${secs} ثانية`;
}

export default function ProfileView({
  name,
  self,
  showGlobalRank,
  dashboard,
  stats,
}: ProfileViewProps) {
  const firstName = name.split(' ')[0] || name;
  const theirs = self ? 'بك' : `بالمتدرّب \u2068${firstName}\u2069`;
  const completionRate =
    stats && stats.totalCoursesAssigned > 0
      ? Math.round((stats.coursesCompleted / stats.totalCoursesAssigned) * 100)
      : 0;

  return (
    <>
      <section className="welcome-section" aria-labelledby="profileTitle">
        <div className="welcome-copy">
          <div className="eyebrow">
            <span className="eyebrow-line" /> {self ? 'ملفي الشخصي' : 'الملف الشخصي للمتدرّب'}
          </div>
          <h1 id="profileTitle" dir="auto">
            {self ? `مرحبًا بعودتك، \u2068${firstName}\u2069` : name}
            <span className="title-period">.</span>
          </h1>
          <p>
            {self
              ? 'تابع تقدّمك وأداءك وإنجازاتك.'
              : `التقدّم والأداء والإنجازات الخاصة ${theirs}.`}
          </p>
          <div className="welcome-meta">
            <span className="welcome-meta-icon">
              <Icon name="leaf" />
            </span>
            <span>كل خطوة إلى الأمام تبني الخبرة.</span>
          </div>
        </div>
        <div className="sp-hero-art" aria-hidden="true">
          <svg viewBox="0 0 320 180" role="img">
            <defs>
              <linearGradient id="profileHeroChart" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#E97832" />
                <stop offset="1" stopColor="#F4A460" />
              </linearGradient>
            </defs>
            <circle cx="240" cy="90" r="65" fill="#F8EEE2" />
            <path d="M190 130c15-40 35-60 60-65-5 30-20 50-60 65Z" fill="#62875E" />
            <rect x="40" y="100" width="180" height="12" rx="6" fill="#E6F0E2" />
            <rect
              x="40"
              y="100"
              width={Math.min(180, 180 * (completionRate / 100))}
              height="12"
              rx="6"
              fill="url(#profileHeroChart)"
            />
            <circle cx="60" cy="60" r="4" fill="#D7AC7E" />
            <circle cx="270" cy="140" r="3" fill="#E97832" opacity=".7" />
          </svg>
        </div>
      </section>

      {/* Performance Score */}
      {stats && (
        <section className="sp-score-banner" aria-label="درجة الأداء">
          <div className="sp-score-main">
            <span className="sp-score-label">درجة الأداء</span>
            <div className="sp-score-value">
              <bdi dir="ltr">{Math.round(stats.score)} <small>/ 10000</small></bdi>
            </div>
            <span className="sp-score-sub">
              {self ? 'أداؤك' : 'أداء المتدرّب'} العام في الكورسات
            </span>
          </div>
          <div className="sp-score-chips">
            {showGlobalRank && (
              <div className="sp-score-chip">
                <strong><bdi dir="ltr">#{stats.overallRank}</bdi></strong>
                <span>من بين {stats.totalRankedUsers} متدرّب</span>
              </div>
            )}
            <div className="sp-score-chip">
              <strong><bdi dir="ltr">#{stats.branchRank}</bdi></strong>
              <span>من بين {stats.branchTotalUsers} {self ? 'في فرعك' : 'في فرع المتدرّب'}</span>
            </div>
            <div className="sp-score-chip">
              <strong><bdi dir="ltr">{completionRate}%</bdi></strong>
              <span>معدل الإكمال</span>
            </div>
          </div>
        </section>
      )}

      {/* Course Statistics */}
      {stats && (
        <section className="sp-panel" aria-label="إحصاءات الكورسات">
          <div className="sp-toolbar">
            <div>
              <div className="section-kicker">
                <span className="section-kicker-mark">✦</span> إحصاءات الكورسات
              </div>
              <h2>نشاط الكورسات الخاص {theirs}</h2>
            </div>
          </div>

          <div className="sp-tile-grid">
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-sand">
                <Icon name="book" />
              </span>
              <strong>{stats.totalCoursesAssigned}</strong>
              <span>الكورسات المعيّنة</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-green">
                <Icon name="check" />
              </span>
              <strong>{stats.coursesCompleted}</strong>
              <span>مكتملة</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-green">
                <Icon name="clock" />
              </span>
              <strong>{stats.coursesCompletedOnTime}</strong>
              <span>في الموعد</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-orange">
                <Icon name="activity" />
              </span>
              <strong>{stats.coursesCompletedLate}</strong>
              <span>متأخر</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-sand">
                <Icon name="leaf" />
              </span>
              <strong>{formatHours(stats.totalLearningMinutes)}</strong>
              <span>وقت التعلُّم</span>
            </div>
          </div>
        </section>
      )}

      {/* Question Statistics */}
      {stats && (
        <section className="sp-panel" aria-label="إحصاءات الأسئلة">
          <div className="sp-toolbar">
            <div>
              <div className="section-kicker">
                <span className="section-kicker-mark">✦</span> إحصاءات الأسئلة
              </div>
              <h2>أداء الإجابات الخاص {theirs}</h2>
            </div>
          </div>

          <div className="sp-tile-grid">
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-sand">
                <Icon name="review" />
              </span>
              <strong>{stats.totalQuestionsAnswered}</strong>
              <span>الأسئلة المُجاب عنها</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-green">
                <Icon name="check" />
              </span>
              <strong>{stats.totalQuestionsCorrect}</strong>
              <span>إجابات صحيحة</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-red">
                <Icon name="close" />
              </span>
              <strong>{stats.totalQuestionsWrong}</strong>
              <span>إجابات خاطئة</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-orange">
                <Icon name="award" />
              </span>
              <strong><bdi dir="ltr">{stats.successRate.toFixed(1)}%</bdi></strong>
              <span>معدل النجاح</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-sand">
                <Icon name="clock" />
              </span>
              <strong>{formatDuration(stats.averageTimeToAnswer)}</strong>
              <span>متوسط الوقت لكل سؤال</span>
            </div>
            <div className="sp-tile">
              <span className="sp-tile-icon sp-tint-sand">
                <Icon name="activity" />
              </span>
              <strong>{formatDuration(stats.totalTimeToAnswerSeconds)}</strong>
              <span>إجمالي وقت الإجابة</span>
            </div>
          </div>
        </section>
      )}

      {/* Learning Paths Progress */}
      {dashboard?.paths && dashboard.paths.length > 0 && (
        <section className="sp-paths" aria-labelledby="pathsTitle">
          <div className="section-heading">
            <div>
              <div className="section-kicker">
                <span className="section-kicker-mark">✦</span> المسارات التعليمية
              </div>
              <h2 id="pathsTitle">المسارات التعليمية الخاصة {theirs}</h2>
              <p>
                سلاسل منظّمة من الكورسات {self ? 'تتابعها' : 'يتابعها المتدرّب'}.
              </p>
            </div>
          </div>

          <div className="sp-path-grid">
            {dashboard.paths.map((path) => {
              const pct =
                path.totalCourses > 0
                  ? Math.round((path.completed / path.totalCourses) * 100)
                  : 0;
              return (
                <article className="sp-path-card" key={path.learningPathId}>
                  <div className="sp-path-top">
                    <span className="sp-path-icon">
                      <Icon name="path" />
                    </span>
                    <div className="sp-path-copy">
                      <strong dir="auto">{path.name}</strong>
                      <span>
                        {path.totalCourses} {path.totalCourses === 1 ? 'كورس' : 'كورسات'}
                      </span>
                    </div>
                  </div>
                  <div className="sp-progress-bar sp-path-bar" aria-hidden="true">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <div className="sp-path-meta">
                    <span>
                      <i className="sp-dot sp-dot-done" /> {path.completed} مكتملة
                    </span>
                    <span>
                      <i className="sp-dot sp-dot-open" />
                      {path.inProgress + path.notStarted} متاحة
                    </span>
                  </div>
                  <div className="sp-path-foot">
                    <span>
                      {path.nextDueDate
                        ? `الموعد النهائي التالي ${new Date(path.nextDueDate).toLocaleDateString('ar-EG-u-nu-latn')}`
                        : 'لا يوجد موعد نهائي قادم'}
                    </span>
                    <span className="sp-path-percent"><bdi dir="ltr">{pct}%</bdi></span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <footer className="page-footer">
        <span>بوابة التعلُّم الصيدلي</span>
        <span>
          <i /> تعلُّم أفضل، رعاية أفضل.
        </span>
      </footer>
    </>
  );
}
