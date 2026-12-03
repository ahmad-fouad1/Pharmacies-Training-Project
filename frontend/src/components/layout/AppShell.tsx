import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';

import { api } from '../../services/api/client';
import { DATA_CHANGED_EVENT } from '../../lib/events';
import { useAuth } from '../../contexts/AuthContext';
import { Icon } from '../ui/Icons';
import logo from '../../assets/pharmacy-logo.jpeg';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
  chevron?: boolean;
  badge?: 'submissions' | 'requests';
  badgeGreen?: boolean;
}

const ADMIN_NAV: NavItem[] = [
  { to: '/dashboard', label: 'لوحة التحكم', icon: 'dashboard', end: true },
  { to: '/courses', label: 'الكورسات', icon: 'book', chevron: true },
  { to: '/learning-paths', label: 'المسارات التعليمية', icon: 'path', chevron: true },
  { to: '/submissions', label: 'مراجعة التسليمات', icon: 'review', badge: 'submissions' },
  { to: '/users', label: 'المستخدمون والطلبات', icon: 'users', badge: 'requests', badgeGreen: true },
  { to: '/analytics', label: 'الإحصائيات', icon: 'activity' },
  { to: '/account', label: 'أنا', icon: 'id-card' },
];

const STUDENT_NAV: NavItem[] = [
  { to: '/me', label: 'تعلُّمي', icon: 'dashboard', end: true },
  { to: '/me/profile', label: 'ملفي الشخصي', icon: 'user' },
  { to: '/account', label: 'أنا', icon: 'id-card' },
];

/** A manager keeps the student portal and adds the two branch-scoped views. */
const MANAGER_NAV: NavItem[] = [
  { to: '/me', label: 'تعلُّمي', icon: 'dashboard', end: true },
  { to: '/me/profile', label: 'ملفي الشخصي', icon: 'user' },
  { to: '/analytics', label: 'إحصائيات الفرع', icon: 'activity' },
  { to: '/users', label: 'فرعي', icon: 'users' },
  { to: '/account', label: 'أنا', icon: 'id-card' },
];

const PAGE_LABELS: Record<string, string> = {
  '/dashboard': 'نظرة عامة',
  '/courses': 'الكورسات',
  '/learning-paths': 'المسارات التعليمية',
  '/submissions': 'مراجعة التسليمات',
  '/users': 'المستخدمون والطلبات',
  '/analytics': 'الإحصائيات',
  '/me': 'تعلُّمي',
  '/me/profile': 'ملفي الشخصي',
  '/account': 'أنا',
};

/** The same two paths read differently from a manager's side. */
const MANAGER_PAGE_LABELS: Record<string, string> = {
  ...PAGE_LABELS,
  '/users': 'فرعي',
  '/analytics': 'إحصائيات الفرع',
};

