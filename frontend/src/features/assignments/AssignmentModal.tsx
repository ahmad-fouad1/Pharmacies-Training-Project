import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Icon } from '../../components/ui/Icons';
import { ApiError, api } from '../../services/api/client';
import type { StudentListItem, ReferenceItem, Gender } from '../../types';

const PAGE_SIZE = 20;
const ASSIGN_BATCH_SIZE = 100;
const AVATAR_TONES = ['peach', 'green', 'rose', 'blue'] as const;
const GENDERS: Gender[] = ['FEMALE', 'MALE'];

export type AssignmentKind = 'course' | 'path';

export interface AssignmentTarget {
  kind: AssignmentKind;
  id: string;
  title: string;
  description: string;
  metaLabel: string;
  metaIcon: 'calendar' | 'book' | 'path' | 'users';
}

export interface AssignmentReport {
  kind: AssignmentKind;
  title: string;
  assigned: number;
  alreadyAssigned: number;
  failures: string[];
}

interface AssignmentModalProps {
  target: AssignmentTarget | null;
  onClose: () => void;
  onSuccess: (report: AssignmentReport) => void;
}

interface Criteria {
  picked: StudentListItem[];
  branchIds: string[];
  jobIds: string[];
  genders: Gender[];
}

const EMPTY_CRITERIA: Criteria = {
  picked: [],
  branchIds: [],
  jobIds: [],
  genders: [],
};

const COPY: Record<AssignmentKind, { eyebrow: string; title: string; lede: string }> = {
  course: {
    eyebrow: 'COURSE ASSIGNMENT',
    title: 'Assign this course',
    lede: 'Select specific users, choose categories, or mix both.',
  },
  path: {
    eyebrow: 'PATH ASSIGNMENT',
    title: 'Assign this learning path',
    lede: 'Select specific users, choose categories, or mix both.',
  },
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? '').join('') || '?';
}

function toneFor(id: string) {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) sum += id.charCodeAt(index);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}

