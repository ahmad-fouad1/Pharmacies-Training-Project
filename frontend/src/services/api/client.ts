import type {
  AccountRequestAutoAssignPreview,
  AccountRequestItem,
  AccountRequestStatus,
  AdminAssignment,
  AdminQuestion,
  AnalyticsOverview,
  AssignmentStatus,
  CompletionEvaluation,
  CourseCreateInput,
  CourseDetail,
  CourseListItem,
  CourseRecord,
  CourseStatus,
  CurrentUser,
  DetailedProgress,
  Gender,
  LearningPathListItem,
  LearningStats,
  LearnerProfile,
  LoginResult,
  PaginationMeta,
  PathAssignResult,
  PathAutoAssign,
  PathCourseEntry,
  PathCoursesChange,
  PathDetail,
  QuestionAnswer,
  QuestionCreateInput,
  QuestionRecord,
  ReferenceItem,
  RegisterInput,
  Role,
  SkippingPolicy,
  StudentAssignment,
  StudentAssignmentDetail,
  StudentDashboard,
  StudentDetail,
  StudentListItem,
  StudentQuestionList,
  SubmissionAttachmentInput,
  SubmissionDetail,
  SubmissionListItem,
  SubmissionRecord,
  SubmissionReviewInput,
  SubmissionReviewStatus,
  UserStatus,
} from '../../types';
import { notifyUnauthorized } from '../../lib/events';
import { arabicMessageForCode } from './errorMessages.ar';

const API_URL = (import.meta.env.VITE_API_URL || '/api/v1').replace(/\/$/, '');
export const TOKEN_KEY = 'portal_token';

const PUBLIC_AUTH_PATHS = new Set([
  '/auth/login',
  '/auth/forgot-password',
  '/auth/reset-password',
]);

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) ?? '';
}

export function setToken(value: string) {
  localStorage.setItem(TOKEN_KEY, value);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

const INVISIBLE_FORMAT_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

export function stripInvisibleChars(raw: string): string {
  return raw.replace(INVISIBLE_FORMAT_CHARS, '').replace(/\u00A0/g, ' ');
}

export function toAsciiDigits(raw: string): string {
  return raw
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes an Egyptian mobile input while typing or pasting: strips invisible
 * BiDi marks, converts Arabic-Indic/Persian digits, unwraps +20/0020 prefixes,
 * and caps at 11 digits.
 */
export function normalizeEgyptianPhoneInput(raw: string): string {
  const compact = toAsciiDigits(stripInvisibleChars(raw)).replace(/[\s\-().]/g, '');
  const egyptPrefix = /^(?:\+20|0020)(0?1\d{0,9})$/.exec(compact);
  if (egyptPrefix) {
    const local = egyptPrefix[1].startsWith('0') ? egyptPrefix[1] : `0${egyptPrefix[1]}`;
    return local.slice(0, 11);
  }
  const bare20Prefix = /^20(0?1\d{9})$/.exec(compact);
  if (bare20Prefix) {
    const local = bare20Prefix[1].startsWith('0') ? bare20Prefix[1] : `0${bare20Prefix[1]}`;
    return local.slice(0, 11);
  }
  return compact.replace(/\D/g, '').slice(0, 11);
}

/**
 * Canonicalizes a password on creation/reset so invisible clipboard BiDi marks,
 * outer whitespace, and Arabic-Indic digits (emitted when show-password switches
 * an input to type="text" on Arabic mobile keyboards) match ASCII login input.
 */
export function normalizePasswordInput(raw: string): string {
  return toAsciiDigits(stripInvisibleChars(raw.normalize('NFC'))).trim();
}

export function normalizeLoginIdentifier(
  raw: string,
): { phone: string } | { email: string } {
  const trimmed = stripInvisibleChars(raw).trim();
  if (trimmed.includes('@')) {
    return { email: trimmed.toLowerCase() };
  }

  const asciiDigits = toAsciiDigits(trimmed);
  const compact = asciiDigits.replace(/[\s\-().]/g, '');

  const egyptPrefix = /^(?:\+20|0020|20)(0?1\d{9})$/.exec(compact);
  const normalized = egyptPrefix
    ? egyptPrefix[1].startsWith('0')
      ? egyptPrefix[1]
      : `0${egyptPrefix[1]}`
    : compact;

  return /^\d+$/.test(normalized)
    ? { phone: normalized }
    : { email: trimmed.toLowerCase() };
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  // fetch sets the multipart boundary itself; declaring a Content-Type here
  // would overwrite it and the server could not parse the body.
  const isFormData = options.body instanceof FormData;
  const currentToken = getToken();
  const shouldAttachAuth = Boolean(currentToken) && !PUBLIC_AUTH_PATHS.has(path);

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...(shouldAttachAuth ? { Authorization: `Bearer ${currentToken}` } : {}),
      ...(options.headers ?? {}),
    },
  }).catch((error: unknown) => {
    if (error instanceof TypeError) {
      throw new TypeError(arabicMessageForCode('NETWORK_ERROR'), { cause: error });
    }
    throw error;
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string } } | null)
      ?.error;
    const code = error?.code ?? (response.status === 429 ? 'RATE_LIMITED' : 'INTERNAL_ERROR');
    if (
      response.status === 401 &&
      currentToken &&
      getToken() === currentToken &&
      path !== '/auth/login'
    ) {
      clearToken();
      notifyUnauthorized();
    }
    throw new ApiError(response.status, code, arabicMessageForCode(code));
  }
  return body as T;
}

