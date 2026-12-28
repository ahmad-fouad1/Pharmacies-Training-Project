import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { api, normalizePasswordInput } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import WhatsAppButton from '../components/ui/WhatsAppButton';
import AutoAssignApproveDialog from '../features/account-requests/AutoAssignApproveDialog';
import UserCoursesPanel from '../features/assignments/UserCoursesPanel';
import { useToast } from '../components/ui/Toast';
import { useAuth } from '../contexts/AuthContext';
import { notifyDataChanged } from '../lib/events';
import type {
  AccountRequestAutoAssignPreview,
  AccountRequestItem,
  AccountRequestStatus,
  PaginationMeta,
  Role,
  StudentDetail,
  StudentListItem,
  UserStatus,
} from '../types';

const PAGE_SIZE = 10;
const AVATAR_TONES = ['avatar-peach', 'avatar-sage', 'avatar-rose'];

type Tab = 'directory' | 'admins' | 'requests';
type StatusFilter = 'ALL' | UserStatus;

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'الكل' },
  { value: 'ACTIVE', label: 'نشط' },
  { value: 'INACTIVE', label: 'غير نشط' },
  { value: 'SUSPENDED', label: 'موقوف' },
];

const STATUS_META: Record<UserStatus, { label: string; tone: string }> = {
  ACTIVE: { label: 'نشط', tone: 'active' },
  INACTIVE: { label: 'غير نشط', tone: 'inactive' },
  SUSPENDED: { label: 'موقوف', tone: 'suspended' },
};

