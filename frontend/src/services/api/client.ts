import type {
  AccountRequestItem,
  AccountRequestStatus,
  AdminAssignment,
  AdminQuestion,
  AssignmentStatus,
  CourseCreateInput,
  CourseDetail,
  CourseListItem,
  CourseRecord,
  CourseStatus,
  CurrentUser,
  DetailedProgress,
  Gender,
  LearningPathListItem,
  LoginResult,
  PaginationMeta,
  PathAssignResult,
  PathCourseEntry,
  PathCoursesChange,
  PathDetail,
  QuestionAnswer,
  QuestionCreateInput,
  QuestionRecord,
  ReferenceItem,
  RegisterInput,
  Role,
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

const API_URL = (import.meta.env.VITE_API_URL || '/api/v1').replace(/\/$/, '');
const TOKEN_KEY = 'portal_token';

let token = localStorage.getItem(TOKEN_KEY) ?? '';

export function getToken() {
  return token;
}

export function setToken(value: string) {
  token = value;
  localStorage.setItem(TOKEN_KEY, value);
}

export function clearToken() {
  token = '';
  localStorage.removeItem(TOKEN_KEY);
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
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string } } | null)
      ?.error;
    throw new ApiError(
      response.status,
      error?.code ?? 'INTERNAL_ERROR',
      error?.message ?? `Request failed with status ${response.status}.`,
    );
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
    const isPhone = /^\d+$/.test(identifier.trim());
    const body = isPhone
      ? { phone: identifier.trim(), password }
      : { email: identifier.trim().toLowerCase(), password };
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
    return request<{ user: StudentListItem & { role: Role } }>(`/students/${id}`, {
      method: 'POST',
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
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

  approveAccountRequest(id: string) {
    return request<{ user: StudentListItem }>(`/account-requests/${id}/approve`, {
      method: 'POST',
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

  /** Assign one course to one student, on the course's own default window. */
  assignCourse(userId: string, courseId: string) {
    return request<{ assignment: { id: string } }>('/assignments', {
      method: 'POST',
      body: JSON.stringify({ userId, courseId }),
    });
  },

  listAssignments(query: AssignmentListQuery = {}) {
    return request<{ assignments: AdminAssignment[]; meta: PaginationMeta }>(
      `/assignments${queryString({ ...query })}`,
    );
  },

  /** The API has no DELETE: cancelling (status CANCELLED) is how a user is removed. */
  updateAssignment(id: string, input: AssignmentUpdateInput) {
    return request<{ assignment: AdminAssignment }>(`/assignments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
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

  createLearningPath(name: string) {
    return request<{ id: string; name: string; courseCount: number }>(
      '/learning-paths',
      { method: 'POST', body: JSON.stringify({ name }) },
    );
  },

  renameLearningPath(id: string, name: string) {
    return request<{ learningPath: { id: string; name: string } }>(
      `/learning-paths/${id}`,
      { method: 'PATCH', body: JSON.stringify({ name }) },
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

  /**
   * Attachment bytes are served behind the auth header, so an <img>/<audio>
   * src cannot reach them — fetch the bytes and hand back a blob instead.
   */
  async loadSubmissionAttachment(id: string, attachmentId: string) {
    const response = await fetch(
      `${API_URL}/submissions/${id}/attachments/${attachmentId}/preview`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!response.ok) {
      throw new ApiError(
        response.status,
        'ATTACHMENT_PREVIEW_FAILED',
        'That file could not be loaded.',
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
   * Full replace: the body is the complete set of files. Existing bytes are not
   * readable by the student, so removals must go through
   * `deleteMySubmissionAttachment` instead of resending a shorter list.
   */
  submitMyAssignment(id: string, attachments: SubmissionAttachmentInput[]) {
    return request<{ submission: SubmissionRecord }>(
      `/me/assignments/${id}/submissions`,
      { method: 'POST', body: JSON.stringify({ attachments }) },
    );
  },

  deleteMySubmissionAttachment(id: string, attachmentId: string) {
    return request<{ submission: SubmissionRecord | null }>(
      `/me/assignments/${id}/submissions/attachments/${attachmentId}`,
      { method: 'DELETE' },
    );
  },
};