function queryString(params: Record<string, string | number | boolean | undefined>) {
  const entries = Object.entries(params).filter(
    ([, value]) => value !== undefined && value !== '',
  );
  if (entries.length === 0) return '';
  const search = new URLSearchParams();
  for (const [key, value] of entries) search.set(key, String(value));
  return `?${search.toString()}`;
}

export interface StudentListQuery {
  search?: string;
  branchId?: string;
  jobId?: string;
  gender?: Gender;
  status?: UserStatus;
  role?: 'ADMIN';
  page?: number;
  pageSize?: number;
}

export interface AssignmentListQuery {
  userId?: string;
  courseId?: string;
  status?: AssignmentStatus;
  overdue?: boolean;
  page?: number;
  pageSize?: number;
}

export interface AssignmentUpdateInput {
  status?: AssignmentStatus;
  durationDays?: number;
  startDate?: string;
  dueDate?: string;
  skipping?: SkippingPolicy;
  hidden?: boolean;
}

/** What DELETE /assignments/:id wiped for one learner and one course. */
export interface RemovedAssignmentInfo {
  assignmentId: string;
  userId: string;
  userName: string;
  courseId: string;
  courseTitle: string;
  status: AssignmentStatus;
  submissions: number;
  questionAnswers: number;
  performanceLogs: number;
}

