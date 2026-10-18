import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useToast } from '../components/ui/Toast';
import { notifyDataChanged } from '../lib/events';
import PathAssignmentModal, {
  type PathAssignmentReport,
} from '../features/assignments/PathAssignmentModal';
import type {
  CourseListItem,
  CourseStatus,
  LearningPathListItem,
  PaginationMeta,
  PathCoursesChange,
  PathDetail,
} from '../types';

const PAGE_SIZE = 10;
const MAX_PATH_COURSES = 50;
const MIN_DURATION_DAYS = 1;
const MAX_DURATION_DAYS = 365;
const PICKER_LIMIT = 40;
const PATH_TONES = ['tone-orange', 'tone-sage', 'tone-brown', 'tone-blue'];

const COURSE_STATUS_LABEL: Record<CourseStatus, string> = {
  DRAFT: 'Draft',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
};

/** One editable row inside the manage dialog. */
interface ManagedCourse {
  courseId: string;
  title: string;
  status: CourseStatus;
  defaultDurationDays: number;
  /** Blank means "no override" — the course default is used. */
  durationInput: string;
}

type NameMode = 'create' | 'rename';

function pathTone(id: string) {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) sum += id.charCodeAt(index);
  return PATH_TONES[sum % PATH_TONES.length];
}

function days(count: number) {
  return `${count} ${count === 1 ? 'day' : 'days'}`;
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function describeChanges(changes: PathCoursesChange, orderChanged: boolean) {
  const parts: string[] = [];
  if (changes.added) parts.push(`${plural(changes.added, 'course')} added`);
  if (changes.removed) parts.push(`${plural(changes.removed, 'course')} removed`);
  if (changes.durationUpdated) {
    parts.push(`${plural(changes.durationUpdated, 'duration')} updated`);
  }
  if (orderChanged) parts.push('order updated');
  return parts;
}

export default function LearningPaths() {
  const { show, toastNode } = useToast();

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<LearningPathListItem[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [totalPaths, setTotalPaths] = useState(0);

  /* Create / rename dialog -------------------------------------------------- */
  const [nameMode, setNameMode] = useState<NameMode | null>(null);
  const [nameTarget, setNameTarget] = useState<LearningPathListItem | null>(null);
  const [nameValue, setNameValue] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  const nameRef = useRef<HTMLDialogElement>(null);

  /* Manage dialog ----------------------------------------------------------- */
  const [manageId, setManageId] = useState('');
  const [manageName, setManageName] = useState('');
  const [manageStats, setManageStats] = useState<PathDetail['stats'] | null>(null);
  const [managed, setManaged] = useState<ManagedCourse[]>([]);
  const [originalOrder, setOriginalOrder] = useState<string[]>([]);
  const [manageLoading, setManageLoading] = useState(false);
  const [manageBusy, setManageBusy] = useState(false);
  const manageRef = useRef<HTMLDialogElement>(null);

  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerResults, setPickerResults] = useState<CourseListItem[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);

  /* Delete dialog ----------------------------------------------------------- */
  const [deleteTarget, setDeleteTarget] = useState<LearningPathListItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const deleteRef = useRef<HTMLDialogElement>(null);

  /* Assign dialog ----------------------------------------------------------- */
  const [assignTarget, setAssignTarget] = useState<LearningPathListItem | null>(null);

  /* Data loading ----------------------------------------------------------- */
  useEffect(() => {
    let cancelled = false;
    api
      .learningPathCount()
      .then((result) => {
        if (!cancelled) setTotalPaths(result.meta.total);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [reload]);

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
      .listLearningPaths({
        search: search || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      .then((result) => {
        if (cancelled) return;
        setRows(result.learningPaths);
        setMeta(result.meta);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load learning paths.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [search, page, reload]);

  /* Manage dialog state helpers -------------------------------------------- */
  const resetManage = useCallback(() => {
    setManageId('');
    setManageName('');
    setManageStats(null);
    setManaged([]);
    setOriginalOrder([]);
    setPickerSearch('');
    setPickerResults([]);
  }, []);

  const closeManage = useCallback(() => {
    manageRef.current?.close();
    resetManage();
  }, [resetManage]);

  const openManage = (path: LearningPathListItem) => {
    setManageName(path.name);
    setManageStats(null);
    setManaged([]);
    setOriginalOrder([]);
    setPickerSearch('');
    setPickerResults([]);
    setManageId(path.id);
    manageRef.current?.showModal();
  };

  useEffect(() => {
    if (!manageId) return;
    let cancelled = false;
    setManageLoading(true);
    api
      .getLearningPath(manageId)
      .then((detail) => {
        if (cancelled) return;
        setManageName(detail.name);
        setManageStats(detail.stats ?? null);
        const list: ManagedCourse[] = detail.courses.map((entry) => ({
          courseId: entry.course.id,
          title: entry.course.title,
          status: entry.course.status,
          defaultDurationDays:
            entry.course.defaultDurationDays ?? entry.course.effectiveDurationDays,
          durationInput:
            entry.course.durationDays === null ? '' : String(entry.course.durationDays),
        }));
        setManaged(list);
        setOriginalOrder(list.map((item) => item.courseId));
      })
      .catch((err) => {
        if (cancelled) return;
        show(err instanceof Error ? err.message : 'That path could not be loaded.', 'error');
        closeManage();
      })
      .finally(() => {
        if (!cancelled) setManageLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [manageId, show, closeManage]);

  /* Course picker: search the catalogue while the dialog is open. */
  useEffect(() => {
    if (!manageId) return;
    const timer = window.setTimeout(() => {
      setPickerLoading(true);
      api
        .listCourses({ search: pickerSearch.trim() || undefined, pageSize: 100 })
        .then((result) => setPickerResults(result.courses))
        .catch(() => setPickerResults([]))
        .finally(() => setPickerLoading(false));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [manageId, pickerSearch]);

  /* Actions ---------------------------------------------------------------- */
  const openCreate = () => {
    setNameMode('create');
    setNameTarget(null);
    setNameValue('');
    nameRef.current?.showModal();
  };

  const openRename = (path: LearningPathListItem) => {
    setNameMode('rename');
    setNameTarget(path);
    setNameValue(path.name);
    nameRef.current?.showModal();
  };

  const closeName = () => {
    nameRef.current?.close();
    setNameMode(null);
    setNameTarget(null);
    setNameValue('');
  };

  const submitName = async () => {
    const value = nameValue.trim();
    if (value.length < 3 || value.length > 120) {
      show('The name must be between 3 and 120 characters.', 'error');
      return;
    }
    setNameBusy(true);
    try {
      if (nameMode === 'create') {
        await api.createLearningPath(value);
        show(`“${value}” created. Add courses to it next.`);
      } else if (nameTarget) {
        await api.renameLearningPath(nameTarget.id, value);
        show('Path renamed.');
      }
      notifyDataChanged();
      closeName();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'That change could not be saved.', 'error');
    } finally {
      setNameBusy(false);
    }
  };

  const openDelete = (path: LearningPathListItem) => {
    setDeleteTarget(path);
    deleteRef.current?.showModal();
  };

  const closeDelete = () => {
    deleteRef.current?.close();
    setDeleteTarget(null);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await api.deleteLearningPath(deleteTarget.id);
      show(`“${deleteTarget.name}” deleted.`);
      notifyDataChanged();
      closeDelete();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'That path could not be deleted.', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  /* Assign dialog helpers -------------------------------------------------- */
  const openAssign = (path: LearningPathListItem) => {
    setAssignTarget(path);
  };

  // Assignment bumps the per-path student counts, so the report reloads the
  // list and separates a clean result from a partial one.
  const handleAssigned = (report: PathAssignmentReport) => {
    setAssignTarget(null);
    setReload((current) => current + 1);
    notifyDataChanged();

    const parts = [`”${report.title}”`];
    if (report.assigned) parts.push(`assigned to ${report.assigned} student${report.assigned === 1 ? '' : 's'}`);
    const changed = parts.length > 1;
    if (report.alreadyAssigned) {
      parts.push(`${report.alreadyAssigned} student${report.alreadyAssigned === 1 ? '' : 's'} already on it`);
    }
    const summary = changed ? parts.join(' · ') : `No new assignments for ${parts[0]}`;

    if (report.failures.length) {
      const detail = report.failures.slice(0, 2).join('; ');
      const extra = report.failures.length > 2 ? ` (+${report.failures.length - 2} more)` : '';
      show(`${summary}. Not completed: ${detail}${extra}`, 'error');
    } else {
      show(summary);
    }
  };

  /* Manage dialog helpers -------------------------------------------------- */
  const pickerOptions = useMemo(() => {
    const chosen = new Set(managed.map((item) => item.courseId));
    return pickerResults.filter((course) => !chosen.has(course.id));
  }, [pickerResults, managed]);

  const addCourse = (course: CourseListItem) => {
    if (managed.length >= MAX_PATH_COURSES) {
      show(`A path can hold at most ${MAX_PATH_COURSES} courses.`, 'error');
      return;
    }
    setManaged((current) => [
      ...current,
      {
        courseId: course.id,
        title: course.title,
        status: course.status,
        defaultDurationDays: course.defaultDurationDays,
        durationInput: '',
      },
    ]);
  };

  const moveCourse = (index: number, delta: number) => {
    setManaged((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const removeCourse = (courseId: string) => {
    setManaged((current) => current.filter((item) => item.courseId !== courseId));
  };

  const setDuration = (courseId: string, value: string) => {
    setManaged((current) =>
      current.map((item) =>
        item.courseId === courseId ? { ...item, durationInput: value } : item,
      ),
    );
  };

  const saveManage = async () => {
    for (const item of managed) {
      const raw = item.durationInput.trim();
      if (raw === '') continue;
      const value = Number(raw);
      if (
        !Number.isInteger(value) ||
        value < MIN_DURATION_DAYS ||
        value > MAX_DURATION_DAYS
      ) {
        show(
          `${item.title}: duration must be a whole number of days between ${MIN_DURATION_DAYS} and ${MAX_DURATION_DAYS}.`,
          'error',
        );
        return;
      }
    }

    setManageBusy(true);
    try {
      const entries = managed.map((item) => ({
        courseId: item.courseId,
        durationDays: item.durationInput.trim() === '' ? null : Number(item.durationInput),
      }));
      const { changes } = await api.setPathCourses(manageId, entries);
      const orderChanged =
        managed.map((item) => item.courseId).join(',') !== originalOrder.join(',');
      const parts = describeChanges(changes, orderChanged);
      const summary = parts.length
        ? `Path updated · ${parts.join(' · ')}`
        : 'Path saved — no changes.';

      if (changes.cancelledAssignments > 0) {
        show(
          `${summary}. ${plural(changes.cancelledAssignments, 'open assignment')} cancelled.`,
          'error',
        );
      } else {
        show(summary);
      }
      notifyDataChanged();
      closeManage();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'The path could not be saved.', 'error');
    } finally {
      setManageBusy(false);
    }
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setPage(1);
  };

  const total = meta?.total ?? 0;
  const pageCount = Math.max(1, meta?.pageCount ?? 1);
  const start = (page - 1) * PAGE_SIZE;

  return (
    <>
      <section className="course-hero" aria-labelledby="pathsPageTitle">
        <div className="course-hero-copy">
          <div className="course-breadcrumb">
            <Link to="/dashboard">Dashboard</Link>
            <Icon name="chevron" />
            <span>Learning paths</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> CURRICULUM
          </div>
          <h1 id="pathsPageTitle">
            Learning paths<span className="title-period">.</span>
          </h1>
          <p>Sequence courses into guided journeys that carry a team from first lesson to mastery.</p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="path" />
            </span>
            {totalPaths > 0
              ? `${plural(totalPaths, 'path')} organised so far.`
              : 'Build your first path to guide a whole team at once.'}
          </div>        </div>
        <div className="course-illustration" aria-hidden="true">
          <svg viewBox="0 0 370 190" role="img">
            <circle cx="222" cy="96" r="84" fill="#F9EFE4" />
            <circle cx="286" cy="118" r="62" fill="#E8F0E2" />
            <path
              d="M30 150h150M30 108h110M30 66h70"
              stroke="#E4D6C6"
              strokeWidth="10"
              strokeLinecap="round"
            />
            <path
              d="M30 150h150M30 108h110M30 66h70"
              stroke="#F3E4D3"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <circle cx="196" cy="150" r="17" fill="#86A57A" stroke="#5E8751" strokeWidth="2" />
            <path d="m189 150 5 5 9-11" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" fill="none" />
            <circle cx="150" cy="108" r="17" fill="#F6C89A" stroke="#D8A97F" strokeWidth="2" />
            <path d="M150 100v16M144 108h12" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
            <circle cx="108" cy="66" r="17" fill="#DDE8D8" stroke="#91B07F" strokeWidth="2" />
            <path d="M101 66h14M108 59v14" stroke="#62875E" strokeWidth="3" strokeLinecap="round" />
            <path d="M252 44c26 0 46 20 46 44" stroke="#E97832" strokeWidth="3" strokeDasharray="7 7" fill="none" />
            <circle cx="298" cy="44" r="6" fill="#E97832" />
            <circle cx="258" cy="150" r="5" fill="#D7AC7E" />
            <circle cx="330" cy="60" r="4" fill="#91B07F" />
          </svg>
        </div>
      </section>

      <section className="course-panel" aria-label="Learning path list">
        <div className="course-toolbar">
          <div className="lp-count-chip">
            <Icon name="path" />
            <span>{plural(totalPaths, 'path')}</span>
          </div>
          <div className="course-toolbar-actions">
            <label className="course-search" htmlFor="pathSearch">
              <Icon name="search" />
              <input
                id="pathSearch"
                type="search"
                placeholder="Search paths..."
                autoComplete="off"
                maxLength={120}
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
            </label>
            <button className="create-course-button" type="button" onClick={openCreate}>
              <Icon name="plus" />
              <span>Create path</span>
            </button>
          </div>
        </div>

        <div className="course-table" aria-live="polite">
          {error ? (
            <div className="dashboard-error" role="alert">
              <Icon name="close" />
              <span>{error}</span>
            </div>
          ) : (
            <>
              <div className="lp-table-head" aria-hidden="true">
                <span className="lp-number-head">#</span>
                <span>Learning path</span>
                <span>Courses</span>
                <span>Students</span>
                <span className="lp-heading-end">Actions</span>
              </div>

              {loading ? (
                <div className="requests-loading">Loading learning paths…</div>
              ) : rows.length > 0 ? (
                <div className="lp-rows">
                  {rows.map((path, index) => (
                    <article key={path.id} className="lp-row">
                      <span className="lp-number">{start + index + 1}</span>
                      <div className="lp-main">
                        <span className={`course-category-icon ${pathTone(path.id)}`}>
                          <Icon name="path" />
                        </span>
                        <div className="lp-title-copy">
                          <strong>{path.name}</strong>
                          <span>
                            {path.courseCount === 0
                              ? 'No courses yet'
                              : plural(path.courseCount, 'course')}
                          </span>
                        </div>
                      </div>
                      <div className="lp-metric">
                        <Icon name="book" />
                        <strong>{path.courseCount.toLocaleString('en-US')}</strong>
                      </div>
                      <div className="lp-metric">
                        <Icon name="users" />
                        <strong>{path.assignedStudentCount.toLocaleString('en-US')}</strong>
                      </div>
                      <div className="lp-actions">
                        <button
                          type="button"
                          className="course-action action-review"
                          onClick={() => openManage(path)}
                        >
                          <Icon name="edit" />
                          <span>Manage</span>
                        </button>
                        <button
                          type="button"
                          className="course-action action-assign"
                          onClick={() => openAssign(path)}
                        >
                          <Icon name="users" />
                          <span>Assign</span>
                        </button>
                        <button
                          type="button"
                          className="course-action action-update"
                          onClick={() => openRename(path)}
                        >
                          <Icon name="edit" />
                          <span>Rename</span>
                        </button>
                        <button
                          type="button"
                          className="course-action action-danger"
                          onClick={() => openDelete(path)}
                        >
                          <Icon name="trash" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="course-empty-state">
                  <span className="empty-state-icon">
                    <Icon name="search" />
                  </span>
                  <strong>No learning paths found</strong>
                  <p>Try a different name, or create a new path to get started.</p>
                  <button type="button" className="clear-filters-button" onClick={clearFilters}>
                    Clear search
                  </button>
                </div>
              )}

              <footer className="course-table-footer">
                <span>
                  {total === 0
                    ? 'No paths match your search'
                    : `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, total)} of ${plural(total, 'path')}`}
                </span>
                {total > 0 && (
                  <nav className="pagination" aria-label="Learning path pages">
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
                      {Array.from({ length: pageCount }, (_, i) => i + 1).map((number) => (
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
            </>
          )}
        </div>
      </section>

      <footer className="page-footer">
        <span>Pharmacy Learning Portal</span>
        <span>
          <i /> Ordered courses, one clear journey
        </span>
      </footer>

      {/* Create / rename dialog ---------------------------------------------- */}
      <dialog
        ref={nameRef}
        className="request-dialog"
        onClose={() => {
          setNameMode(null);
          setNameTarget(null);
          setNameValue('');
        }}
      >
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name={nameMode === 'rename' ? 'edit' : 'plus'} />
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={closeName}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">
            {nameMode === 'rename' ? 'RENAME PATH' : 'NEW LEARNING PATH'}
          </div>
          <h2>{nameMode === 'rename' ? 'Rename path' : 'Create a learning path'}</h2>
          <label className="lp-field">
            <span>Path name</span>
            <input
              type="text"
              maxLength={120}
              placeholder="e.g. New pharmacist onboarding"
              value={nameValue}
              onChange={(event) => setNameValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submitName();
              }}
            />
            <small>{nameValue.trim().length}/120 · at least 3 characters</small>
          </label>
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeName}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-accept"
            disabled={nameBusy || nameValue.trim().length < 3}
            onClick={() => void submitName()}
          >
            <Icon name={nameMode === 'rename' ? 'check' : 'plus'} />
            {nameMode === 'rename' ? 'Save name' : 'Create path'}
          </button>
        </div>
      </dialog>

      {/* Manage courses dialog ----------------------------------------------- */}
      <dialog ref={manageRef} className="request-dialog lp-manage-dialog" onClose={closeManage}>
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="path" />
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={closeManage}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">MANAGE COURSES</div>
          <h2>{manageName || 'Learning path'}</h2>

          {manageLoading ? (
            <div className="requests-loading">Loading path…</div>
          ) : (
            <>
              {manageStats &&
                manageStats.notStarted +
                  manageStats.inProgress +
                  manageStats.completed +
                  manageStats.cancelled >
                  0 && (
                  <p className="dialog-note">
                    <Icon name="users" />
                    Students on this path: {manageStats.completed} completed ·{' '}
                    {manageStats.inProgress} in progress · {manageStats.notStarted} not started ·{' '}
                    {manageStats.cancelled} cancelled.
                  </p>
                )}

              <p className="sp-replace-warning">
                <Icon name="close" />
                Saving replaces the whole course list. Removing a course cancels any open
                assignments on it, so reorder or remove with care.
              </p>

              <div className="lp-manage-list">
                {managed.length === 0 ? (
                  <p className="lp-empty-inline">No courses yet. Add one below to start the path.</p>
                ) : (
                  managed.map((item, index) => (
                    <div className="lp-course-item" key={item.courseId}>
                      <span className="lp-course-order">{index + 1}</span>
                      <div className="lp-course-copy">
                        <strong>{item.title}</strong>
                        <span>
                          {COURSE_STATUS_LABEL[item.status]} · default{' '}
                          {days(item.defaultDurationDays)}
                        </span>
                      </div>
                      <label className="lp-duration">
                        <span>Days</span>
                        <input
                          type="number"
                          min={MIN_DURATION_DAYS}
                          max={MAX_DURATION_DAYS}
                          step={1}
                          placeholder={String(item.defaultDurationDays)}
                          value={item.durationInput}
                          onChange={(event) => setDuration(item.courseId, event.target.value)}
                        />
                      </label>
                      <div className="lp-course-move">
                        <button
                          type="button"
                          className="lp-move-button"
                          aria-label={`Move ${item.title} up`}
                          disabled={index === 0}
                          onClick={() => moveCourse(index, -1)}
                        >
                          <Icon name="chevron" />
                        </button>
                        <button
                          type="button"
                          className="lp-move-button lp-move-down"
                          aria-label={`Move ${item.title} down`}
                          disabled={index === managed.length - 1}
                          onClick={() => moveCourse(index, 1)}
                        >
                          <Icon name="chevron" />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="button button-remove"
                        aria-label={`Remove ${item.title}`}
                        onClick={() => removeCourse(item.courseId)}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="lp-picker">
                <div className="lp-picker-head">
                  <span>Add a course</span>
                  <span>
                    {managed.length}/{MAX_PATH_COURSES}
                  </span>
                </div>
                <label className="course-search lp-picker-search">
                  <Icon name="search" />
                  <input
                    type="search"
                    placeholder="Search the course catalogue..."
                    autoComplete="off"
                    maxLength={120}
                    value={pickerSearch}
                    onChange={(event) => setPickerSearch(event.target.value)}
                  />
                </label>

                {pickerLoading ? (
                  <div className="requests-loading">Searching courses…</div>
                ) : pickerOptions.length === 0 ? (
                  <p className="lp-empty-inline">
                    {pickerResults.length === 0
                      ? 'No courses match that search.'
                      : 'Every matching course is already in this path.'}
                  </p>
                ) : (
                  <ul className="lp-picker-list">
                    {pickerOptions.slice(0, PICKER_LIMIT).map((course) => (
                      <li className="lp-picker-item" key={course.id}>
                        <div className="lp-course-copy">
                          <strong>{course.title}</strong>
                          <span>
                            {COURSE_STATUS_LABEL[course.status]} · default{' '}
                            {days(course.defaultDurationDays)}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="course-action action-accept"
                          disabled={managed.length >= MAX_PATH_COURSES}
                          onClick={() => addCourse(course)}
                        >
                          <Icon name="plus" />
                          <span>Add</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeManage}>
            Cancel
          </button>
          <button
            type="button"
            className="button button-accept"
            disabled={manageBusy || manageLoading}
            onClick={() => void saveManage()}
          >
            <Icon name="check" />
            {manageBusy ? 'Saving…' : 'Save courses'}
          </button>
        </div>
      </dialog>

      {/* Delete dialog -------------------------------------------------------- */}
      <dialog
        ref={deleteRef}
        className="request-dialog"
        onClose={() => setDeleteTarget(null)}
      >
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="trash" />
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={closeDelete}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">DELETE PATH</div>
          <h2>Delete this learning path?</h2>
          {deleteTarget && (
            <>
              <p className="lp-delete-name">{deleteTarget.name}</p>
              <p className="lp-delete-note">
                The path currently holds {plural(deleteTarget.courseCount, 'course')} and is
                assigned to {plural(deleteTarget.assignedStudentCount, 'student')}. Deleting it
                fails while students are still actively assigned.
              </p>
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeDelete}>
            Keep path
          </button>
          <button
            type="button"
            className="button button-accept lp-danger-button"
            disabled={deleteBusy}
            onClick={() => void confirmDelete()}
          >
            <Icon name="trash" />
            {deleteBusy ? 'Deleting…' : 'Delete path'}
          </button>
        </div>
      </dialog>

      <PathAssignmentModal
        target={assignTarget}
        onClose={() => setAssignTarget(null)}
        onSuccess={handleAssigned}
      />

      {toastNode}
    </>
  );
}
