import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import WhatsAppButton from '../components/ui/WhatsAppButton';
import { useToast } from '../components/ui/Toast';
import { notifyDataChanged } from '../lib/events';
import type {
  AccountRequestItem,
  AccountRequestStatus,
  PaginationMeta,
  StudentDetail,
  StudentListItem,
  UserStatus,
} from '../types';

const PAGE_SIZE = 10;
const AVATAR_TONES = ['avatar-peach', 'avatar-sage', 'avatar-rose'];

type Tab = 'directory' | 'requests';
type StatusFilter = 'ALL' | UserStatus;

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'SUSPENDED', label: 'Suspended' },
];

const STATUS_META: Record<UserStatus, { label: string; tone: string }> = {
  ACTIVE: { label: 'Active', tone: 'active' },
  INACTIVE: { label: 'Inactive', tone: 'inactive' },
  SUSPENDED: { label: 'Suspended', tone: 'suspended' },
};

const REQUEST_STATUS_META: Record<AccountRequestStatus, { label: string; tone: string }> = {
  EMAIL_UNVERIFIED: { label: 'Email unverified', tone: 'unverified' },
  PENDING_APPROVAL: { label: 'Awaiting approval', tone: 'pending' },
  REJECTED: { label: 'Rejected', tone: 'rejected' },
  INVITATION_SENT: { label: 'Invitation sent', tone: 'sent' },
  COMPLETED: { label: 'Completed', tone: 'completed' },
};

const REQUEST_STATUSES: AccountRequestStatus[] = [
  'PENDING_APPROVAL',
  'EMAIL_UNVERIFIED',
  'REJECTED',
  'INVITATION_SENT',
  'COMPLETED',
];