export interface QuestionListQuery {
  checkpoint?: number;
  isActive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CourseListQuery {
  search?: string;
  status?: CourseStatus;
  page?: number;
  pageSize?: number;
}

export interface AccountRequestListQuery {
  status?: AccountRequestStatus;
  page?: number;
  pageSize?: number;
}

export interface LearningPathListQuery {
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface MyAssignmentListQuery {
  status?: AssignmentStatus;
  page?: number;
  pageSize?: number;
}

export interface SubmissionListQuery {
  status?: SubmissionReviewStatus;
  courseId?: string;
  userId?: string;
  page?: number;
  pageSize?: number;
}

export const api = {
  login(identifier: string, password: string) {
    const body = { ...normalizeLoginIdentifier(identifier), password };
    return request<LoginResult>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  async me() {
    const { user } = await request<{ user: CurrentUser }>('/auth/me');
    return user;
  },

  register(input: RegisterInput) {
    return request<{ message: string }>('/users', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  forgotPassword(email: string) {
    return request<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  resetPassword(input: { token: string; password: string; confirmPassword: string }) {
    return request<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listBranches() {
    return request<{ branches: ReferenceItem[] }>('/reference-data/branches');
  },

  listJobs() {
    return request<{ jobs: ReferenceItem[] }>('/reference-data/jobs');
  },

  listStudents(query: StudentListQuery = {}) {
    return request<{ students: StudentListItem[]; meta: PaginationMeta }>(
      `/students${queryString({ ...query })}`,
    );
  },

  getStudent(id: string) {
    return request<{ student: StudentDetail }>(`/students/${id}`);
  },

  activateStudent(id: string) {
    return request<{ student: StudentListItem }>(`/students/${id}/activate`, {
      method: 'PATCH',
    });
  },

  inactivateStudent(id: string) {
    return request<{ student: StudentListItem }>(`/students/${id}/inactivate`, {
      method: 'PATCH',
    });
  },

  updateStudentEmail(id: string, email: string) {
    return request<{ id: string; name: string; email: string }>(`/students/${id}/email`, {
      method: 'PATCH',
      body: JSON.stringify({ email }),
    });
  },

  adminResetPassword(id: string, password: string) {
    return request<{ success: boolean; userName: string }>(`/students/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  deleteStudent(id: string) {
    return request<void>(`/students/${id}`, { method: 'DELETE' });
  },

  /**
   * Promote a student to an active administrator. Admins sign in by email, so
   * the address is required and must not belong to another account.
   */
  promoteStudent(id: string, email: string) {
    return request<{ user: StudentListItem }>(`/students/${id}`, {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
  },

  /**
   * Move a learner between student and branch manager. Administrators are not
   * reachable through this call — they are appointed by `promoteStudent`.
   */
  setStudentRole(id: string, role: Extract<Role, 'STUDENT' | 'MANAGER'>) {
    return request<{ user: StudentListItem }>(`/students/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },

  studentCount() {
    return request<{ meta: PaginationMeta }>(`/students${queryString({ pageSize: 1 })}`);
  },

  listAccountRequests(query: AccountRequestListQuery = {}) {
    return request<{ requests: AccountRequestItem[]; meta: PaginationMeta }>(
      `/account-requests${queryString({ ...query })}`,
    );
  },

  accountRequestCount(status?: AccountRequestStatus) {
    return request<{ meta: PaginationMeta }>(
      `/account-requests${queryString({ status, pageSize: 1 })}`,
    );
  },

  previewAccountRequestAutoAssign(id: string) {
    return request<AccountRequestAutoAssignPreview>(`/account-requests/${id}/auto-assign-preview`);
  },

  approveAccountRequest(id: string, pathIds?: string[]) {
    return request<{
      user: StudentListItem;
      autoAssignedPaths?: Array<{ pathId: string; name: string }>;
    }>(`/account-requests/${id}/approve`, {
      method: 'POST',
      body: pathIds ? JSON.stringify({ pathIds }) : undefined,
    });
  },

  courseCount(status?: CourseStatus) {
    return request<{ meta: PaginationMeta }>(
      `/courses${queryString({ status, pageSize: 1 })}`,
    );
  },

  listCourses(query: CourseListQuery = {}) {
    return request<{ courses: CourseListItem[]; meta: PaginationMeta }>(
      `/courses${queryString({ ...query })}`,
    );
  },

  createCourse(input: CourseCreateInput) {
    return request<{ course: CourseRecord }>('/courses', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getCourse(id: string) {
    return request<{ course: CourseDetail }>(`/courses/${id}`);
  },

  getCourseAssignedUsers(id: string) {
    return request<{ userIds: string[] }>(`/courses/${id}/assigned-users`);
  },

  updateCourse(id: string, input: Partial<CourseCreateInput>) {
    return request<{ course: CourseRecord }>(`/courses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  deleteCourse(id: string) {
    return request<void>(`/courses/${id}`, { method: 'DELETE' });
  },

  createQuestion(courseId: string, input: QuestionCreateInput) {
    return request<{ question: QuestionRecord }>(
      `/courses/${courseId}/questions`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  listCourseQuestions(courseId: string, query: QuestionListQuery = {}) {
    return request<{ questions: AdminQuestion[]; meta: PaginationMeta }>(
      `/courses/${courseId}/questions${queryString({ ...query })}`,
    );
  },

  /** Rejected with 409 QUESTION_NOT_DELETABLE once answers exist. */
  deleteCourseQuestion(courseId: string, questionId: string) {
    return request<void>(`/courses/${courseId}/questions/${questionId}`, {
      method: 'DELETE',
    });
  },

  /** Assign one course to one student, optionally overriding the default window in days or start date. */
  assignCourse(
    userId: string,
    courseId: string,
    skipping?: SkippingPolicy,
    durationDays?: number,
    startDate?: string,
  ) {
    return request<{ assignment: AdminAssignment }>('/assignments', {
      method: 'POST',
      body: JSON.stringify({
        userId,
        courseId,
        ...(skipping !== undefined ? { skipping } : {}),
        ...(durationDays !== undefined ? { durationDays } : {}),
        ...(startDate ? { startDate } : {}),
      }),
    });
  },

  listAssignments(query: AssignmentListQuery = {}) {
    return request<{ assignments: AdminAssignment[]; meta: PaginationMeta }>(
      `/assignments${queryString({ ...query })}`,
    );
  },

  /** Hide or unhide an assignment — the reversible alternative to Remove. */
  updateAssignment(id: string, input: AssignmentUpdateInput) {
    return request<{ assignment: AdminAssignment }>(`/assignments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  /** Remove: deletes the assignment and everything the learner produced for that course. */
  removeAssignment(id: string) {
    return request<{ removed: RemovedAssignmentInfo }>(`/assignments/${id}`, {
      method: 'DELETE',
    });
  },

  listLearningPaths(query: LearningPathListQuery = {}) {
    return request<{
      learningPaths: LearningPathListItem[];
      meta: PaginationMeta;
    }>(`/learning-paths${queryString({ ...query })}`);
  },

  async getLearningPath(id: string) {
    const { learningPath } = await request<{ learningPath: PathDetail }>(
      `/learning-paths/${id}`,
    );
    return learningPath;
  },

  async getLearningPathAssignedUsers(id: string) {
    const { userIds } = await request<{ userIds: string[] }>(
      `/learning-paths/${id}/assigned-users`,
    );
    return userIds;
  },

  /**
   * Full replace: the backend swaps the whole listing, so callers must read the
   * path first and resend the courses they want to keep.
   */
  setPathCourses(id: string, courses: PathCourseEntry[]) {
    return request<{ changes: PathCoursesChange }>(
      `/learning-paths/${id}/courses`,
      { method: 'PUT', body: JSON.stringify({ courses }) },
    );
  },

  /**
   * Syncs a learning path onto users. The backend never duplicates an existing
   * course assignment — it re-links, revives, or skips and reports each outcome
   * in `summary`. At most 100 user ids are accepted per call.
   */
  assignPathUsers(id: string, userIds: string[], startDate?: string) {
    return request<PathAssignResult>(`/learning-paths/${id}/assign`, {
      method: 'POST',
      body: JSON.stringify({ userIds, ...(startDate ? { startDate } : {}) }),
    });
  },

  learningPathCount() {
    return request<{ meta: PaginationMeta }>(
      `/learning-paths${queryString({ pageSize: 1 })}`,
    );
  },

  createLearningPath(name: string, autoAssign?: PathAutoAssign) {
    return request<{ id: string; name: string; courseCount: number }>(
      '/learning-paths',
      {
        method: 'POST',
        body: JSON.stringify({ name, ...(autoAssign ? { autoAssign } : {}) }),
      },
    );
  },

  renameLearningPath(id: string, name: string) {
    return request<{ learningPath: { id: string; name: string } }>(
      `/learning-paths/${id}`,
      { method: 'PATCH', body: JSON.stringify({ name }) },
    );
  },

  setPathAutoAssign(id: string, autoAssign: PathAutoAssign) {
    return request<{ learningPath: { id: string; name: string } }>(
      `/learning-paths/${id}`,
      { method: 'PATCH', body: JSON.stringify({ autoAssign }) },
    );
  },

  deleteLearningPath(id: string) {
    return request<void>(`/learning-paths/${id}`, { method: 'DELETE' });
  },

  pendingSubmissionCount() {
    return request<{ meta: PaginationMeta }>(
      `/submissions${queryString({ status: 'NOT_REVIEWED', pageSize: 1 })}`,
    );
  },

  listSubmissions(query: SubmissionListQuery = {}) {
    return request<{ submissions: SubmissionListItem[]; meta: PaginationMeta }>(
      `/submissions${queryString({ ...query })}`,
    );
  },

  getSubmission(id: string) {
    return request<SubmissionDetail>(`/submissions/${id}`);
  },

  reviewSubmission(id: string, input: SubmissionReviewInput) {
    return request<{ submission: SubmissionDetail }>(`/submissions/${id}/review`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  /** Admin triggers a full redo: deletes submission + resets assignment. */
  redoSubmission(id: string) {
    return request<{ message: string; assignmentId: string }>(`/submissions/${id}/redo`, {
      method: 'POST',
    });
  },

  /** Admin statistics: leaderboard, attention lists and branch comparison. */
  getAnalyticsOverview(lowThreshold?: number, branchId?: string) {
    return request<AnalyticsOverview>(
      `/analytics/overview${queryString({ lowThreshold, branchId })}`,
    );
  },

  /**
   * Attachment bytes are served behind the auth header, so an <img>/<audio>
   * src cannot reach them — fetch the bytes and hand back a blob instead.
   */
  async loadSubmissionAttachment(id: string, attachmentId: string) {
    const currentToken = getToken();
    const response = await fetch(
      `${API_URL}/submissions/${id}/attachments/${attachmentId}/preview`,
      { headers: currentToken ? { Authorization: `Bearer ${currentToken}` } : {} },
    ).catch((error: unknown) => {
      if (error instanceof TypeError) {
        throw new TypeError(arabicMessageForCode('NETWORK_ERROR'), { cause: error });
      }
      throw error;
    });
    if (!response.ok) {
      if (response.status === 401 && currentToken && getToken() === currentToken) {
        clearToken();
        notifyUnauthorized();
      }
      throw new ApiError(
        response.status,
        'ATTACHMENT_PREVIEW_FAILED',
        arabicMessageForCode('ATTACHMENT_PREVIEW_FAILED'),
      );
    }
    
    // Re-wrap with the stored MIME type: a blob: URL carries no extension, so
    // the decoder relies entirely on this type to pick a container format.
    const blob = await response.blob();
    const contentType = response.headers.get('Content-Type');
    if (contentType) return new Blob([blob], { type: contentType });
    return blob;
  },

  /* ---- Student portal (/me) -------------------------------------------- */

  myDashboard() {
    return request<StudentDashboard>('/me/dashboard');
  },

  /** Get detailed learning statistics and performance metrics. */
  getMyLearningStats() {
    return request<LearningStats>('/me/stats');
  },

  /**
   * Another learner's statistics page. A manager may only reach their own
   * branch; anyone outside it answers as not found.
   */
  learnerProfile(id: string) {
    return request<LearnerProfile>(`/users/${id}/profile`);
  },

  listMyAssignments(query: MyAssignmentListQuery = {}) {
    return request<{ assignments: StudentAssignment[]; meta: PaginationMeta }>(
      `/me/assignments${queryString({ ...query })}`,
    );
  },

  getMyAssignment(id: string) {
    return request<{ assignment: StudentAssignmentDetail }>(
      `/me/assignments/${id}`,
    );
  },

  /** Idempotent while IN_PROGRESS; returns the refreshed detail either way. */
  startMyAssignment(id: string) {
    return request<{ assignment: StudentAssignmentDetail }>(
      `/me/assignments/${id}/start`,
      { method: 'POST' },
    );
  },

  /** The player reached the end of the lesson video; the first report is the one kept. */
  markMyAssignmentVideoEnded(id: string) {
    return request<{ videoEndedAt: string | null }>(
      `/me/assignments/${id}/video-ended`,
      { method: 'POST' },
    );
  },

  /** Whether the student may seek forward/backward in the lesson video. */
  getAssignmentSkippingPolicy(id: string) {
    return request<{ skipping: SkippingPolicy }>(
      `/me/assignments/${id}/skipping-policy`,
      { method: 'GET' },
    );
  },

  /** A finish the student asks for: `evaluation` is null when already COMPLETED. */
  completeMyAssignment(id: string) {
    return request<{
      assignment: StudentAssignmentDetail;
      evaluation: CompletionEvaluation | null;
    }>(`/me/assignments/${id}/complete`, { method: 'POST' });
  },

  listMyAssignmentQuestions(id: string, checkpoint?: number) {
    return request<StudentQuestionList>(
      `/me/assignments/${id}/questions${queryString({ checkpoint })}`,
    );
  },

  answerMyAssignmentQuestion(
    id: string,
    questionId: string,
    selectedAnswer: string,
    attemptNumber?: number,
    timeToAnswer?: number,
  ) {
    return request<{ myAnswer: QuestionAnswer; progress: DetailedProgress }>(
      `/me/assignments/${id}/questions/${questionId}/answer`,
      {
        method: 'POST',
        body: JSON.stringify({ selectedAnswer, attemptNumber, timeToAnswer }),
      },
    );
  },

  /**
   * Additive: only the files in this request are stored. Existing bytes are not
   * readable by the student, so removals must go through
   * `deleteMySubmissionAttachment` instead of resending a shorter list.
   *
   * The body is multipart/form-data so the server can enforce the 5 MB submission
   * budget while the request arrives rather than after buffering it.
   */
  submitMyAssignment(id: string, attachments: SubmissionAttachmentInput[]) {
    const form = new FormData();
    const voice = attachments.find((item) => item.type === 'VOICE');
    // Text fields first: multer exposes req.body to the validation middleware
    // only once a part's bytes have been written, so a trailing field is fine
    // but a leading one keeps the ordering predictable.
    if (voice?.durationSeconds !== undefined) {
      form.append('voiceDurationSeconds', String(voice.durationSeconds));
    }
    for (const attachment of attachments) {
      form.append(
        attachment.type === 'VOICE' ? 'voice' : 'images',
        attachment.file,
        attachment.fileName,
      );
    }
    return request<{ submission: SubmissionRecord }>(
      `/me/assignments/${id}/submissions`,
      { method: 'POST', body: form },
    );
  },

  deleteMySubmissionAttachment(id: string, attachmentId: string) {
    return request<{ submission: SubmissionRecord | null }>(
      `/me/assignments/${id}/submissions/attachments/${attachmentId}`,
      { method: 'DELETE' },
    );
  },

  getVapidPublicKey() {
    return request<{ publicKey: string }>('/notifications/vapid-public-key');
  },

  subscribeToPush(subscription: { endpoint: string; keys: { p256dh: string; auth: string } }) {
    return request<{ success: boolean }>('/notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify(subscription),
    });
  },

  unsubscribeFromPush(endpoint: string) {
    return request<{ success: boolean }>(`/notifications/unsubscribe?endpoint=${encodeURIComponent(endpoint)}`, {
      method: 'DELETE',
    });
  },
};