const REQUEST_STATUS_META: Record<AccountRequestStatus, { label: string; tone: string }> = {
  EMAIL_UNVERIFIED: { label: 'البريد الإلكتروني غير مؤكّد', tone: 'unverified' },
  PENDING_APPROVAL: { label: 'بانتظار الموافقة', tone: 'pending' },
  REJECTED: { label: 'مرفوض', tone: 'rejected' },
  INVITATION_SENT: { label: 'تم إرسال الدعوة', tone: 'sent' },
  COMPLETED: { label: 'مكتملة', tone: 'completed' },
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
  return gender === 'MALE' ? 'ذكر' : gender === 'FEMALE' ? 'أنثى' : '—';
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatTimestamp(value: string) {
  return new Date(value).toLocaleString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function UsersPage() {
  const { show, toastNode } = useToast();
  const { user } = useAuth();
  // A manager reads the same roster, but the branch is forced server-side and every
  // write here belongs to an administrator.
  const isAdmin = user?.role === 'ADMIN';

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
  const [adminCounts, setAdminCounts] = useState<Record<StatusFilter, number>>({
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
  const [deleteConfirmWord, setDeleteConfirmWord] = useState('');
  const detailRef = useRef<HTMLDialogElement>(null);

  const [promoteEmail, setPromoteEmail] = useState('');
  const [promoteError, setPromoteError] = useState('');
  const promoteRef = useRef<HTMLDialogElement>(null);

  const [requestDialog, setRequestDialog] = useState<AccountRequestItem | null>(null);
  const requestRef = useRef<HTMLDialogElement>(null);

  const [approveFlow, setApproveFlow] = useState<{
    requestId: string;
    preview: AccountRequestAutoAssignPreview;
  } | null>(null);

  const [coursesTarget, setCoursesTarget] = useState<{
    id: string;
    name: string;
    anchor: HTMLElement;
  } | null>(null);
  const closeCourses = useCallback(() => setCoursesTarget(null), []);
  const toggleCourses = (student: StudentListItem, anchor: HTMLElement) => {
    setCoursesTarget((current) =>
      current?.id === student.id ? null : { id: student.id, name: student.name, anchor },
    );
  };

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
  const [showResetNewPassword, setShowResetNewPassword] = useState(false);
  const [showResetConfirmPassword, setShowResetConfirmPassword] = useState(false);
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

  /* Admin counts per status. */
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    Promise.all([
      api.listStudents({ role: 'ADMIN', pageSize: 1 }),
      api.listStudents({ role: 'ADMIN', status: 'ACTIVE', pageSize: 1 }),
      api.listStudents({ role: 'ADMIN', status: 'INACTIVE', pageSize: 1 }),
      api.listStudents({ role: 'ADMIN', status: 'SUSPENDED', pageSize: 1 }),
    ])
      .then(([all, active, inactive, suspended]) => {
        if (cancelled) return;
        setAdminCounts({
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
  }, [isAdmin, reload]);

  /* Debounced directory search. */
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (tab !== 'directory' && tab !== 'admins') return;
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .listStudents({
        role: tab === 'admins' ? 'ADMIN' : undefined,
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
          setError(err instanceof Error ? err.message : 'تعذّر تحميل المستخدمين.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, statusFilter, search, page, reload]);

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
    if (!isAdmin) return;
    void loadRequests(reqStatus, reqPage);
  }, [isAdmin, reqStatus, reqPage, reload, loadRequests]);

  useEffect(() => {
    if (!isAdmin) return;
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
  }, [isAdmin, reload]);

  /* Detail dialog --------------------------------------------------------- */
  const openDetail = async (id: string) => {
    setDetailId(id);
    setDetail(null);
    setDeleteConfirmWord('');
    setDetailLoading(true);
    detailRef.current?.showModal();
    try {
      const result = await api.getStudent(id);
      setDetail(result.student);
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر تحميل بيانات المستخدم.', 'error');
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
    setDeleteConfirmWord('');
  };

  const activateStudent = async (id: string) => {
    setBusyId(id);
    try {
      await api.activateStudent(id);
      show('تم تفعيل الحساب. يمكن للمستخدم تسجيل الدخول الآن.');
      notifyDataChanged();
      setReload((current) => current + 1);
      if (detailId === id) {
        const refreshed = await api.getStudent(id).catch(() => null);
        if (refreshed) setDetail(refreshed.student);
      }
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر تفعيل الحساب.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const inactivateStudent = async (id: string) => {
    setBusyId(id);
    try {
      await api.inactivateStudent(id);
      show('تم تعطيل الحساب. لن يتمكن المستخدم من تسجيل الدخول حتى إعادة تفعيله.');
      notifyDataChanged();
      setReload((current) => current + 1);
      if (detailId === id) {
        const refreshed = await api.getStudent(id).catch(() => null);
        if (refreshed) setDetail(refreshed.student);
      }
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر تعطيل الحساب.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const setLearnerRole = async (
    student: StudentListItem,
    role: Extract<Role, 'STUDENT' | 'MANAGER'>,
  ) => {
    setBusyId(student.id);
    try {
      await api.setStudentRole(student.id, role);
      show(
        role === 'MANAGER'
          ? `يمكن الآن لـ \u2068${student.name}\u2069 الاطّلاع على إحصائيات الفرع الخاص به.`
          : `تمت إعادة دور \u2068${student.name}\u2069 إلى متدرّب.`,
        'success',
      );
      notifyDataChanged();
      setReload((current) => current + 1);
      if (detailId === student.id) {
        const refreshed = await api.getStudent(student.id).catch(() => null);
        if (refreshed) setDetail(refreshed.student);
      }
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر تغيير الدور.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const removeStudent = async (id: string) => {
    setBusyId(id);
    try {
      await api.deleteStudent(id);
      show('تم حذف المستخدم.');
      notifyDataChanged();
      closeDetail();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّر حذف المستخدم.', 'error');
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
      setPromoteError('أدخل بريدًا إلكترونيًا صالحًا لمدير النظام الجديد.');
      return;
    }

    setBusyId(detail.id);
    try {
      await api.promoteStudent(detail.id, email);
      show(`تمت ترقية \u2068${detail.name}\u2069 إلى مدير النظام.`, 'success');
      notifyDataChanged();
      closePromote();
      closeDetail();
      setReload((current) => current + 1);
    } catch (err) {
      setPromoteError(
        err instanceof Error ? err.message : 'تعذّرت ترقية المستخدم.',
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
      setEmailError('البريد الإلكتروني مطلوب.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailError('أدخل بريدًا إلكترونيًا صالحًا.');
      return;
    }

    setBusyId(emailDialogId);
    try {
      await api.updateStudentEmail(emailDialogId, email);
      show('تم تحديث البريد الإلكتروني بنجاح.', 'success');
      notifyDataChanged();
      closeEmailDialog();
      // Reload detail to show updated email
      if (detailId) {
        const result = await api.getStudent(detailId);
        setDetail(result.student);
      }
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'تعذّر تحديث البريد الإلكتروني.');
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
    setShowResetNewPassword(false);
    setShowResetConfirmPassword(false);
    setPasswordError('');
    passwordRef.current?.showModal();
  };

  const closePasswordDialog = () => {
    passwordRef.current?.close();
    setPasswordDialogId('');
    setPasswordDialogName('');
    setNewPassword('');
    setConfirmPassword('');
    setShowResetNewPassword(false);
    setShowResetConfirmPassword(false);
    setPasswordError('');
  };

  const submitPassword = async () => {
    const normalizedNew = normalizePasswordInput(newPassword);
    const normalizedConfirm = normalizePasswordInput(confirmPassword);
    if (normalizedNew.length < 8 || normalizedNew.length > 128) {
      setPasswordError('يجب ألا تقل كلمة المرور عن 8 أحرف.');
      return;
    }
    if (normalizedNew !== normalizedConfirm) {
      setPasswordError('كلمتا المرور غير متطابقتين.');
      return;
    }

    setBusyId(passwordDialogId);
    try {
      await api.adminResetPassword(passwordDialogId, normalizedNew);
      show('تمت إعادة تعيين كلمة المرور بنجاح.', 'success');
      notifyDataChanged();
      closePasswordDialog();
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'تعذّرت إعادة تعيين كلمة المرور.');
    } finally {
      setBusyId('');
    }
  };

  /* Requests -------------------------------------------------------------- */
  const finishApprove = async (request: AccountRequestItem, pathIds?: string[]) => {
    setBusyId(request.id);
    try {
      const result = await api.approveAccountRequest(request.id, pathIds);
      const assigned = result.autoAssignedPaths ?? [];
      show(
        assigned.length > 0
          ? `تمت الموافقة على حساب \u2068${request.name}\u2069، وتم إسناد ${assigned.length} ${
              assigned.length === 1 ? 'مسار تعلّم واحد' : 'مسارات تعلّم'
            } إليه.`
          : `تمت الموافقة على حساب \u2068${request.name}\u2069.`,
        'success',
      );
      notifyDataChanged();
      setRequestDialog(null);
      requestRef.current?.close();
      setReload((current) => current + 1);
    } catch (err) {
      show(err instanceof Error ? err.message : 'تعذّرت الموافقة على الطلب.', 'error');
    } finally {
      setBusyId('');
    }
  };

  const approveRequest = async (request: AccountRequestItem) => {
    if (busyId) return;
    setBusyId(request.id);
    try {
      const preview = await api.previewAccountRequestAutoAssign(request.id);
      if (preview.paths.length > 0) {
        setApproveFlow({ requestId: request.id, preview });
        return;
      }
    } catch {
      // Preview unavailable — fall back to default auto-assignment.
    } finally {
      setBusyId('');
    }
    await finishApprove(request);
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
  const activeCounts = tab === 'admins' ? adminCounts : counts;

  return (
    <>
      <section className="course-hero" aria-labelledby="usersPageTitle">
        <div className="course-hero-copy">
          <div className="course-breadcrumb">
            <Link to={isAdmin ? '/dashboard' : '/me'}>{isAdmin ? 'لوحة التحكم' : 'تعلّمي'}</Link>
            <Icon name="chevron" />
            <span>{isAdmin ? 'المستخدمون والطلبات' : 'فرعي'}</span>
          </div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> {isAdmin ? 'إدارة الوصول' : 'متدرّبو الفرع'}
          </div>
          <h1 id="usersPageTitle">
            {isAdmin ? 'المستخدمون والطلبات' : 'فرعي'}
            <span className="title-period">.</span>
          </h1>
          <p>
            {isAdmin
              ? 'أدِر حسابات الموظفين، وراجع طلبات التسجيل، وحدّد من يمكنه التعلُّم.'
              : 'اطّلع على متدرّبي فرعك وافتح صفحة الإحصائيات لأي متدرّب.'}
          </p>
          <div className="course-hero-note">
            <span className="hero-note-icon">
              <Icon name="shield" />
            </span>
            {isAdmin
              ? 'يجب الموافقة على كل حساب قبل السماح بتسجيل الدخول.'
              : 'تظهر بيانات فرعك فقط، وهي متاحة للاطّلاع دون تعديل.'}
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

      {/* A manager has one section: signup requests and every account write stay admin-only. */}
      {isAdmin && (
        <div className="up-tabs" role="tablist" aria-label="أقسام المستخدمين">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'directory'}
            className={`up-tab${tab === 'directory' ? ' is-active' : ''}`}
            onClick={() => {
              setTab('directory');
              setCoursesTarget(null);
              setPage(1);
              setStatusFilter('ALL');
              setSearchInput('');
              setSearch('');
            }}
          >
            <Icon name="users" />
            دليل المستخدمين <span className="up-tab-count">{counts.ALL}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'admins'}
            className={`up-tab${tab === 'admins' ? ' is-active' : ''}`}
            onClick={() => {
              setTab('admins');
              setCoursesTarget(null);
              setPage(1);
              setStatusFilter('ALL');
              setSearchInput('');
              setSearch('');
            }}
          >
            <Icon name="shield" />
            المديرون <span className="up-tab-count">{adminCounts.ALL}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'requests'}
            className={`up-tab${tab === 'requests' ? ' is-active' : ''}`}
            onClick={() => {
              setTab('requests');
              setCoursesTarget(null);
            }}
          >
            <Icon name="plus-user" />
            الطلبات
            {pendingCount > 0 && (
              <span className="up-tab-count up-tab-count-green">{pendingCount}</span>
            )}
          </button>
        </div>
      )}

      {error && (
        <div className="dashboard-error" role="alert">
          <Icon name="close" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'directory' || tab === 'admins' ? (
        <section
          className="course-panel"
          aria-label={tab === 'admins' ? 'المديرون' : 'دليل المستخدمين'}
        >
          <div className="course-toolbar">
            <div className="course-filters" role="group" aria-label="تصفية المستخدمين حسب الحالة">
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
                    {filter.label} <span>{activeCounts[filter.value]}</span>
                  </button>
                );
              })}
            </div>
            <div className="course-toolbar-actions">
              <label className="course-search" htmlFor="usersRosterSearch">
                <Icon name="search" />
                <input
                  id="usersRosterSearch"
                  name="usersRosterSearch"
                  type="search"
                  dir="auto"
                  placeholder="ابحث بالاسم أو رقم الهاتف..."
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={120}
                  // readOnly stops Chrome from offering its saved-email autofill here.
                  readOnly
                  onFocus={(event) => event.target.removeAttribute('readonly')}
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                />
              </label>
            </div>
          </div>

          <div className="course-table" aria-live="polite">
            <div className="up-table-head" aria-hidden="true">
              <span>المستخدم</span>
              <span>الفرع</span>
              <span>الوظيفة</span>
              <span>الحالة</span>
              <span className="up-heading-end">الإجراءات</span>
            </div>

            {loading ? (
              <div className="requests-loading">جارٍ تحميل المستخدمين…</div>
            ) : rows.length > 0 ? (
              <div className="up-rows">
                {rows.map((student, index) => {
                  const status = STATUS_META[student.status];
                  return (
                    <article key={student.id} className="up-row">
                      <div className="up-person">
                        <span className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                          <bdi dir="auto">{initials(student.name)}</bdi>
                        </span>
                        <div className="up-person-copy">
                          <strong><bdi dir="auto">{student.name}</bdi></strong>
                          <span>
                            <bdi dir="ltr">{student.phone}</bdi>
                            {student.role === 'MANAGER' && (
                              <em className="up-role-tag">مدير الفرع</em>
                            )}
                            {student.role === 'ADMIN' && (
                              <em className="up-role-tag">مدير النظام</em>
                            )}
                          </span>
                          <span className="up-joined">
                            <Icon name="calendar" />
                            <span>انضم في {formatDate(student.createdAt)}</span>
                          </span>
                        </div>
                      </div>
                      <div className="up-cell up-branch">
                        <Icon name="shield" />
                        <span><bdi dir="auto">{student.branch?.name ?? '—'}</bdi></span>
                      </div>
                      <div className="up-cell up-job">
                        <Icon name="user" />
                        <span><bdi dir="auto">{student.job?.name ?? '—'}</bdi></span>
                      </div>
                      <div className="up-status-cell">
                        <span className={`up-status up-status-${status.tone}`}>{status.label}</span>
                      </div>
                      <div className="up-actions">
                        {student.role !== 'ADMIN' && (
                          <Link
                            className="course-action action-profile"
                            to={`/users/${student.id}/profile`}
                          >
                            <Icon name="activity" />
                            <span>الإحصائيات</span>
                          </Link>
                        )}
                        {isAdmin && student.role !== 'ADMIN' && (
                          <button
                            type="button"
                            className="course-action action-courses"
                            aria-haspopup="dialog"
                            aria-expanded={coursesTarget?.id === student.id}
                            onClick={(event) => toggleCourses(student, event.currentTarget)}
                          >
                            <Icon name="book" />
                            <span>الكورسات</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="course-action action-review"
                          onClick={() => void openDetail(student.id)}
                        >
                          <Icon name="eye" />
                          <span>عرض</span>
                        </button>
                        {isAdmin && student.status !== 'ACTIVE' && (
                          <button
                            type="button"
                            className="course-action action-accept"
                            disabled={busyId === student.id}
                            onClick={() => void activateStudent(student.id)}
                          >
                            <Icon name="check" />
                            <span>تفعيل</span>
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
                <strong>لم يتم العثور على مستخدمين</strong>
                <p>جرّب اسمًا أو رقم هاتف أو تصفية حالة مختلفة.</p>
                <button type="button" className="clear-filters-button" onClick={clearFilters}>
                  مسح البحث والتصفية
                </button>
              </div>
            )}

            <footer className="course-table-footer">
              <span>
                {total === 0
                  ? 'لا يوجد مستخدمون يطابقون بحثك'
                  : <>عرض <bdi dir="ltr">{start + 1}–{Math.min(start + PAGE_SIZE, total)}</bdi> من إجمالي المستخدمين: {total}</>}
              </span>
              {total > 0 && (
                <nav className="pagination" aria-label="صفحات قائمة المستخدمين">
                  <button
                    type="button"
                    className="page-control"
                    aria-label="الصفحة السابقة"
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
                    aria-label="الصفحة التالية"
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
        <section className="course-panel" aria-label="طلبات الحسابات">
          <div className="course-toolbar">
            <div className="course-filters" role="group" aria-label="تصفية الطلبات حسب الحالة">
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
            <div className="requests-loading">جارٍ تحميل الطلبات…</div>
          ) : requests.length > 0 ? (
            <div className="request-list" aria-live="polite">
              {requests.map((request, index) => (
                <article className="request-row" key={request.id}>
                  <div className={`request-avatar ${AVATAR_TONES[index % AVATAR_TONES.length]}`}>
                    <bdi dir="auto">{initials(request.name)}</bdi>
                  </div>
                  <div className="request-person">
                    <strong><bdi dir="auto">{request.name}</bdi></strong>
                    <span>
                      <bdi dir="auto">{request.job?.name ?? '—'}</bdi> <i>·</i> <bdi dir="auto">{request.branch?.name ?? '—'}</bdi>
                    </span>
                    <small>تاريخ الطلب: {formatTimestamp(request.requestedAt)}</small>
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
                      عرض
                    </button>
                    {request.status === 'PENDING_APPROVAL' && (
                      <button
                        type="button"
                        className="button button-accept"
                        disabled={busyId === request.id}
                        onClick={() => void approveRequest(request)}
                      >
                        <Icon name="check" />
                        قبول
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
              <strong>لا توجد طلبات</strong>
              <p>لا توجد طلبات بهذه الحالة.</p>
            </div>
          )}

          <footer className="course-table-footer">
            <span>
              {reqTotal === 0
                ? 'لا توجد طلبات لعرضها'
                : <>عرض <bdi dir="ltr">{(reqPage - 1) * PAGE_SIZE + 1}–{Math.min(reqPage * PAGE_SIZE, reqTotal)}</bdi> من إجمالي الطلبات: {reqTotal}</>}
            </span>
            {reqTotal > 0 && (
              <nav className="pagination" aria-label="صفحات قائمة الطلبات">
                <button
                  type="button"
                  className="page-control"
                  aria-label="الصفحة السابقة"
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
                  aria-label="الصفحة التالية"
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
        <span>بوابة التعلُّم الصيدلي</span>
        <span>
          <i /> الوصول بموافقة، وليس تلقائيًا
        </span>
      </footer>

      <dialog
        ref={detailRef}
        className="request-dialog"
        onClose={() => {
          setDetailId('');
          setDetail(null);
          setDeleteConfirmWord('');
        }}
      >
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="user" />
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="إغلاق"
            onClick={closeDetail}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          {detailLoading || !detail ? (
            <div className="requests-loading">جارٍ تحميل بيانات المستخدم…</div>
          ) : (
            <>
              <div className="dialog-user">
                <span className="request-avatar avatar-peach"><bdi dir="auto">{initials(detail.name)}</bdi></span>
                <div>
                  <strong><bdi dir="auto">{detail.name}</bdi></strong>
                  {detail.role === 'MANAGER' && (
                    <span className="up-role-tag">مدير الفرع</span>
                  )}
                  {detail.role === 'ADMIN' && (
                    <span className="up-role-tag">مدير النظام</span>
                  )}
                </div>
              </div>

              <dl className="detail-grid">
                <div>
                  <dt>الهاتف</dt>
                  <dd><bdi dir="ltr">{detail.phone}</bdi></dd>
                </div>
                <div>
                  <dt>البريد الإلكتروني</dt>
                  <dd><bdi dir="ltr">{detail.email ?? '—'}</bdi></dd>
                </div>
                <div>
                  <dt>الفرع</dt>
                  <dd><bdi dir="auto">{detail.branch?.name ?? '—'}</bdi></dd>
                </div>
                <div>
                  <dt>الوظيفة</dt>
                  <dd><bdi dir="auto">{detail.job?.name ?? '—'}</bdi></dd>
                </div>
                <div>
                  <dt>تاريخ الانضمام</dt>
                  <dd>{formatDate(detail.createdAt)}</dd>
                </div>
              </dl>

              <div className="dialog-user-contact">
                <WhatsAppButton phoneNumber={detail.phone} label="تواصل عبر واتساب" />
              </div>

              {/* Account management stays administrator-only, grouped by purpose. */}
              {isAdmin && (
                <div className="up-dialog-sections">
                  <section className="up-dialog-section">
                    <h3 className="up-dialog-section-title">
                      <Icon name="shield" />
                      حالة الحساب
                      <span className={`up-status up-status-${STATUS_META[detail.status].tone}`}>
                        {STATUS_META[detail.status].label}
                      </span>
                    </h3>
                    <div className="up-dialog-section-grid">
                      {detail.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          className="button button-outline is-danger"
                          disabled={busyId === detail.id}
                          onClick={() => void inactivateStudent(detail.id)}
                        >
                          <Icon name="lock" />
                          تعطيل الحساب
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="button button-accept"
                          disabled={busyId === detail.id}
                          onClick={() => void activateStudent(detail.id)}
                        >
                          <Icon name="check" />
                          تفعيل الحساب
                        </button>
                      )}
                    </div>
                  </section>

                  <section className="up-dialog-section">
                    <h3 className="up-dialog-section-title">
                      <Icon name="mail" />
                      بيانات الحساب
                    </h3>
                    <div className="up-dialog-section-grid">
                      {detail.role !== 'ADMIN' && (
                        <button
                          type="button"
                          className="button button-outline"
                          onClick={openEmailDialog}
                        >
                          <Icon name="edit" />
                          {detail.email ? 'تغيير البريد الإلكتروني' : 'إضافة بريد إلكتروني'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-outline"
                        onClick={openPasswordDialog}
                      >
                        <Icon name="lock" />
                        إعادة تعيين كلمة المرور
                      </button>
                    </div>
                  </section>

                  {detail.role !== 'ADMIN' && (
                    <section className="up-dialog-section">
                      <h3 className="up-dialog-section-title">
                        <Icon name="shield" />
                        الصلاحيات
                      </h3>
                      <div className="up-dialog-section-grid">
                        <button
                          type="button"
                          className="button button-outline"
                          disabled={busyId === detail.id}
                          onClick={() =>
                            void setLearnerRole(
                              detail,
                              detail.role === 'MANAGER' ? 'STUDENT' : 'MANAGER',
                            )
                          }
                        >
                          <Icon name="shield" />
                          {detail.role === 'MANAGER' ? 'تعيين كمتدرّب' : 'تعيين كمدير الفرع'}
                        </button>
                        <button
                          type="button"
                          className="button button-promote"
                          onClick={openPromote}
                        >
                          <Icon name="shield" />
                          ترقية إلى مدير النظام
                        </button>
                      </div>
                    </section>
                  )}

                  <section className="up-dialog-section up-dialog-section-danger">
                    <h3 className="up-dialog-section-title">
                      <Icon name="trash" />
                      منطقة الخطر
                    </h3>
                    <p className="sp-replace-warning">
                      <Icon name="close" />
                      حذف هذا المستخدم نهائي ولا يمكن التراجع عنه: ستُحذف كل بيانات
                      التدريب الخاصة به — المهام والإجابات والتسليمات والملفات المرفوعة.
                    </p>
                    <label className="up-delete-confirm" htmlFor="deleteConfirmWord">
                      <span>للتأكيد، اكتب كلمة «حذف» ثم اضغط الزر.</span>
                      <input
                        id="deleteConfirmWord"
                        type="text"
                        dir="auto"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={10}
                        placeholder="حذف"
                        value={deleteConfirmWord}
                        onChange={(event) => setDeleteConfirmWord(event.target.value)}
                      />
                    </label>
                    <div className="up-dialog-section-grid">
                      <button
                        type="button"
                        className="button button-danger"
                        disabled={deleteConfirmWord.trim() !== 'حذف' || busyId === detail.id}
                        onClick={() => void removeStudent(detail.id)}
                      >
                        <Icon name="trash" />
                        حذف الحساب نهائيًا
                      </button>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeDetail}>
            إغلاق
          </button>
        </div>
      </dialog>

      <dialog ref={promoteRef} className="request-dialog promote-dialog" onClose={closePromote}>
        <div className="dialog-header">
          <div className="dialog-mark promote-mark">
            <Icon name="shield" />
          </div>
          <button type="button" className="icon-button" aria-label="إغلاق" onClick={closePromote}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">الترقية إلى مدير النظام</div>
          <h2>منح صلاحيات مدير النظام</h2>
          <p className="dialog-intro">
            {detail
              ? <>سيصبح <bdi dir="auto">{detail.name}</bdi> مدير النظام. يستخدم مديرو النظام البريد الإلكتروني لتسجيل الدخول، لذا اختر بريدًا لهذا الحساب.</>
              : 'اختر بريدًا إلكترونيًا لمدير النظام.'}
          </p>
          <label className="promote-field" htmlFor="promoteEmail">
            <span>البريد الإلكتروني لمدير النظام</span>
            <span className="promote-input">
              <Icon name="mail" />
              <input
                id="promoteEmail"
                type="email" dir="ltr"
                inputMode="email"
                autoComplete="off"
                maxLength={254}
                placeholder="البريد الإلكتروني لمدير النظام"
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
            يصبح الحساب نشطًا بصلاحيات مدير النظام للوصول إلى الكورسات والمستخدمين والطلبات.
            يتم الاحتفاظ بسجل التدريب.
          </p>
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closePromote}>
            إلغاء
          </button>
          <button
            type="button"
            className="button button-promote"
            disabled={busyId === detail?.id}
            onClick={() => void submitPromote()}
          >
            <Icon name="shield" />
            ترقية إلى مدير النظام
          </button>
        </div>
      </dialog>

      <dialog ref={requestRef} className="request-dialog" onClose={closeRequest}>
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="plus-user" />
          </div>
          <button type="button" className="icon-button" aria-label="إغلاق" onClick={closeRequest}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">طلب حساب</div>
          <h2>مراجعة الطلب</h2>
          {requestDialog && (
            <>
              <div className="dialog-user">
                <span className="request-avatar avatar-sage"><bdi dir="auto">{initials(requestDialog.name)}</bdi></span>
                <div>
                  <strong><bdi dir="auto">{requestDialog.name}</bdi></strong>
                  <span>
                    <bdi dir="auto">{requestDialog.job?.name ?? '—'}</bdi> · <bdi dir="auto">{requestDialog.branch?.name ?? '—'}</bdi>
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
                  <dt>الهاتف</dt>
                  <dd><bdi dir="ltr">{requestDialog.phone}</bdi></dd>
                </div>
                <div>
                  <dt>الجنس</dt>
                  <dd>{genderLabel(requestDialog.gender)}</dd>
                </div>
                <div>
                  <dt>الفرع</dt>
                  <dd><bdi dir="auto">{requestDialog.branch?.name ?? '—'}</bdi></dd>
                </div>
                <div>
                  <dt>الوظيفة</dt>
                  <dd><bdi dir="auto">{requestDialog.job?.name ?? '—'}</bdi></dd>
                </div>
                <div>
                  <dt>تاريخ الطلب</dt>
                  <dd>{formatTimestamp(requestDialog.requestedAt)}</dd>
                </div>
              </dl>
              {requestDialog.status === 'PENDING_APPROVAL' ? (
                <p className="dialog-note">
                  <Icon name="shield" />
                  يؤدي القبول إلى إنشاء حساب المتدرّب بكلمة المرور التي اختارها عند التسجيل،
                  ليتمكّن من تسجيل الدخول فورًا.
                </p>
              ) : (
                <p className="dialog-note">
                  <Icon name="clock" />
                  حالة الطلب: {REQUEST_STATUS_META[requestDialog.status].label.toLowerCase()}.
                  يمكن الموافقة فقط على الطلبات التي تنتظر الموافقة.
                </p>
              )}
            </>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closeRequest}>
            إغلاق
          </button>
          {requestDialog?.status === 'PENDING_APPROVAL' && (
            <button
              type="button"
              className="button button-accept"
              disabled={busyId === requestDialog.id}
              onClick={() => void approveRequest(requestDialog)}
            >
              <Icon name="check" />
              قبول الحساب
            </button>
          )}
        </div>
      </dialog>

      {approveFlow && (
        <AutoAssignApproveDialog
          requestId={approveFlow.requestId}
          preview={approveFlow.preview}
          show={show}
          onClose={() => setApproveFlow(null)}
          onApproved={() => {
            setRequestDialog(null);
            requestRef.current?.close();
            setReload((current) => current + 1);
          }}
        />
      )}

      {coursesTarget && (
        <UserCoursesPanel
          key={coursesTarget.id}
          userId={coursesTarget.id}
          userName={coursesTarget.name}
          anchorEl={coursesTarget.anchor}
          onClose={closeCourses}
          onNotify={show}
        />
      )}

      {toastNode}

      {/* Email update dialog */}
      <dialog ref={emailRef} className="request-dialog" onClose={closeEmailDialog}>
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="mail" />
          </div>
          <button type="button" className="icon-button" aria-label="إغلاق" onClick={closeEmailDialog}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">إدارة البريد الإلكتروني</div>
          <h2>{emailDialogName ? (emailWasSet ? 'تغيير البريد الإلكتروني' : 'إضافة بريد إلكتروني') : 'إدارة البريد الإلكتروني'}</h2>
          <p className="dialog-note">
            {emailWasSet
              ? <>تحديث البريد الإلكتروني للمستخدم <bdi dir="auto">{emailDialogName}</bdi>.</>
              : <>إضافة بريد إلكتروني للمستخدم <bdi dir="auto">{emailDialogName}</bdi> لتلقّي الإشعارات.</>}
          </p>
          <div className="form-field">
            <label htmlFor="user-email">البريد الإلكتروني</label>
            <input
              id="user-email"
              type="email" dir="ltr"
              autoComplete="off"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="البريد الإلكتروني للمستخدم"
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
            إلغاء
          </button>
          <button
            type="button"
            className="button button-accept"
            disabled={!newEmail.trim() || busyId === emailDialogId}
            onClick={() => void submitEmail()}
          >
            <Icon name="check" />
            {emailWasSet ? 'تحديث البريد الإلكتروني' : 'إضافة بريد إلكتروني'}
          </button>
        </div>
      </dialog>

      {/* Password reset dialog */}
      <dialog ref={passwordRef} className="request-dialog" onClose={closePasswordDialog}>
        <div className="dialog-header">
          <div className="dialog-mark">
            <Icon name="lock" />
          </div>
          <button type="button" className="icon-button" aria-label="إغلاق" onClick={closePasswordDialog}>
            <Icon name="close" />
          </button>
        </div>
        <div className="dialog-content">
          <div className="dialog-eyebrow">إعادة تعيين كلمة المرور</div>
          <h2>إعادة تعيين كلمة المرور للمستخدم <bdi dir="auto">{passwordDialogName}</bdi></h2>
          <p className="dialog-note">
            عيّن كلمة مرور جديدة لهذا المستخدم. سيحتاج إليها لتسجيل الدخول.
          </p>
          {passwordDialogId && (
            <>
              <div className="form-field">
                <label htmlFor="user-new-password">كلمة المرور الجديدة</label>
                <div className="input-wrap has-eye">
                  <Icon name="lock" />
                  <input
                    id="user-new-password"
                    type={showResetNewPassword ? 'text' : 'password'}
                    dir={newPassword ? 'ltr' : undefined}
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="أدخل كلمة المرور الجديدة"
                    minLength={8}
                    maxLength={128}
                  />
                  <button
                    className="auth-eye"
                    type="button"
                    aria-label={showResetNewPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    onClick={() => setShowResetNewPassword((value) => !value)}
                  >
                    <Icon name="eye" />
                  </button>
                </div>
                <small>يجب ألا تقل عن 8 أحرف.</small>
              </div>
              <div className="form-field">
                <label htmlFor="user-confirm-password">تأكيد كلمة المرور</label>
                <div className="input-wrap has-eye">
                  <Icon name="lock" />
                  <input
                    id="user-confirm-password"
                    type={showResetConfirmPassword ? 'text' : 'password'}
                    dir={confirmPassword ? 'ltr' : undefined}
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="أعد إدخال كلمة المرور الجديدة"
                    minLength={8}
                    maxLength={128}
                  />
                  <button
                    className="auth-eye"
                    type="button"
                    aria-label={showResetConfirmPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    onClick={() => setShowResetConfirmPassword((value) => !value)}
                  >
                    <Icon name="eye" />
                  </button>
                </div>
              </div>
            </>
          )}
          {passwordError && (
            <p className="dialog-error" role="alert">
              <Icon name="close" />
              {passwordError}
            </p>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button button-outline" onClick={closePasswordDialog}>
            إلغاء
          </button>
          <button
            type="button"
            className="button button-accept"
            disabled={!newPassword || !confirmPassword || busyId === passwordDialogId}
            onClick={() => void submitPassword()}
          >
            <Icon name="check" />
            إعادة تعيين كلمة المرور
          </button>
        </div>
      </dialog>
    </>
  );
}