function messageOf(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function toggled<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export default function AssignmentModal({ target, onClose, onSuccess }: AssignmentModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  // User search state
  const [userTerm, setUserTerm] = useState('');
  const [users, setUsers] = useState<StudentListItem[]>([]);
  const [userTotal, setUserTotal] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const [userLoading, setUserLoading] = useState(false);
  const [userError, setUserError] = useState('');

  // Reference data
  const [branches, setBranches] = useState<ReferenceItem[]>([]);
  const [jobs, setJobs] = useState<ReferenceItem[]>([]);
  const [referenceError, setReferenceError] = useState('');
  const [referenceState, setReferenceState] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    'idle',
  );

  // Selection criteria
  const [draftCriteria, setDraftCriteria] = useState<Criteria>(EMPTY_CRITERIA);
  const [resolving, setResolving] = useState(false);

  // Assignment state
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  
  // Assigned user IDs (to filter them out from the list)
  const [assignedUserIds, setAssignedUserIds] = useState<Set<string>>(new Set());
  const [assignedReady, setAssignedReady] = useState(false);
  const requestSeq = useRef(0);

  const kind = target?.kind ?? 'course';
  const copy = COPY[kind];

  // Reset dialog when target changes
  useEffect(() => {
    if (!target) return;
    setUserTerm('');
    setUsers([]);
    setUserTotal(0);
    setUserPage(1);
    setUserLoading(true);
    setUserError('');
    setReferenceError('');
    setReferenceState('idle');
    setDraftCriteria(EMPTY_CRITERIA);
    setResolving(false);
    setAssignedUserIds(new Set());
    setAssignedReady(false);
    setProgress('');
    setBusy(false);
  }, [target]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (target && !dialog.open) dialog.showModal();
    if (!target && dialog.open) dialog.close();
  }, [target]);

  // Load users based on search term
  const loadUsers = useCallback((term: string, page: number) => {
    const seq = ++requestSeq.current;
    setUserLoading(true);
    setUserError('');
    api
      .listStudents({
        search: term || undefined,
        status: 'ACTIVE',
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        // A newer search replaced this response; discard it.
        if (seq !== requestSeq.current) return;
        // Filter out users who are already assigned to this course/path
        const filteredStudents = result.students.filter(
          (student) => !assignedUserIds.has(student.id),
        );
        setUsers((current) => (page === 1 ? filteredStudents : [...current, ...filteredStudents]));
        // Adjust total to reflect filtered count
        const filteredTotal = result.meta.total - assignedUserIds.size;
        setUserTotal(Math.max(0, filteredTotal));
        setUserPage(page);
      })
      .catch((err) => {
        if (seq !== requestSeq.current) return;
        setUserError(messageOf(err, 'The user list could not be loaded.'));
      })
      .finally(() => {
        if (seq === requestSeq.current) setUserLoading(false);
      });
  }, [assignedUserIds]);

  useEffect(() => {
    if (!target || !assignedReady) return undefined;
    const timer = window.setTimeout(() => loadUsers(userTerm.trim(), 1), 300);
    return () => window.clearTimeout(timer);
  }, [target, userTerm, assignedReady, loadUsers]);

  // Load reference data once per dialog open
  useEffect(() => {
    if (!target || referenceState !== 'idle') return;
    setReferenceState('loading');
    Promise.all([api.listBranches(), api.listJobs()])
      .then(([branchResult, jobResult]) => {
        setBranches(branchResult.branches);
        setJobs(jobResult.jobs);
        setReferenceState('ready');
      })
      .catch((err) => {
        setReferenceError(messageOf(err, 'The branch and job lists could not be loaded.'));
        setReferenceState('error');
      });
  }, [target, referenceState]);

  // Load assigned user IDs for the target (course or path)
  useEffect(() => {
    if (!target) return;
    
    const loadAssignedIds = async () => {
      try {
        let userIds: string[];
        if (target.kind === 'course') {
          const result = await api.getCourseAssignedUsers(target.id);
          userIds = result.userIds;
        } else {
          userIds = await api.getLearningPathAssignedUsers(target.id);
        }
        setAssignedUserIds(new Set(userIds));
        setAssignedReady(true);
      } catch (err) {
        console.error('Failed to load assigned user IDs:', err);
        // Don't block the dialog if this fails - just show all users
        setAssignedUserIds(new Set());
        setAssignedReady(true);
      }
    };
    
    loadAssignedIds();
  }, [target]);

  const togglePicked = (student: StudentListItem) => {
    const picked = draftCriteria.picked.some((item) => item.id === student.id);
    if (!picked && draftCriteria.picked.length >= ASSIGN_BATCH_SIZE) {
      setUserError(`Only ${ASSIGN_BATCH_SIZE} students can be assigned in one operation.`);
      return;
    }
    setUserError('');
    setDraftCriteria((current) => ({
      ...current,
      picked: picked
        ? current.picked.filter((item) => item.id !== student.id)
        : [...current.picked, student],
    }));
  };

  const resolveCriteria = async (targetCriteria: Criteria) => {
    const matched = new Map<string, StudentListItem>();
    let tooMany = false;

    for (const student of targetCriteria.picked) {
      matched.set(student.id, student);
    }

    for (const branchId of targetCriteria.branchIds) {
      if (matched.size > ASSIGN_BATCH_SIZE) break;
      const result = await api.listStudents({
        branchId,
        status: 'ACTIVE',
        page: 1,
        pageSize: ASSIGN_BATCH_SIZE,
      });
      // A single group can outgrow the page cap, which would otherwise be
      // silently truncated into a partial assignment.
      if (result.meta.total > ASSIGN_BATCH_SIZE) tooMany = true;
      for (const student of result.students) {
        matched.set(student.id, student);
      }
    }

    for (const jobId of targetCriteria.jobIds) {
      if (matched.size > ASSIGN_BATCH_SIZE) break;
      const result = await api.listStudents({
        jobId,
        status: 'ACTIVE',
        page: 1,
        pageSize: ASSIGN_BATCH_SIZE,
      });
      if (result.meta.total > ASSIGN_BATCH_SIZE) tooMany = true;
      for (const student of result.students) {
        matched.set(student.id, student);
      }
    }

    for (const gender of targetCriteria.genders) {
      if (matched.size > ASSIGN_BATCH_SIZE) break;
      const result = await api.listStudents({
        gender,
        status: 'ACTIVE',
        page: 1,
        pageSize: ASSIGN_BATCH_SIZE,
      });
      if (result.meta.total > ASSIGN_BATCH_SIZE) tooMany = true;
      for (const student of result.students) {
        matched.set(student.id, student);
      }
    }

    return { users: [...matched.values()], tooMany };
  };

  const saveAssignment = async () => {
    if (resolving || busy || !target) return;

    setResolving(true);
    setUserError('');
    setReferenceError('');

    try {
      const { users: resolved, tooMany } = await resolveCriteria(draftCriteria);

      if (resolved.length === 0) {
        setUserError('No active students match your selection.');
        setResolving(false);
        return;
      }

      if (tooMany || resolved.length > ASSIGN_BATCH_SIZE) {
        setUserError(
          `That selection matches more than ${ASSIGN_BATCH_SIZE} active students. Narrow the groups or pick individual users.`,
        );
        setResolving(false);
        return;
      }

      setResolving(false);

      setBusy(true);
      setProgress(`Assigning to ${resolved.length} student${resolved.length === 1 ? '' : 's'}…`);

      const report: AssignmentReport = {
        kind: target.kind,
        title: target.title,
        assigned: 0,
        alreadyAssigned: 0,
        failures: [],
      };

      if (target.kind === 'course') {
        for (const [index, user] of resolved.entries()) {
          setProgress(`Assigning ${index + 1} of ${resolved.length}…`);
          try {
            await api.assignCourse(user.id, target.id);
            report.assigned += 1;
          } catch (err) {
            if (
              err instanceof ApiError &&
              (err.code === 'ASSIGNMENT_ALREADY_OPEN' || err.code === 'COURSE_IN_LEARNING_PATH')
            ) {
              report.alreadyAssigned += 1;
            } else {
              report.failures.push(`${user.name}: ${messageOf(err, 'not assigned')}`);
            }
          }
        }
      } else {
        const userIds = resolved.map((user) => user.id);
        try {
          const result = await api.assignPathUsers(target.id, userIds);
          report.assigned = result.summary.assignedUsers ?? 0;
          report.alreadyAssigned = result.summary.alreadyInPathCourses ?? 0;
        } catch (err) {
          report.failures.push(messageOf(err, 'Assignment failed'));
        }
      }

      setBusy(false);
      setProgress('');
      onSuccess(report);
    } catch (err) {
      setResolving(false);
      setBusy(false);
      setUserError(messageOf(err, 'The matching students could not be loaded.'));
    }
  };

  const handleCancel = () => {
    dialogRef.current?.close();
  };

  const totalSelected =
    draftCriteria.picked.length +
    draftCriteria.branchIds.length +
    draftCriteria.jobIds.length +
    draftCriteria.genders.length;

  return (
    <dialog
      ref={dialogRef}
      className="cas-dialog"
      aria-labelledby="cas-title"
      onClick={(event) => {
        if (event.target === dialogRef.current && !busy && !resolving) {
          dialogRef.current?.close();
        }
      }}
      onCancel={(event) => {
        if (busy || resolving) event.preventDefault();
      }}
      onClose={() => {
        onClose();
      }}
    >
      <div className="cas-shell">
        <header className="cas-header">
          <span className="cas-mark">
            <Icon name={kind === 'path' ? 'path' : 'book'} />
          </span>
          <div className="cas-heading">
            <div className="cas-eyebrow">{copy.eyebrow}</div>
            <h2 id="cas-title">{copy.title}</h2>
            <p>{copy.lede}</p>
          </div>
          <button
            type="button"
            className="cas-close"
            onClick={handleCancel}
            disabled={busy || resolving}
            aria-label="Close assignment dialog"
          >
            <Icon name="close" />
          </button>
        </header>

        {target && (
          <div className="cas-context">
            <span className="cas-context-art">
              <Icon name={kind === 'path' ? 'path' : 'book'} />
            </span>
            <div className="cas-context-copy">
              <span>{kind === 'path' ? 'PATH TO ASSIGN' : 'COURSE TO ASSIGN'}</span>
              <strong>{target.title}</strong>
              <small>{target.description}</small>
            </div>
            <span className="cas-context-duration">
              <Icon name={target.metaIcon} />
              {target.metaLabel}
            </span>
          </div>
        )}

        <div className="cas-body">
          {/* Specific Users Section */}
          <section className="cas-panel">
            <div className="cas-panel-head">
              <div className="cas-panel-heading">
                <div className="cas-panel-title-line">
                  <h3>Specific users</h3>
                  <span className="cas-count-pill">
                    {draftCriteria.picked.length} picked · {ASSIGN_BATCH_SIZE} max
                  </span>
                </div>
                <p>Search and pick individual users.</p>
              </div>
            </div>

            <label className="cas-search">
              <Icon name="search" />
              <input
                type="search"
                autoComplete="off"
                placeholder="Search by name…"
                value={userTerm}
                onChange={(event) => setUserTerm(event.target.value)}
              />
            </label>

            <div className="cas-list">
              {userLoading && users.length === 0 ? (
                <div className="cas-list-note">Loading users…</div>
              ) : users.length === 0 ? (
                <div className="cas-no-results">
                  <span className="cas-no-results-icon">
                    <Icon name="search" />
                  </span>
                  <strong>No results found</strong>
                  <p>Try another name or search term.</p>
                </div>
              ) : (
                users.map((user) => {
                  const checked = draftCriteria.picked.some((item) => item.id === user.id);
                  return (
                    <label className={`cas-row${checked ? ' is-selected' : ''}`} key={user.id}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={resolving || busy}
                        onChange={() => togglePicked(user)}
                      />
                      <span className={`cas-avatar cas-avatar-${toneFor(user.id)}`}>
                        {initials(user.name)}
                      </span>
                      <span className="cas-row-main">
                        <span className="cas-row-name">{user.name}</span>
                        <span className="cas-row-detail">
                          <span className="cas-row-meta">{user.job?.name ?? '—'}</span>
                          <span className="cas-meta-dot" />
                          <span className="cas-row-meta">{user.branch?.name ?? '—'}</span>
                        </span>
                      </span>
                      <span className="cas-row-trailing">
                        <span className="cas-role-chip">{user.job?.name ?? '—'}</span>
                      </span>
                    </label>
                  );
                })
              )}
              {users.length > 0 && users.length < userTotal && (
                <button
                  type="button"
                  className="cas-load-more"
                  onClick={() => loadUsers(userTerm.trim(), userPage + 1)}
                  disabled={userLoading || resolving || busy}
                >
                  {userLoading ? 'Loading…' : `Load ${userTotal - users.length} more`}
                </button>
              )}
            </div>
          </section>

          {/* Category Filters */}
          <div className="cco-groups">
            <section className="cco-group">
              <h3>
                Branches <span>{branches.length} options</span>
              </h3>
              <div className="cco-list">
                {branches.map((branch) => (
                  <label className="cco-check" key={branch.id}>
                    <input
                      type="checkbox"
                      checked={draftCriteria.branchIds.includes(branch.id)}
                      disabled={resolving || busy}
                      onChange={() =>
                        setDraftCriteria((current) => ({
                          ...current,
                          branchIds: toggled(current.branchIds, branch.id),
                        }))
                      }
                    />
                    <span>{branch.name}</span>
                  </label>
                ))}
                {referenceState === 'loading' && (
                  <p className="ccm-panel-empty">Loading branches…</p>
                )}
              </div>
            </section>

            <section className="cco-group">
              <h3>
                Job titles <span>{jobs.length} options</span>
              </h3>
              <div className="cco-list">
                {jobs.map((job) => (
                  <label className="cco-check" key={job.id}>
                    <input
                      type="checkbox"
                      checked={draftCriteria.jobIds.includes(job.id)}
                      disabled={resolving || busy}
                      onChange={() =>
                        setDraftCriteria((current) => ({
                          ...current,
                          jobIds: toggled(current.jobIds, job.id),
                        }))
                      }
                    />
                    <span>{job.name}</span>
                  </label>
                ))}
                {referenceState === 'loading' && (
                  <p className="ccm-panel-empty">Loading job titles…</p>
                )}
              </div>
            </section>

            <section className="cco-group">
              <h3>
                Gender <span>{GENDERS.length} options</span>
              </h3>
              <div className="cco-list">
                {GENDERS.map((gender) => (
                  <label className="cco-check" key={gender}>
                    <input
                      type="checkbox"
                      checked={draftCriteria.genders.includes(gender)}
                      disabled={resolving || busy}
                      onChange={() =>
                        setDraftCriteria((current) => ({
                          ...current,
                          genders: toggled(current.genders, gender),
                        }))
                      }
                    />
                    <span className="cco-gender">{gender.toLowerCase()}</span>
                  </label>
                ))}
              </div>
            </section>
          </div>

          <p className="cco-note">
            Groups are resolved into active students when you assign. Up to {ASSIGN_BATCH_SIZE}{' '}
            students can be assigned in one operation. Categories and specific users are combined.
          </p>

          {(userError || referenceError) && (
            <p className="cas-error" role="alert">
              {userError || referenceError}
            </p>
          )}
        </div>

        <footer className="cas-footer">
          <div className="cas-footer-selection">
            <span className="cas-footer-dot" />
            <span>
              {totalSelected > 0
                ? `${totalSelected} selection${totalSelected === 1 ? '' : 's'}`
                : 'No selection yet'}
            </span>
          </div>
          <div className="cas-footer-actions">
            <button
              type="button"
              className="cas-btn cas-btn-secondary"
              onClick={handleCancel}
              disabled={busy || resolving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="cas-btn cas-btn-primary"
              onClick={() => void saveAssignment()}
              disabled={!totalSelected || busy || resolving}
            >
              <Icon name="check" />
              <span>{busy ? progress : resolving ? 'Resolving…' : 'Assign'}</span>
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
