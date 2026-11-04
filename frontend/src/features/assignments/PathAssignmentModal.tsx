import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Icon } from '../../components/ui/Icons';
import { ApiError, api } from '../../services/api/client';
import type { StudentListItem, ReferenceItem, LearningPathListItem, Gender } from '../../types';

const PAGE_SIZE = 20;
const ASSIGN_BATCH_SIZE = 100;
const AVATAR_TONES = ['peach', 'green', 'rose', 'blue'] as const;
const GENDERS: Gender[] = ['FEMALE', 'MALE'];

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

export interface PathAssignmentReport {
  title: string;
  assigned: number;
  alreadyAssigned: number;
  failures: string[];
}

interface PathAssignmentModalProps {
  target: LearningPathListItem | null;
  onClose: () => void;
  onSuccess: (report: PathAssignmentReport) => void;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  const value = parts.map((part) => part[0]?.toUpperCase() ?? '').join('');
  return value || '?';
}

function toneFor(id: string) {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) sum += id.charCodeAt(index);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}

function messageOf(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.message) return error.message;
  return fallback;
}

function toggled<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/**
 * Enhanced path assignment modal supporting both specific user selection
 * and category-based selection (Branch/Job) with mixed capability.
 */
export default function PathAssignmentModal({
  target,
  onClose,
  onSuccess,
}: PathAssignmentModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  // User search state
  const [userTerm, setUserTerm] = useState('');
  const [users, setUsers] = useState<StudentListItem[]>([]);
  const [userTotal, setUserTotal] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const [userLoading, setUserLoading] = useState(false);
  const [userError, setUserError] = useState('');

  // Reference data (branches, jobs)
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
        setReferenceError(messageOf(err, 'تعذّر تحميل قوائم الفروع والوظائف.'));
        setReferenceState('error');
      });
  }, [target, referenceState]);

  // Load assigned user IDs for this path
  useEffect(() => {
    if (!target) return;
    
    const loadAssignedIds = async () => {
      try {
        const userIds = await api.getLearningPathAssignedUsers(target.id);
        setAssignedUserIds(new Set(userIds));
        setAssignedReady(true);
      } catch (err) {
        console.error('Failed to load assigned user IDs:', err);
        setAssignedUserIds(new Set());
        setAssignedReady(true);
      }
    };
    
    loadAssignedIds();
  }, [target]);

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
        if (seq !== requestSeq.current) return;
        // Filter out users who are already assigned to this path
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
        setUserError(messageOf(err, 'تعذّر تحميل قائمة المتدرّبين.'));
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

  const togglePicked = (student: StudentListItem) => {
    const picked = draftCriteria.picked.some((item) => item.id === student.id);
    if (!picked && draftCriteria.picked.length >= ASSIGN_BATCH_SIZE) {
      setUserError(`الحد الأقصى للتعيين في العملية الواحدة: ${ASSIGN_BATCH_SIZE} متدرّب.`);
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

  /**
   * Resolve category filters into actual users by querying each selected
   * branch/job group and unioning the results.
   */
  const resolveCriteria = async (targetCriteria: Criteria) => {
    const matched = new Map<string, StudentListItem>();
    let tooMany = false;

    // Add individually picked users first
    for (const student of targetCriteria.picked) {
      matched.set(student.id, student);
    }

    // Query each branch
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

    // Query each job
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

    // Query each gender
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
      // Resolve all criteria into actual users
      const { users: resolved, tooMany } = await resolveCriteria(draftCriteria);

      if (resolved.length === 0) {
        setUserError('لا يوجد متدرّبون نشطون يطابقون اختيارك.');
        setResolving(false);
        return;
      }

      if (tooMany || resolved.length > ASSIGN_BATCH_SIZE) {
        setUserError(
          `يطابق هذا الاختيار أكثر من ${ASSIGN_BATCH_SIZE} متدرّب نشط. قلّل المجموعات أو اختر المتدرّبين بشكل فردي.`,
        );
        setResolving(false);
        return;
      }

      setResolving(false);

      // Now perform the actual assignment
      setBusy(true);
      setProgress(`جارٍ تعيين المسار التعليمي لعدد ${resolved.length} متدرّب…`);

      const userIds = resolved.map((user) => user.id);
      const report: PathAssignmentReport = {
        title: target.name,
        assigned: 0,
        alreadyAssigned: 0,
        failures: [],
      };

      try {
        const result = await api.assignPathUsers(target.id, userIds);
        report.assigned = result.summary.assignedUsers ?? 0;
        report.alreadyAssigned = result.summary.alreadyInPathCourses ?? 0;
      } catch (err) {
        if (err instanceof ApiError) {
          report.failures.push(messageOf(err, 'تعذّر التعيين'));
        } else {
          report.failures.push('تعذّر تعيين المسار التعليمي للمتدرّبين المحدّدين');
        }
      }

      setBusy(false);
      setProgress('');
      onSuccess(report);
    } catch (err) {
      setResolving(false);
      setBusy(false);
      setUserError(messageOf(err, 'تعذّر تحميل المتدرّبين المطابقين للاختيار.'));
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
      aria-labelledby="pathAssignTitle"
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
            <Icon name="users" />
          </span>
          <div className="cas-heading">
            <div className="cas-eyebrow">تعيين المسار التعليمي</div>
            <h2 id="pathAssignTitle">تعيين «<bdi dir="auto">{target?.name || 'المسار التعليمي'}</bdi>»</h2>
            <p className="dialog-intro">
              حدّد متدرّبين بعينهم، أو اختر فئات، أو اجمع بينهما لتعيين هذا المسار التعليمي.
            </p>
          </div>
          <button
            type="button"
            className="cas-close"
            onClick={handleCancel}
            disabled={busy || resolving}
            aria-label="إغلاق نافذة التعيين"
          >
            <Icon name="close" />
          </button>
        </header>

        {target && (
          <div className="cas-context">
            <span className="cas-context-art">
              <Icon name="path" />
            </span>
            <div className="cas-context-copy">
              <span>المسار التعليمي المراد تعيينه</span>
              <strong dir="auto">{target.name}</strong>
              <small>{`${target.courseCount} كورس في هذا المسار`}</small>
            </div>
            <span className="cas-context-duration">
              <Icon name="users" />
              {`${target.assignedStudentCount} متدرّب`}
            </span>
          </div>
        )}

        <div className="cas-body">
        <section className="cas-panel">
          <div className="cas-panel-head">
            <div className="cas-panel-heading">
              <div className="cas-panel-title-line">
                <h3>متدرّبون محدّدون</h3>
                <span className="cas-count-pill">
                  {draftCriteria.picked.length} متدرّب محدّد · الحد الأقصى {ASSIGN_BATCH_SIZE}
                </span>
              </div>
              <p>ابحث واختر المتدرّبين بشكل فردي.</p>
            </div>
          </div>

          <label className="cas-search">
            <Icon name="search" />
            <input
              name="pathAssignmentUserSearch"
              type="search"
              dir="auto"
              autoComplete="off"
              placeholder="ابحث بالاسم…"
              // readOnly stops Chrome from offering its saved-email autofill here.
              readOnly
              onFocus={(event) => event.target.removeAttribute('readonly')}
              value={userTerm}
              onChange={(event) => setUserTerm(event.target.value)}
            />
          </label>

          <div className="cas-list">
            {userLoading && users.length === 0 ? (
              <div className="cas-list-note">جارٍ تحميل المتدرّبين…</div>
            ) : users.length === 0 ? (
              <div className="cas-no-results">
                <span className="cas-no-results-icon">
                  <Icon name="search" />
                </span>
                <strong>لا توجد نتائج</strong>
                <p>جرّب اسمًا أو عبارة بحث أخرى.</p>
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
                      <bdi dir="auto">{initials(user.name)}</bdi>
                    </span>
                    <span className="cas-row-main">
                      <span className="cas-row-name" dir="auto">{user.name}</span>
                      <span className="cas-row-detail">
                        <span className="cas-row-meta"><bdi dir="auto">{user.job?.name ?? '—'}</bdi></span>
                        <span className="cas-meta-dot" />
                        <span className="cas-row-meta"><bdi dir="auto">{user.branch?.name ?? '—'}</bdi></span>
                      </span>
                    </span>
                    <span className="cas-row-trailing">
                      <span className="cas-role-chip" dir="auto">{user.job?.name ?? '—'}</span>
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
                {userLoading ? 'جارٍ التحميل…' : `تحميل المزيد: ${userTotal - users.length} متدرّب`}
              </button>
            )}
          </div>
        </section>

        {/* Category Filters */}
        <div className="cco-groups">
          <section className="cco-group">
            <h3>
              الفروع <span>{branches.length} خيار</span>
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
                  <span dir="auto">{branch.name}</span>
                </label>
              ))}
              {referenceState === 'loading' && (
                <p className="ccm-panel-empty">جارٍ تحميل الفروع…</p>
              )}
            </div>
          </section>

          <section className="cco-group">
            <h3>
              الوظائف <span>{jobs.length} خيار</span>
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
                  <span dir="auto">{job.name}</span>
                </label>
              ))}
              {referenceState === 'loading' && (
                <p className="ccm-panel-empty">جارٍ تحميل الوظائف…</p>
              )}
            </div>
          </section>

          <section className="cco-group">
            <h3>
              النوع <span>{GENDERS.length} خيار</span>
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
                  <span className="cco-gender">{gender === 'MALE' ? 'ذكر' : 'أنثى'}</span>
                </label>
              ))}
            </div>
          </section>
        </div>

        <p className="cco-note">
          تُحدَّد قائمة المتدرّبين النشطين في المجموعات عند التعيين. الحد الأقصى {ASSIGN_BATCH_SIZE}{' '}
          متدرّب في العملية الواحدة. تُدمج الفئات مع المتدرّبين المحدّدين فرديًا.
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
              ? `${totalSelected} اختيار`
              : 'لم يُحدَّد أي اختيار بعد'}
          </span>
        </div>
        <div className="cas-footer-actions">
          <button
            type="button"
            className="cas-btn cas-btn-secondary"
            onClick={handleCancel}
            disabled={busy || resolving}
          >
            إلغاء
          </button>
          <button
            type="button"
            className="cas-btn cas-btn-primary"
            onClick={() => void saveAssignment()}
            disabled={busy || resolving}
          >
            <Icon name="check" />
            <span>{busy ? progress : resolving ? 'جارٍ تحديد المتدرّبين…' : 'تعيين'}</span>
          </button>
        </div>
      </footer>
      </div>
    </dialog>
  );
}
