import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { notifyDataChanged } from '../lib/events';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../contexts/AuthContext';
import type { AccountRequestItem } from '../types';

const AVATAR_TONES = ['avatar-peach', 'avatar-sage', 'avatar-rose'];

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function formatTimestamp(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate());
  const dayDiff = Math.round(
    (startOfDay(now).getTime() - startOfDay(date).getTime()) / 86_400_000,
  );
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (dayDiff === 0) return { row: `today at ${time}`, full: `Today, ${time}` };
  if (dayDiff === 1) return { row: `yesterday at ${time}`, full: `Yesterday, ${time}` };
  const day = date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  return { row: `on ${day} at ${time}`, full: `${day}, ${time}` };
}

interface Counts {
  courses: number | null;
  paths: number | null;
  pendingSubmissions: number | null;
  students: number | null;
  pendingRequests: number | null;
}

export default function Dashboard() {
  const { user } = useAuth();
  const { show, toastNode } = useToast();
  const [counts, setCounts] = useState<Counts>({
    courses: null,
    paths: null,
    pendingSubmissions: null,
    students: null,
    pendingRequests: null,
  });
  const [pending, setPending] = useState<AccountRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [dialogRequest, setDialogRequest] = useState<AccountRequestItem | null>(null);
  const [busyId, setBusyId] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const [courses, paths, submissions, students, requests] = await Promise.all([
        api.courseCount(),
        api.learningPathCount(),
        api.pendingSubmissionCount(),
        api.studentCount(),
        api.listAccountRequests({ status: 'PENDING_APPROVAL', pageSize: 50 }),
      ]);
      setCounts({
        courses: courses.meta.total,
        paths: paths.meta.total,
        pendingSubmissions: submissions.meta.total,
        students: students.meta.total,
        pendingRequests: requests.meta.total,
      });
      setPending(requests.requests);
      setError('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'The dashboard data could not be loaded.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const openRequestDialog = (request: AccountRequestItem) => {
    setDialogRequest(request);
    dialogRef.current?.showModal();
  };

  const closeRequestDialog = () => {
    dialogRef.current?.close();
    setDialogRequest(null);
  };

  const approveRequest = async (request: AccountRequestItem) => {
    if (busyId) return;
    setBusyId(request.id);
    try {
      await api.approveAccountRequest(request.id);
      closeRequestDialog();
      show(`${request.name} was approved. They can sign in now.`);
      notifyDataChanged();
      await loadDashboard();
    } catch (err) {
      show(err instanceof Error ? err.message : 'The request could not be approved.', 'error');
      await loadDashboard();
    } finally {
      setBusyId('');
    }
  };

  const firstName = (user?.name ?? 'Admin').split(' ')[0];
  const pendingRequests = counts.pendingRequests ?? 0;
  const requestWord = pendingRequests === 1 ? 'request' : 'requests';

  return (
    <>
      <section className="welcome-section" aria-labelledby="welcomeTitle">
        <div className="welcome-copy">
          <div className="eyebrow">
            <span className="eyebrow-line" /> PHARMACY LEARNING PORTAL
          </div>
          <h1 id="welcomeTitle">
            Welcome back, {firstName}
            <span className="title-period">.</span>
          </h1>
          <p>Keep your team learning, growing, and delivering better care.</p>
          <div className="welcome-meta">
            <span className="welcome-meta-icon">
              <Icon name="leaf" />
            </span>
            <span>Small steps in learning. Better outcomes in care.</span>
          </div>
        </div>
        <div className="pharmacy-art" aria-hidden="true">
          <svg viewBox="0 0 430 205" role="img">
            <defs>
              <linearGradient id="bottleFill" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#FFFFFF" />
                <stop offset="1" stopColor="#F4E6D3" />
              </linearGradient>
              <linearGradient id="orangePill" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#FF9B4C" />
                <stop offset="1" stopColor="#E97832" />
              </linearGradient>
            </defs>
            <circle cx="255" cy="100" r="90" fill="#F8EEE2" />
            <circle cx="323" cy="111" r="66" fill="#E7EEDF" />
            <path d="M236 173c-24-44-11-91 21-115 5 31 1 56-21 115Z" fill="#62875E" />
            <path d="M253 159c-2-32-21-58-50-68 4 30 20 55 50 68Z" fill="#86A57A" />
            <path d="M278 155c8-38 34-60 67-62-11 31-34 53-67 62Z" fill="#477451" />
            <path d="M300 173c17-28 44-38 70-30-18 22-42 33-70 30Z" fill="#91AC7F" />
            <path d="M218 174c-4-24-22-42-44-43 6 23 21 38 44 43Z" fill="#527B4A" />
            <path d="M90 155h168a8 8 0 0 1 8 8v13H98a8 8 0 0 1-8-8Z" fill="#D9E5D1" stroke="#477451" strokeWidth="2" />
            <path d="M106 157v17M117 157v17" stroke="#A4B99B" strokeWidth="2" />
            <path d="M113 132h155a8 8 0 0 1 8 8v14H121a8 8 0 0 1-8-8Z" fill="#FFFDF8" stroke="#BBA58E" strokeWidth="2" />
            <path d="M131 135v16M140 135v16" stroke="#E3D1BD" strokeWidth="2" />
            <path d="M76 110h170a8 8 0 0 1 8 8v14H84a8 8 0 0 1-8-8Z" fill="#7B4639" />
            <path d="M95 113v16M105 113v16" stroke="#A77868" strokeWidth="2" />
            <rect x="323" y="38" width="50" height="18" rx="4" fill="#E97832" />
            <path d="M329 42v10M337 42v10M345 42v10M353 42v10M361 42v10" stroke="#B9511E" strokeWidth="2" />
            <path d="M330 56h36v13l12 14v61a12 12 0 0 1-12 12h-36a12 12 0 0 1-12-12V83l12-14Z" fill="url(#bottleFill)" stroke="#D8C7B4" strokeWidth="2" />
            <rect x="320" y="94" width="57" height="38" rx="7" fill="#E97832" />
            <path d="M348 101v24M336 113h24" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" />
            <g transform="translate(291 88) rotate(-35)">
              <rect x="0" y="0" width="25" height="59" rx="13" fill="url(#orangePill)" />
              <path d="M0 29h25" stroke="#FFE4D1" strokeWidth="3" />
              <path d="M13 2v26" stroke="#D65C1D" strokeWidth="1.5" />
            </g>
            <path d="M65 99c16-32 43-45 68-42-9 27-33 45-68 42Z" fill="#477451" />
            <path d="M80 102c-2-25-19-42-41-45 3 25 18 41 41 45Z" fill="#8BAA7F" />
            <path d="M74 102 119 62" stroke="#477451" strokeWidth="3" strokeLinecap="round" />
            <path d="M269 180h112" stroke="#D8C7B4" strokeWidth="3" strokeLinecap="round" />
          </svg>
        </div>
      </section>

      {error && (
        <div className="dashboard-error" role="alert">
          <Icon name="close" />
          <span>{error}</span>
        </div>
      )}

      <section className="stats-grid" aria-label="Platform summary">
        <Link className="stat-card stat-orange" to="/courses">
          <span className="stat-icon icon-orange">
            <Icon name="book" />
          </span>
          <span className="stat-copy">
            <strong className="stat-number">{counts.courses ?? '—'}</strong>
            <span className="stat-label">Courses</span>
            <span className="stat-note">Across the platform</span>
          </span>
          <svg className="stat-corner" viewBox="0 0 24 24">
            <use href="#i-arrow" />
          </svg>
        </Link>
        <Link className="stat-card stat-green" to="/learning-paths">
          <span className="stat-icon icon-green">
            <Icon name="path" />
          </span>
          <span className="stat-copy">
            <strong className="stat-number">{counts.paths ?? '—'}</strong>
            <span className="stat-label">Learning paths</span>
            <span className="stat-note">Structured journeys</span>
          </span>
          <svg className="stat-corner" viewBox="0 0 24 24">
            <use href="#i-arrow" />
          </svg>
        </Link>
        <Link className="stat-card stat-cream" to="/submissions">
          <span className="stat-icon icon-brown">
            <Icon name="review" />
          </span>
          <span className="stat-copy">
            <strong className="stat-number">{counts.pendingSubmissions ?? '—'}</strong>
            <span className="stat-label">Review submissions</span>
            <span className="stat-note note-orange">
              <Icon name="clock" />
              {counts.pendingSubmissions ?? 0} waiting for review
            </span>
          </span>
          <svg className="stat-corner" viewBox="0 0 24 24">
            <use href="#i-arrow" />
          </svg>
        </Link>
        <Link className="stat-card stat-sage" to="/users">
          <span className="stat-icon icon-soft-green">
            <Icon name="users" />
          </span>
          <span className="stat-copy">
            <strong className="stat-number">{counts.students ?? '—'}</strong>
            <span className="stat-label">Users</span>
            <span className="stat-note note-green">
              <Icon name="plus-user" />
              {pendingRequests} new {requestWord}
            </span>
          </span>
          <svg className="stat-corner" viewBox="0 0 24 24">
            <use href="#i-arrow" />
          </svg>
        </Link>
      </section>

      <section className="quick-section" aria-labelledby="quickTitle">
        <div className="section-heading">
          <div>
            <div className="section-kicker">
              <span className="section-kicker-mark">✦</span> WORKSPACE SHORTCUTS
            </div>
            <h2 id="quickTitle">Quick navigation</h2>
            <p>Jump straight into the work that matters.</p>
          </div>
          <span className="shortcut-hint">
            <Icon name="arrow" /> Your essential tools, one click away
          </span>
        </div>
        <div className="quick-grid">
          <Link className="quick-card quick-orange" to="/courses">
            <span className="quick-icon">
              <Icon name="book" />
            </span>
            <span className="quick-card-body">
              <strong>Manage courses</strong>
              <span>Create, edit, and organize training for your pharmacy team.</span>
              <em>
                Open courses <Icon name="arrow" />
              </em>
            </span>
            <span className="quick-arrow">
              <Icon name="arrow" />
            </span>
          </Link>
          <Link className="quick-card quick-green" to="/learning-paths">
            <span className="quick-icon">
              <Icon name="path" />
            </span>
            <span className="quick-card-body">
              <strong>Build learning paths</strong>
              <span>Group courses into structured learning journeys.</span>
              <em>
                Explore paths <Icon name="arrow" />
              </em>
            </span>
            <span className="quick-arrow">
              <Icon name="arrow" />
            </span>
          </Link>
          <Link className="quick-card quick-sand" to="/submissions">
            <span className="quick-icon">
              <Icon name="review" />
            </span>
            <span className="quick-card-body">
              <strong>Review submissions</strong>
              <span>Evaluate work and provide useful learner feedback.</span>
              <em>
                Start reviewing <Icon name="arrow" />
              </em>
            </span>
            <span className="quick-arrow">
              <Icon name="arrow" />
            </span>
          </Link>
          <Link className="quick-card quick-brown" to="/users">
            <span className="quick-icon">
              <Icon name="users" />
            </span>
            <span className="quick-card-body">
              <strong>Manage users</strong>
              <span>Handle staff accounts, access, and approvals.</span>
              <em>
                View accounts <Icon name="arrow" />
              </em>
            </span>
            <span className="quick-arrow">
              <Icon name="arrow" />
            </span>
          </Link>
        </div>
      </section>

      <section className="requests-panel" aria-labelledby="requestsTitle">
        <div className="requests-header">
          <div className="requests-heading-left">
            <span className="requests-title-icon">
              <Icon name="plus-user" />
            </span>
            <div>
              <div className="section-kicker">ACCOUNT APPROVALS</div>
              <h2 id="requestsTitle">
                Pending account requests{' '}
                <span className="pending-count">{pendingRequests}</span>
              </h2>
              <p>Review new or not-yet-activated staff accounts.</p>
            </div>
          </div>
          <Link className="view-all-link" to="/users">
            View all requests <Icon name="arrow" />
          </Link>
        </div>

        {loading ? (
          <div className="requests-loading">Loading pending requests…</div>
        ) : pending.length > 0 ? (
          <div className="request-list" aria-live="polite">
            {pending.map((request, index) => (
              <article className="request-row" key={request.id}>
                <div className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                  {initials(request.name)}
                </div>
                <div className="request-person">
                  <strong>{request.name}</strong>
                  <span>
                    {request.job?.name ?? '—'} <i>·</i> {request.branch?.name ?? '—'}
                  </span>
                  <small>Requested {formatTimestamp(request.requestedAt).row}</small>
                </div>
                <div className="request-status">
                  <span className="status-pill">
                    <Icon name="clock" />
                    Awaiting approval
                  </span>
                </div>
                <div className="request-actions">
                  <button
                    className="button button-outline"
                    type="button"
                    onClick={() => openRequestDialog(request)}
                  >
                    <Icon name="eye" />
                    View request
                  </button>
                  <button
                    className="button button-accept"
                    type="button"
                    disabled={busyId === request.id}
                    onClick={() => void approveRequest(request)}
                  >
                    <Icon name="check" />
                    Accept
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-requests">
            <span className="empty-icon">
              <Icon name="check" />
            </span>
            <strong>All caught up!</strong>
            <p>There are no pending account requests right now.</p>
          </div>
        )}
      </section>

      <footer className="page-footer">
        <span>Pharmacy Learning Portal</span>
        <span>
          <i /> Learning better, caring better.
        </span>
      </footer>

      <dialog
        className="request-dialog"
        ref={dialogRef}
        aria-labelledby="dialogTitle"
        onClick={(event) => {
          if (event.target === dialogRef.current) closeRequestDialog();
        }}
      >
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="users" />
          </div>
          <button
            className="dialog-close icon-button"
            type="button"
            aria-label="Close request details"
            onClick={closeRequestDialog}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">ACCOUNT REQUEST DETAILS</div>
          <h2 id="dialogTitle">Review account request</h2>
          <p className="dialog-intro">
            Check the staff member&apos;s information before activating the account.
          </p>
          {dialogRequest && (
            <div className="dialog-user">
              <div className="request-avatar avatar-peach">{initials(dialogRequest.name)}</div>
              <div>
                <strong>{dialogRequest.name}</strong>
                <span>
                  {dialogRequest.job?.name ?? '—'} · {dialogRequest.branch?.name ?? '—'}
                </span>
              </div>
              <span className="status-pill">
                <Icon name="clock" />
                Pending
              </span>
            </div>
          )}
          <dl className="detail-grid">
            <div>
              <dt>Mobile number</dt>
              <dd>{dialogRequest?.phone ?? '—'}</dd>
            </div>
            <div>
              <dt>Gender</dt>
              <dd>
                {dialogRequest
                  ? dialogRequest.gender.charAt(0) +
                    dialogRequest.gender.slice(1).toLowerCase()
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>Request received</dt>
              <dd>{dialogRequest ? formatTimestamp(dialogRequest.requestedAt).full : '—'}</dd>
            </div>
          </dl>
          <p className="dialog-note">
            <Icon name="shield" />
            Accepting creates the student account with the password chosen during signup, so the
            staff member can sign in right away.
          </p>
        </div>
        <div className="dialog-actions">
          <button className="button button-outline" type="button" onClick={closeRequestDialog}>
            Close
          </button>
          <button
            className="button button-accept"
            type="button"
            disabled={!dialogRequest || busyId === dialogRequest.id}
            onClick={() => dialogRequest && void approveRequest(dialogRequest)}
          >
            <Icon name="check" />
            Accept account
          </button>
        </div>
      </dialog>

      {toastNode}
    </>
  );
}
