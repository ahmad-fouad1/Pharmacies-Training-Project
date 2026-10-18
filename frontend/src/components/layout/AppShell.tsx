import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';

import { api } from '../../services/api/client';
import { DATA_CHANGED_EVENT } from '../../lib/events';
import { useAuth } from '../../contexts/AuthContext';
import { Icon } from '../ui/Icons';
import logo from '../../assets/pharmacy-logo.png';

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
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard', end: true },
  { to: '/courses', label: 'Courses', icon: 'book', chevron: true },
  { to: '/learning-paths', label: 'Learning paths', icon: 'path', chevron: true },
  { to: '/submissions', label: 'Review submissions', icon: 'review', badge: 'submissions' },
  { to: '/users', label: 'Users & requests', icon: 'users', badge: 'requests', badgeGreen: true },
];

const STUDENT_NAV: NavItem[] = [
  { to: '/me', label: 'My learning', icon: 'dashboard', end: true },
];

const PAGE_LABELS: Record<string, string> = {
  '/dashboard': 'Overview',
  '/courses': 'Courses',
  '/learning-paths': 'Learning paths',
  '/submissions': 'Review submissions',
  '/users': 'Users & requests',
  '/me': 'My learning',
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
  const isStudent = user?.role === 'STUDENT';
  const homePath = isAdmin ? '/dashboard' : '/me';
  const currentLabel = PAGE_LABELS[location.pathname]
    ?? (location.pathname.startsWith('/me/assignments/') ? 'Lesson'
      : user?.role === 'STUDENT' ? 'My learning' : 'Overview');
  const navItems = isAdmin ? ADMIN_NAV : isStudent ? STUDENT_NAV : [];

  const signOut = () => {
    setProfileOpen(false);
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
        <div className="brand-block">
          <NavLink className="brand-logo-link" to={homePath} aria-label="Pharmacy Learning Portal home">
            <img className="brand-logo" src={logo} alt="صيدليات الأسرة pharmacy logo" />
          </NavLink>
          <div className="brand-title">Pharmacy Learning Portal</div>
          <div className="brand-subtitle">{isAdmin ? 'ADMIN WORKSPACE' : 'STUDENT PORTAL'}</div>
        </div>

        <nav className="primary-nav" aria-label="Primary">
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
            {isAdmin ? 'LEARN · GROW · CARE' : 'YOUR LEARNING JOURNEY'}
          </div>
          <h2>
            {isAdmin ? (
              <>
                Grow your skills.
                <br />
                Support better care.
              </>
            ) : (
              <>
                Keep learning.
                <br />
                Keep growing.
              </>
            )}
          </h2>
          <p>
            {isAdmin
              ? 'Great learning creates healthier communities.'
              : 'Every lesson brings you closer to better care for your patients.'}
          </p>
          <NavLink
            className="promo-link"
            to={isAdmin ? '/courses' : '/me'}
            aria-label={isAdmin ? 'Explore courses' : 'Open my learning'}
          >
            <Icon name="arrow" />
          </NavLink>
          <span className="promo-leaf promo-leaf-one" />
          <span className="promo-leaf promo-leaf-two" />
        </div>
        <div className="sidebar-footer">
          <Icon name="shield" />
          <span>{isAdmin ? 'Admin workspace' : 'Student workspace'}</span>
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
            aria-label="Open navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name="menu" />
          </button>
          <div className="topbar-context">
            <span className="context-dot" />
            <span>{user?.role === 'STUDENT' ? 'Student workspace' : 'Admin workspace'}</span>
            <span className="context-slash">/</span>
            <span className="context-current">{currentLabel}</span>
          </div>
          <button
            className="profile-button"
            type="button"
            aria-label="Profile menu"
            aria-expanded={profileOpen}
            onClick={() => setProfileOpen((open) => !open)}
          >
            <span className="profile-avatar">{(user?.name ?? 'A').charAt(0).toUpperCase()}</span>
            <span className="profile-copy">
              <strong>{user?.name ?? 'User'}</strong>
              <small>{user?.role === 'ADMIN' ? 'Administrator' : 'Student'}</small>
            </span>
            <span className="profile-chevron">⌄</span>
          </button>
          {profileOpen && (
            <>
              <div className="profile-backdrop" onClick={() => setProfileOpen(false)} />
              <div className="profile-menu">
                <span className="profile-menu-name">Signed in as {user?.name ?? 'User'}</span>
                <button type="button" onClick={signOut}>
                  Sign out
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