function useAdminBadges(isAdmin: boolean) {
  const [badges, setBadges] = useState({ submissions: 0, requests: 0 });

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    const load = () => {
      Promise.all([
        api.pendingSubmissionCount(),
        api.accountRequestCount('PENDING_APPROVAL'),
      ])
        .then(([submissions, requests]) => {
          if (!cancelled) {
            setBadges({
              submissions: submissions.meta.total,
              requests: requests.meta.total,
            });
          }
        })
        .catch(() => undefined);
    };
    load();
    window.addEventListener(DATA_CHANGED_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(DATA_CHANGED_EVENT, load);
    };
  }, [isAdmin]);

  return badges;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const badges = useAdminBadges(user?.role === 'ADMIN');

  useEffect(() => {
    document.body.classList.toggle('menu-open', menuOpen);
    return () => document.body.classList.remove('menu-open');
  }, [menuOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const isAdmin = user?.role === 'ADMIN';
  const isManager = user?.role === 'MANAGER';
  const homePath = isAdmin ? '/dashboard' : '/me';
  const pageLabels = isManager ? MANAGER_PAGE_LABELS : PAGE_LABELS;
  const currentLabel = pageLabels[location.pathname]
    ?? (location.pathname.startsWith('/me/assignments/') ? 'الدرس'
      : location.pathname.startsWith('/users/') ? 'ملف المتدرّب'
      : isAdmin ? 'نظرة عامة' : 'تعلُّمي');
  const navItems = isAdmin ? ADMIN_NAV : isManager ? MANAGER_NAV : STUDENT_NAV;
  const roleChip = isAdmin ? 'مدير النظام' : isManager ? 'مدير الفرع' : 'متدرّب';
  const workspaceLabel = isAdmin ? 'مساحة عمل مدير النظام' : isManager ? 'مساحة عمل الفرع' : 'مساحة المتدرّب';

  const signOut = () => {
    setProfileOpen(false);
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar${menuOpen ? ' is-open' : ''}`} aria-label="التنقل الرئيسي">
        <div className="brand-block">
          <NavLink className="brand-logo-link" to={homePath} aria-label="الصفحة الرئيسية لبوابة التعلُّم">
            <img className="brand-logo" src={logo} alt="شعار صيدليات الأسرة" />
          </NavLink>
          <div className="brand-title">بوابة التعلُّم — صيدليات الأسرة</div>
          <div className="brand-subtitle">
            {isAdmin ? 'مساحة عمل مدير النظام' : isManager ? 'مساحة عمل الفرع' : 'بوابة المتدرّب'}
          </div>
        </div>

        <nav className="primary-nav" aria-label="التنقل الأساسي">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}
              onClick={() => setMenuOpen(false)}
            >
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.chevron && <span className="nav-chevron">›</span>}
              {item.badge && badges[item.badge] > 0 && (
                <span className={`nav-count${item.badgeGreen ? ' nav-count-green' : ''}`}>
                  {badges[item.badge]}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-promo">
          <div className="promo-eyebrow">
            <span className="promo-dot" />
            {isAdmin ? 'نَتَعَلَّم · نَنْمُو · نَهْتَم' : 'رِحْلَتُكَ فِي التَّعَلُّم'}
          </div>
          <h2>
            {isAdmin ? (
              <>
                طوّر مهاراتك.
                <br />
                ادعم رعاية أفضل.
              </>
            ) : (
              <>
                واصل التعلُّم.
                <br />
                واصل النمو.
              </>
            )}
          </h2>
          <p>
            {isAdmin
              ? 'التعلُّم العظيم يصنع مجتمعات أكثر صحة.'
              : 'كل درس يقرّبك خطوة من رعاية أفضل لمرضاك.'}
          </p>
          <NavLink
            className="promo-link"
            to={isAdmin ? '/courses' : '/me'}
            aria-label={isAdmin ? 'استكشاف الكورسات' : 'فتح تعلُّمي'}
          >
            <Icon name="arrow" />
          </NavLink>
          <span className="promo-leaf promo-leaf-one" />
          <span className="promo-leaf promo-leaf-two" />
        </div>
        <div className="sidebar-footer">
          <Icon name="shield" />
          <span>{workspaceLabel}</span>
          <span className="footer-dot" />
        </div>
      </aside>

      <div
        className={`mobile-backdrop${menuOpen ? ' is-visible' : ''}`}
        onClick={() => setMenuOpen(false)}
      />

      <main className="main-content">
        <header className="topbar">
          <button
            className="mobile-menu-button icon-button"
            type="button"
            aria-label="فتح قائمة التنقل"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name="menu" />
          </button>
          <div className="topbar-context">
            <span className="context-dot" />
            <span>{workspaceLabel}</span>
            <span className="context-slash">/</span>
            <span className="context-current">{currentLabel}</span>
          </div>
          <button
            className="profile-button"
            type="button"
            aria-label="قائمة الملف الشخصي"
            aria-expanded={profileOpen}
            onClick={() => setProfileOpen((open) => !open)}
          >
            <span className="profile-avatar">{(user?.name ?? 'مستخدم').charAt(0)}</span>
            <span className="profile-copy">
              <strong dir="auto">{user?.name ?? 'مستخدم'}</strong>
              <small>{roleChip}</small>
            </span>
            <span className="profile-chevron">⌄</span>
          </button>
          {profileOpen && (
            <>
              <div className="profile-backdrop" onClick={() => setProfileOpen(false)} />
              <div className="profile-menu">
                <span className="profile-menu-name" dir="auto">تم تسجيل الدخول باسم {user?.name ?? 'مستخدم'}</span>
                <NavLink to="/account" onClick={() => setProfileOpen(false)}>
                  أنا
                </NavLink>
                <button type="button" onClick={signOut}>
                  تسجيل الخروج
                </button>
              </div>
            </>
          )}
        </header>

        <div className="page-content">{children}</div>
      </main>
    </div>
  );
}