function initials(name: string) {
  return name
    .split(' ')
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function genderLabel(gender: string) {
  return gender.charAt(0) + gender.slice(1).toLowerCase();
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatTimestamp(value: string) {
  return new Date(value).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function UsersPage() {
  const { show, toastNode } = useToast();

  const [tab, setTab] = useState<Tab>('directory');

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<StudentListItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [counts, setCounts] = useState<Record<StatusFilter, number>>({
    ALL: 0,
    ACTIVE: 0,
    INACTIVE: 0,
    SUSPENDED: 0,
  });

  const [reqStatus, setReqStatus] = useState<AccountRequestStatus>('PENDING_APPROVAL');
  const [requests, setRequests] = useState<AccountRequestItem[]>([]);
  const [reqMeta, setReqMeta] = useState<PaginationMeta | null>(null);
  const [reqLoading, setReqLoading] = useState(true);
  const [reqPage, setReqPage] = useState(1);
  const [pendingCount, setPendingCount] = useState(0);

  const [busyId, setBusyId] = useState('');

  const [detailId, setDetailId] = useState('');
  const [detail, setDetail] = useState<StudentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const detailRef = useRef<HTMLDialogElement>(null);

  const [promoteEmail, setPromoteEmail] = useState('');
  const [promoteError, setPromoteError] = useState('');
  const promoteRef = useRef<HTMLDialogElement>(null);

  const [requestDialog, setRequestDialog] = useState<AccountRequestItem | null>(null);
  const requestRef = useRef<HTMLDialogElement>(null);

  // Email update dialog
  const [emailDialogId, setEmailDialogId] = useState('');
  const [emailDialogName, setEmailDialogName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [emailWasSet, setEmailWasSet] = useState(false);
  const [emailError, setEmailError] = useState('');
  const emailRef = useRef<HTMLDialogElement>(null);

  // Password reset dialog
  const [passwordDialogId, setPasswordDialogId] = useState('');
  const [passwordDialogName, setPasswordDialogName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const passwordRef = useRef<HTMLDialogElement>(null);

  /* Directory counts per status. */
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.listStudents({ pageSize: 1 }),
      api.listStudents({ status: 'ACTIVE', pageSize: 1 }),
      api.listStudents({ status: 'INACTIVE', pageSize: 1 }),
      api.listStudents({ status: 'SUSPENDED', pageSize: 1 }),
    ])
      .then(([all, active, inactive, suspended]) => {
        if (cancelled) return;
        setCounts({
          ALL: all.meta.total,
          ACTIVE: active.meta.total,
          INACTIVE: inactive.meta.total,
          SUSPENDED: suspended.meta.total,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reload]);

  /* Debounced directory search. */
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
      .listStudents({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        search: search || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (cancelled) return;
        setRows(result.students);
        setMeta(result.meta);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load users.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, search, page, reload]);

  /* Account requests list. */
  const loadRequests = useCallback(async (status: AccountRequestStatus, targetPage: number) => {
    setReqLoading(true);
    try {
      const result = await api.listAccountRequests({
        status,
        page: targetPage,
        pageSize: PAGE_SIZE,
      });
      setRequests(result.requests);
      setReqMeta(result.meta);
    } catch {
      setRequests([]);
      setReqMeta(null);
    } finally {
      setReqLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests(reqStatus, reqPage);
  }, [reqStatus, reqPage, reload, loadRequests]);

  useEffect(() => {
    let cancelled = false;
    api
      .accountRequestCount('PENDING_APPROVAL')
      .then((result) => {
        if (!cancelled) setPendingCount(result.meta.total);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reload]);

  /* Detail dialog --------------------------------------------------------- */
  const openDetail = async (id: string) => {
    setDetailId(id);
    setDetail(null);
    setConfirmDelete(false);
    setDetailLoading(true);
    detailRef.current?.showModal();
    try {
      const result = await api.getStudent(id);
      setDetail(result.student);
    } catch (err) {
      show(err instanceof Error ? err.message : 'That user could not be loaded.', 'error');
      detailRef.current?.close();
      setDetailId('');
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    detailRef.current?.close();
    setDetailId('');
    setDetail(null);
    setConfirmDelete(false);
  };

  const activateStudent = async (id: string) => {
    setBusyId(id);
    try {
      await api.activateStudent(id);
      show('Account activated. The user can sign in now.');
      notifyDataChanged();
      setReload((current) => current + 1);
      if (detailId === id) {
        const refreshed = await api.getStudent(id).catch(() => null);
        if (refreshed) setDetail(refreshed.student);
      }
    } catch (err) {
      show(err instanceof Error ? err.message : 'That account could not be activated.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const removeStudent = async (id: string) => {
    setBusyId(id);
    try {
      await api.deleteStudent(id);
      show('User removed.');
      notifyDataChanged();
      closeDetail();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'That user could not be removed.', 'error');
    } finally {
      setBusyId('');
    }
  };

  /* Promote to administrator --------------------------------------------- */
  const openPromote = () => {
    setPromoteEmail(detail?.email ?? '');
    setPromoteError('');
    promoteRef.current?.showModal();
  };

  const closePromote = () => {
    promoteRef.current?.close();
    setPromoteEmail('');
    setPromoteError('');
  };

  const submitPromote = async () => {
    if (!detail) return;
    const email = promoteEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setPromoteError('Enter a valid email address for the new administrator.');
      return;
    }

    setBusyId(detail.id);
    try {
      await api.promoteStudent(detail.id, email);
      show(`${detail.name} was promoted to administrator.`, 'success');
      notifyDataChanged();
      closePromote();
      closeDetail();
      setReload((current) => current + 1);
    } catch (err) {
      setPromoteError(
        err instanceof Error ? err.message : 'That user could not be promoted.',
      );
    } finally {
      setBusyId('');
    }
  };

  /* Email update ---------------------------------------------------------- */
  const openEmailDialog = () => {
    if (!detail) return;
    setEmailDialogId(detail.id);
    setEmailDialogName(detail.name);
    setNewEmail(detail.email ?? '');
    setEmailWasSet(Boolean(detail.email));
    setEmailError('');
    emailRef.current?.showModal();
  };

  const closeEmailDialog = () => {
    emailRef.current?.close();
    setEmailDialogId('');
    setEmailDialogName('');
    setNewEmail('');
    setEmailWasSet(false);
    setEmailError('');
  };

  const submitEmail = async () => {
    const email = newEmail.trim();
    if (!email) {
      setEmailError('Email address is required.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError('Enter a valid email address.');
      return;
    }

    setBusyId(emailDialogId);
    try {
      await api.updateStudentEmail(emailDialogId, email);
      show('Email updated successfully.', 'success');
      notifyDataChanged();
      closeEmailDialog();
      // Reload detail to show updated email
      if (detailId) {
        const result = await api.getStudent(detailId);
        setDetail(result.student);
      }
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'Failed to update email.');
    } finally {
      setBusyId('');
    }
  };

  /* Password reset -------------------------------------------------------- */
  const openPasswordDialog = () => {
    if (!detail) return;
    setPasswordDialogId(detail.id);
    setPasswordDialogName(detail.name);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
    passwordRef.current?.showModal();
  };

  const closePasswordDialog = () => {
    passwordRef.current?.close();
    setPasswordDialogId('');
    setPasswordDialogName('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
  };

  const submitPassword = async () => {
    if (newPassword.length < 8) {
      setPasswordError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }

    setBusyId(passwordDialogId);
    try {
      await api.adminResetPassword(passwordDialogId, newPassword);
      show('Password reset successfully.', 'success');
      notifyDataChanged();
      closePasswordDialog();
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Failed to reset password.');
    } finally {
      setBusyId('');
    }
  };

  /* Requests -------------------------------------------------------------- */
  const approveRequest = async (request: AccountRequestItem) => {
    setBusyId(request.id);
    try {
      await api.approveAccountRequest(request.id);
      show(`${request.name}'s account was approved.`);
      notifyDataChanged();
      setRequestDialog(null);
      requestRef.current?.close();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'That request could not be approved.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const openRequest = (request: AccountRequestItem) => {
    setRequestDialog(request);
    requestRef.current?.showModal();
  };

  const closeRequest = () => {
    requestRef.current?.close();
    setRequestDialog(null);
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setStatusFilter('ALL');
    setPage(1);
  };

  const total = meta?.total ?? 0;
  const pageCount = Math.max(1, meta?.pageCount ?? 1);
  const start = (page - 1) * PAGE_SIZE;
  const reqTotal = reqMeta?.total ?? 0;
  const reqPageCount = Math.max(1, reqMeta?.pageCount ?? 1);

  return (
    <>
      <section className="course-hero" aria-labelledby="usersPageTitle">
        <div className="course-hero-copy">
          <div className="course-breadcrumb">
            <Link to="/dashboard">Dashboard</Link>
            <Icon name="chevron" />
            <span>Users &amp; requests</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> ACCESS MANAGEMENT
          </div>
          <h1 id="usersPageTitle">
            Users &amp; requests<span className="title-period">.</span>
          </h1>
          <p>Manage staff accounts, review signup requests, and control who can learn.</p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="shield" />
            </span>
            Every account is approved before it can sign in.
          </div>
        </div>
        <div className="course-illustration" aria-hidden="true">
          <svg viewBox="0 0 370 190" role="img">
            <circle cx="222" cy="96" r="84" fill="#F9EFE4" />
            <circle cx="286" cy="118" r="62" fill="#E8F0E2" />
            <path d="M214 150c-24-44-11-91 21-115 5 31 1 56-21 115Z" fill="#62875E" />
            <path d="M236 138c-2-32-21-58-50-68 4 30 20 55 50 68Z" fill="#86A57A" />
            <path d="M282 150c9-38 34-60 66-62-11 31-34 53-66 62Z" fill="#477451" />
            <circle cx="150" cy="66" r="24" fill="#F6DCC0" stroke="#D8A97F" strokeWidth="2" />
            <circle cx="96" cy="86" r="18" fill="#FBE3CC" stroke="#DDA66B" strokeWidth="2" />
            <circle cx="196" cy="86" r="18" fill="#DDE8D8" stroke="#91B07F" strokeWidth="2" />
            <path d="M112 122a40 40 0 0 1 76 0Z" fill="#E7F0E2" stroke="#7FA471" strokeWidth="2" />
            <path d="M64 138a34 34 0 0 1 64 0Z" fill="#FFF3E6" stroke="#E5B98A" strokeWidth="2" />
            <path d="M170 138a34 34 0 0 1 64 0Z" fill="#EDF4E9" stroke="#91B07F" strokeWidth="2" />
            <path d="M150 42v-12M96 62v-10M196 62v-10" stroke="#BBA58E" strokeWidth="3" strokeLinecap="round" />
            <circle cx="150" cy="24" r="5" fill="#E97832" />
            <circle cx="90" cy="46" r="4" fill="#D7AC7E" />
            <circle cx="202" cy="46" r="4" fill="#91B07F" />
          </svg>
        </div>
      </section>

      <div className="up-tabs" role="tablist" aria-label="Users sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'directory'}
          className={`up-tab${tab === 'directory' ? ' is-active' : ''}`}
          onClick={() => setTab('directory')}
        >
          <Icon name="users" />
          Directory <span className="up-tab-count">{counts.ALL}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'requests'}
          className={`up-tab${tab === 'requests' ? ' is-active' : ''}`}
          onClick={() => setTab('requests')}
        >
          <Icon name="plus-user" />
          Requests
          {pendingCount > 0 && <span className="up-tab-count up-tab-count-green">{pendingCount}</span>}
        </button>
      </div>

      {error && (
        <div className="dashboard-error" role="alert">
          <Icon name="close" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'directory' ? (
        <section className="course-panel" aria-label="User directory">
          <div className="course-toolbar">
            <div className="course-filters" role="group" aria-label="Filter users by status">
              {STATUS_FILTERS.map((filter) => {
                const selected = statusFilter === filter.value;
                return (
                  <button
                    key={filter.value}
                    type="button"
                    className={`filter-chip${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setStatusFilter(filter.value);
                      setPage(1);
                    }}
                  >
                    {filter.label} <span>{counts[filter.value]}</span>
                  </button>
                );
              })}
            </div>
            <div className="course-toolbar-actions">
              <label className="course-search" htmlFor="userSearch">
                <Icon name="search" />
                <input
                  id="userSearch"
                  type="search"
                  placeholder="Search name or phone..."
                  autoComplete="off"
                  maxLength={120}
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                />
              </label>
            </div>
          </div>

          <div className="course-table" aria-live="polite">
            <div className="up-table-head" aria-hidden="true">
              <span>User</span>
              <span>Branch</span>
              <span>Job</span>
              <span>Status</span>
              <span className="up-heading-end">Actions</span>
            </div>

            {loading ? (
              <div className="requests-loading">Loading users…</div>
            ) : rows.length > 0 ? (
              <div className="up-rows">
                {rows.map((student, index) => {
                  const status = STATUS_META[student.status];
                  return (
                    <article key={student.id} className="up-row">
                      <div className="up-person">
                        <span className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                          {initials(student.name)}
                        </span>
                        <div className="up-person-copy">
                          <strong>{student.name}</strong>
                          <span>{student.phone}</span>
                        </div>
                      </div>
                      <div className="up-cell up-branch">
                        <Icon name="shield" />
                        <span>{student.branch?.name ?? '—'}</span>
                      </div>
                      <div className="up-cell up-job">
                        <Icon name="user" />
                        <span>{student.job?.name ?? '—'}</span>
                      </div>
                      <div className="up-status-cell">
                        <span className={`up-status up-status-${status.tone}`}>{status.label}</span>
                      </div>
                      <div className="up-actions">
                        <button
                          type="button"
                          className="course-action action-review"
                          onClick={() => void openDetail(student.id)}
                        >
                          <Icon name="eye" />
                          <span>View</span>
                        </button>
                        {student.status !== 'ACTIVE' && (
                          <button
                            type="button"
                            className="course-action action-accept"
                            disabled={busyId === student.id}
                            onClick={() => void activateStudent(student.id)}
                          >
                            <Icon name="check" />
                            <span>Activate</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="course-empty-state">
                <span className="empty-state-icon">
                  <Icon name="search" />
                </span>
                <strong>No users found</strong>
                <p>Try a different name, phone number, or status filter.</p>
                <button type="button" className="clear-filters-button" onClick={clearFilters}>
                  Clear search and filters
                </button>
              </div>
            )}

            <footer className="course-table-footer">
              <span>
                {total === 0
                  ? 'No users match your search'
                  : `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, total)} of ${total} user${total === 1 ? '' : 's'}`}
              </span>
              {total > 0 && (
                <nav className="pagination" aria-label="User list pages">
                  <button
                    type="button"
                    className="page-control"
                    aria-label="Previous page"
                    disabled={page <= 1}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                  >
                    <Icon name="chevron-left" />
                  </button>
                  <div className="page-buttons">
                    {Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => (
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
                    aria-label="Next page"
                    disabled={page >= pageCount}
                    onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                  >
                    <Icon name="chevron" />
                  </button>
                </nav>
              )}
            </footer>
          </div>
        </section>
      ) : (
        <section className="course-panel" aria-label="Account requests">
          <div className="course-toolbar">
            <div className="course-filters" role="group" aria-label="Filter requests by status">
              {REQUEST_STATUSES.map((value) => {
                const selected = reqStatus === value;
                return (
                  <button
                    key={value}
                    type="button"
                    className={`filter-chip${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setReqStatus(value);
                      setReqPage(1);
                    }}
                  >
                    {REQUEST_STATUS_META[value].label}
                  </button>
                );
              })}
            </div>
          </div>

          {reqLoading ? (
            <div className="requests-loading">Loading requests…</div>
          ) : requests.length > 0 ? (
            <div className="request-list" aria-live="polite">
              {requests.map((request, index) => (
                <article className="request-row" key={request.id}>
                  <div className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                    {initials(request.name)}
                  </div>
                  <div className="request-person">
                    <strong>{request.name}</strong>
                    <span>
                      {request.job?.name ?? '—'} <i>·</i> {request.branch?.name ?? '—'}
                    </span>
                    <small>Requested {formatTimestamp(request.requestedAt)}</small>
                  </div>
                  <span className={`up-status up-status-${REQUEST_STATUS_META[request.status].tone}`}>
                    {REQUEST_STATUS_META[request.status].label}
                  </span>
                  <div className="request-actions">
                    <button
                      type="button"
                      className="button button-outline"
                      onClick={() => openRequest(request)}
                    >
                      <Icon name="eye" />
                      View
                    </button>
                    {request.status === 'PENDING_APPROVAL' && (
                      <button
                        type="button"
                        className="button button-accept"
                        disabled={busyId === request.id}
                        onClick={() => void approveRequest(request)}
                      >
                        <Icon name="check" />
                        Accept
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-requests">
              <span className="empty-icon">
                <Icon name="check" />
              </span>
              <strong>Nothing here</strong>
              <p>There are no requests with this status.</p>
            </div>
          )}

          <footer className="course-table-footer">
            <span>
              {reqTotal === 0
                ? 'No requests to show'
                : `Showing ${(reqPage - 1) * PAGE_SIZE + 1}–${Math.min(reqPage * PAGE_SIZE, reqTotal)} of ${reqTotal} request${reqTotal === 1 ? '' : 's'}`}
            </span>
            {reqTotal > 0 && (
              <nav className="pagination" aria-label="Request list pages">
                <button
                  type="button"
                  className="page-control"
                  aria-label="Previous page"
                  disabled={reqPage <= 1}
                  onClick={() => setReqPage((current) => Math.max(1, current - 1))}
                >
                  <Icon name="chevron-left" />
                </button>
                <div className="page-buttons">
                  {Array.from({ length: reqPageCount }, (_, index) => index + 1).map((number) => (
                    <button
                      key={number}
                      type="button"
                      className={`page-number${reqPage === number ? ' is-active' : ''}`}
                      aria-current={reqPage === number ? 'page' : undefined}
                      onClick={() => setReqPage(number)}
                    >
                      {number}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="page-control"
                  aria-label="Next page"
                  disabled={reqPage >= reqPageCount}
                  onClick={() => setReqPage((current) => Math.min(reqPageCount, current + 1))}
                >
                  <Icon name="chevron" />
                </button>
              </nav>
            )}
          </footer>
        </section>
      )}

      <footer className="page-footer">
        <span>Pharmacy Learning Portal</span>
        <span>
          <i /> Access is approved, never assumed
        </span>
      </footer>

      <dialog
        ref={detailRef}
        className="request-dialog"
        onClose={() => {
          setDetailId('');
          setDetail(null);
          setConfirmDelete(false);
        }}
      >
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="user" />
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={closeDetail}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          {detailLoading || !detail ? (
            <div className="requests-loading">Loading user…</div>
          ) : (
            <>
              <div className="dialog-user">
                <span className="request-avatar avatar-peach">{initials(detail.name)}</span>
                <div>
                  <strong>{detail.name}</strong>
                </div>
              </div>

              <dl className="detail-grid">
                <div>
                  <dt>Phone</dt>
                  <dd>{detail.phone}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{detail.email ?? '—'}</dd>
                </div>
                <div>
                  <dt>Branch</dt>
                  <dd>{detail.branch?.name ?? '—'}</dd>
                </div>
                <div>
                  <dt>Job</dt>
                  <dd>{detail.job?.name ?? '—'}</dd>
                </div>
                <div>
                  <dt>Join Date</dt>
                  <dd>{formatDate(detail.createdAt)}</dd>
                </div>
              </dl>

              <div className="dialog-user-contact">
                <WhatsAppButton phoneNumber={detail.phone} label="Contact on WhatsApp" />
              </div>

              {/* Email and password management buttons */}
              <div className="dialog-user-actions">
                {!detail.email && (
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={openEmailDialog}
                  >
                    <Icon name="mail" />
                    Add email
                  </button>
                )}
                {detail.email && (
                  <button
                    type="button"
                    className="button button-outline"
                    onClick={openEmailDialog}
                  >
                    <Icon name="edit" />
                    Change email
                  </button>
                )}
                <button
                  type="button"
                  className="button button-outline"
                  onClick={openPasswordDialog}
                >
                  <Icon name="lock" />
                  Reset password
                </button>
              </div>

              {confirmDelete && (
                <p className="sp-replace-warning">
                  <Icon name="close" />
                  Removing this user is permanent and will fail if they still have training
                  history. Deactivate instead when in doubt.
                </p>
              )}
            </>
          )}
        </div>
        <div className="dialog-actions">
          {detail && detail.status !== 'ACTIVE' && (
            <button
              type="button"
              className="button button-accept"
              disabled={busyId === detail.id}
              onClick={() => void activateStudent(detail.id)}
            >
              <Icon name="check" />
              Activate
            </button>
          )}
          {detail && (
            <button
              type="button"
              className="button button-promote"
              onClick={openPromote}
            >
              <Icon name="shield" />
              Promote
            </button>
          )}
          {detail &&
            (confirmDelete ? (
              <button
                type="button"
                className="button button-remove"
                disabled={busyId === detail.id}
                onClick={() => void removeStudent(detail.id)}
              >
                <Icon name="trash" />
                Confirm removal
              </button>
            ) : (
              <button
                type="button"
                className="button button-outline is-danger"
                onClick={() => setConfirmDelete(true)}
              >
                <Icon name="trash" />
                Remove
              </button>
            ))}
          <button type="button" className="button button-outline" onClick={closeDetail}>
            Close
          </button>
        </div>
      </dialog>

      <dialog ref={promoteRef} className="request-dialog promote-dialog" onClose={closePromote}>
        <div className="dialog-header">
          <div className="dialog-mark promote-mark">
            <Icon name="shield" />
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={closePromote}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">PROMOTE TO ADMIN</div>
          <h2>Give admin access</h2>
          <p className="dialog-intro">
            {detail
              ? `${detail.name} will become an administrator. Admins sign in with an email address, so choose one for this account.`
              : 'Choose an email address for this administrator.'}
          </p>
          <label className="promote-field" htmlFor="promoteEmail">
            <span>Administrator email</span>
            <span className="promote-input">
              <Icon name="mail" />
              <input
                id="promoteEmail"
                type="email"
                inputMode="email"
                autoComplete="off"
                maxLength={254}
                placeholder="name@example.com"
                value={promoteEmail}
                onChange={(event) => {
                  setPromoteEmail(event.target.value);
                  if (promoteError) setPromoteError('');
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void submitPromote();
                  }
                }}
              />
            </span>
          </label>
          {promoteError && (
            <p className="promote-error" role="alert">
              <Icon name="close" />
              <span>{promoteError}</span>
            </p>
          )}
          <p className="dialog-note">
            <Icon name="shield" />
            The account becomes active with administrator access to courses, users and requests.
            Any training history is kept.
          </p>
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closePromote}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-promote"
            disabled={busyId === detail?.id}
            onClick={() => void submitPromote()}
          >
            <Icon name="shield" />
            Promote to admin
          </button>
        </div>
      </dialog>

      <dialog ref={requestRef} className="request-dialog" onClose={closeRequest}>
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="plus-user" />
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={closeRequest}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">ACCOUNT REQUEST</div>
          <h2>Review request</h2>
          {requestDialog && (
            <>
              <div className="dialog-user">
                <span className="request-avatar avatar-sage">{initials(requestDialog.name)}</span>
                <div>
                  <strong>{requestDialog.name}</strong>
                  <span>
                    {requestDialog.job?.name ?? '—'} · {requestDialog.branch?.name ?? '—'}
                  </span>
                </div>
                <span
                  className={`up-status up-status-${REQUEST_STATUS_META[requestDialog.status].tone}`}
                >
                  {REQUEST_STATUS_META[requestDialog.status].label}
                </span>
              </div>
              <dl className="detail-grid">
                <div>
                  <dt>Phone</dt>
                  <dd>{requestDialog.phone}</dd>
                </div>
                <div>
                  <dt>Gender</dt>
                  <dd>{genderLabel(requestDialog.gender)}</dd>
                </div>
                <div>
                  <dt>Branch</dt>
                  <dd>{requestDialog.branch?.name ?? '—'}</dd>
                </div>
                <div>
                  <dt>Job</dt>
                  <dd>{requestDialog.job?.name ?? '—'}</dd>
                </div>
                <div>
                  <dt>Requested</dt>
                  <dd>{formatTimestamp(requestDialog.requestedAt)}</dd>
                </div>
              </dl>
              {requestDialog.status === 'PENDING_APPROVAL' ? (
                <p className="dialog-note">
                  <Icon name="shield" />
                  Accepting creates the student account with the password chosen at signup, so the
                  user can sign in right away.
                </p>
              ) : (
                <p className="dialog-note">
                  <Icon name="clock" />
                  This request is {REQUEST_STATUS_META[requestDialog.status].label.toLowerCase()}.
                  Only pending requests can be approved.
                </p>
              )}
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeRequest}>
            Close
          </button>
          {requestDialog?.status === 'PENDING_APPROVAL' && (
            <button
              type="button"
              className="button button-accept"
              disabled={busyId === requestDialog.id}
              onClick={() => void approveRequest(requestDialog)}
            >
              <Icon name="check" />
              Accept account
            </button>
          )}
        </div>
      </dialog>

      {toastNode}

      {/* Email update dialog */}
      <dialog ref={emailRef} className="request-dialog" onClose={closeEmailDialog}>
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="mail" />
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={closeEmailDialog}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">EMAIL MANAGEMENT</div>
          <h2>{emailDialogName ? (emailWasSet ? 'Change email' : 'Add email') : 'Manage email'}</h2>
          <p className="dialog-note">
            {emailWasSet
              ? `Update the email address for ${emailDialogName}.`
              : `Add an email address for ${emailDialogName} so they can receive notifications.`}
          </p>
          <div className="form-field">
            <label htmlFor="user-email">Email address</label>
            <input
              id="user-email"
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="user@example.com"
            />
          </div>
          {emailError && (
            <p className="dialog-error" role="alert">
              <Icon name="close" />
              {emailError}
            </p>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeEmailDialog}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-accept"
            disabled={!newEmail.trim() || busyId === emailDialogId}
            onClick={() => void submitEmail()}
          >
            <Icon name="check" />
            {emailWasSet ? 'Update email' : 'Add email'}
          </button>
        </div>
      </dialog>

      {/* Password reset dialog */}
      <dialog ref={passwordRef} className="request-dialog" onClose={closePasswordDialog}>
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="lock" />
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={closePasswordDialog}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">PASSWORD RESET</div>
          <h2>Reset password for {passwordDialogName}</h2>
          <p className="dialog-note">
            Set a new password for this user. They will need to use this password to sign in.
          </p>
          <div className="form-field">
            <label htmlFor="user-new-password">New password</label>
            <input
              id="user-new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password"
              minLength={8}
              maxLength={128}
            />
            <small>Must be at least 8 characters.</small>
          </div>
          <div className="form-field">
            <label htmlFor="user-confirm-password">Confirm password</label>
            <input
              id="user-confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
            />
          </div>
          {passwordError && (
            <p className="dialog-error" role="alert">
              <Icon name="close" />
              {passwordError}
            </p>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closePasswordDialog}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-accept"
            disabled={!newPassword || !confirmPassword || busyId === passwordDialogId}
            onClick={() => void submitPassword()}
          >
            <Icon name="check" />
            Reset password
          </button>
        </div>
      </dialog>
    </>
  );
}
