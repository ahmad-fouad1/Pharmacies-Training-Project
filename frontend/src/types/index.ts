export type Role = 'ADMIN' | 'STUDENT' | 'MANAGER';
export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
export type Gender = 'MALE' | 'FEMALE';
export type CourseStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type AccountRequestStatus =
  | 'EMAIL_UNVERIFIED'
  | 'PENDING_APPROVAL'
  | 'REJECTED'
  | 'INVITATION_SENT'
  | 'COMPLETED';

export interface AuthUser {
  id: string;
  name: string;
  role: Role;
  status: UserStatus;
}

export interface CurrentUser extends AuthUser {
  phone: string;
  email: string | null;
  gender: Gender;
  branchId: string;
  jobId: string;
  createdAt: string;
}

export interface LoginResult {
  accessToken: string;
  tokenType: string;
  expiresIn: string;
  user: AuthUser;
}

export interface ReferenceItem {
  id: string;
  name: string;
}

export interface CourseListItem {
  id: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  videoUrl: string | null;
  videoDuration: number | null;
  defaultDurationDays: number;
  status: CourseStatus;
  assignmentCount: number;
  createdAt: string;
  updatedAt: string;
}

/** `POST /courses` and `PATCH /courses/:id` return the course without list counts. */
export type CourseRecord = Omit<CourseListItem, 'assignmentCount'>;

/** `GET /courses/:id` returns the course with stats and learning-path memberships. */
export interface CourseDetail extends CourseRecord {
  learningPaths: Array<{ id: string; name: string; courseOrder: number }>;
  stats: {
    assignmentCount: number;
    questionCount: number;
    submissionCount: number;
    notStartedAssignments: number;
    inProgressAssignments: number;
    completedAssignments: number;
    cancelledAssignments: number;
    activeCheckpoints: number[];
  };
}

export interface CourseCreateInput {
  title: string;
  description?: string | null;
  videoUrl?: string | null;
  /** Seconds, as read from the linked video. */
  videoDuration?: number | null;
  defaultDurationDays: number;
  status: CourseStatus;
}

export interface LearningPathListItem {
  id: string;
  name: string;
  courseCount: number;
  assignedStudentCount: number;
  autoAssign: PathAutoAssign;
}

export interface PathAutoRule {
  kind: 'GENDER' | 'JOB';
  value: string;
}

export interface PathAutoAssign {
  enabled: boolean;
  rules: PathAutoRule[];
}

/** One auto-assigned path entry from `GET /account-requests/:id/auto-assign-preview`. */
export interface AutoAssignPreviewPath {
  pathId: string;
  name: string;
  courses: Array<{ id: string; title: string }>;
}

export interface AccountRequestAutoAssignPreview {
  requestName: string;
  paths: AutoAssignPreviewPath[];
}

/** One entry of the full-replace `PUT /learning-paths/:id/courses` body. */
export interface PathCourseEntry {
  courseId: string;
  /** Omit to keep the current override; null falls back to the course default. */
  durationDays?: number | null;
}

export interface PathCourseListing {
  courseOrder: number;
  course: {
    id: string;
    title: string;
    status: CourseStatus;
    defaultDurationDays: number;
    /** The path override; null means the course default is used. */
    durationDays: number | null;
    effectiveDurationDays: number;
  };
  activeQuestionCount: number;
  assignmentCount: number;
}

export interface PathDetail {
  id: string;
  name: string;
  assignedStudentCount: number;
  autoAssign: PathAutoAssign;
  courses: PathCourseListing[];
  /** Student assignment counters across the path's courses. */
  stats?: {
    notStarted: number;
    inProgress: number;
    completed: number;
    cancelled: number;
  };
}

/** What a `PUT /learning-paths/:id/courses` replace actually did. */
export interface PathCoursesChange {
  added: number;
  removed: number;
  reordered: number;
  durationUpdated: number;
  cancelledAssignments: number;
}

/** Per-user roll-up returned by `POST /learning-paths/:id/assign`. */
export interface PathAssignSummary {
  assignedUsers: number;
  updatedUsers: number;
  unchangedUsers: number;
  scheduledCourses: number;
  linkedCourses: number;
  alreadyInPathCourses: number;
  conflicts: number;
}

/** The outcome of syncing one learning path onto a batch of users. */
export interface PathAssignResult {
  learningPath: { id: string; name: string };
  requested: number;
  startDate: string | null;
  summary: PathAssignSummary;
}

export interface QuestionCreateInput {
  questionText: string;
  choices: string[];
  trueAnswer: string;
  checkpoint?: number;
  isActive?: boolean;
}

export interface QuestionRecord {
  id: string;
  courseId: string;
  questionText: string;
  choices: string[];
  trueAnswer: string;
  checkpoint: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A row in the admin question list (`GET /courses/:id/questions`). */
export interface AdminQuestion extends QuestionRecord {
  /** Answers already recorded; anything above zero blocks deletion. */
  submissionCount: number;
}

/** A row in the admin assignment list (`GET /assignments`). */
export interface AdminAssignment {
  id: string;
  userId: string;
  user: {
    id: string;
    name: string;
    job: { id: string; name: string };
    branch: { id: string; name: string };
  };
  courseId: string;
  course: {
    id: string;
    title: string;
    status: CourseStatus;
    videoDuration: number | null;
    defaultDurationDays: number;
  };
  durationDays: number;
  startDate: string;
  dueDate: string;
  status: AssignmentStatus;
  startedAt: string | null;
  completedAt: string | null;
  videoEndedAt: string | null;
  completedLate: boolean;
  overdue: boolean;
  learningPath: { id: string; name: string; courseOrder: number | null } | null;
  pathLinkRemovedAt: string | null;
  performanceRate: number | null;
  skipping: SkippingPolicy;
  hidden: boolean;
}

export interface RegisterInput {
  name: string;
  password: string;
  phone: string;
  gender: Gender;
  branchId: string;
  jobId: string;
}

export interface PaginationMeta {
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface StudentListItem {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  gender: Gender;
  status: UserStatus;
  /** MANAGER learners appear in the same roster as students. */
  role: Role;
  createdAt: string;
  branch: { id: string; name: string };
  job: { id: string; name: string };
}

export interface StudentDetail extends StudentListItem {
  learningPaths: Array<{ id: string; name: string; assignedAt: string }>;
  stats: {
    assignments: {
      total: number;
      notStarted: number;
      inProgress: number;
      completed: number;
      cancelled: number;
      overdue: number;
    };
    submissions: { total: number; pendingReview: number };
  };
}

/** A signup request. It is not a user account yet — approval creates one. */
export interface AccountRequestItem {
  id: string;
  name: string;
  phone: string;
  gender: Gender;
  status: AccountRequestStatus;
  requestedAt: string;
  branch: { id: string; name: string };
  job: { id: string; name: string };
}

/* ---- Student portal (/me) ---------------------------------------------- */

export type AssignmentStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';

export type SkippingPolicy = 'ALLOWED' | 'NOT_ALLOWED';

export type SubmissionReviewStatus = 'NOT_REVIEWED' | 'REVIEWED';
export type SubmissionAttachmentType = 'IMAGE' | 'VOICE';

/** `progress` on a list row: question totals for the course. */
export interface CourseProgress {
  totalQuestions: number;
  answeredQuestions: number;
  correctAnswers: number;
}

export interface CheckpointProgress extends CourseProgress {
  checkpoint: number;
}

/** The richer progress returned by assignment detail and answer calls. */
export interface DetailedProgress extends CourseProgress {
  byCheckpoint: CheckpointProgress[];
}

/** The course shape a student sees — unlike the admin list, it carries the lesson link. */
export interface StudentCourse {
  id: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  videoUrl: string | null;
  videoDuration: number | null;
  status: CourseStatus;
}

export interface StudentAssignment {
  id: string;
  courseId: string;
  course: StudentCourse;
  durationDays: number;
  startDate: string;
  dueDate: string;
  status: AssignmentStatus;
  startedAt: string | null;
  completedAt: string | null;
  videoEndedAt: string | null;
  completedLate: boolean;
  overdue: boolean;
  progress?: CourseProgress;
  performanceRate: number | null;
  skipping: SkippingPolicy;
  hidden: boolean;
}

/** Why the server accepted or refused a manual finish, in the student's own terms. */
export interface CompletionEvaluation {
  completed: boolean;
  scorePercent: number | null;
  checks: {
    videoFinished: boolean;
    submissionRecorded: boolean;
    imageUploaded: boolean;
    voiceUploaded: boolean;
  };
  missing: string[];
}

export interface SubmissionAttachment {
  id: string;
  type: 'IMAGE' | 'VOICE';
  fileName: string | null;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number | null;
  createdAt: string;
}

export interface SubmissionReviewRecord {
  grade: number;
  textReview: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The `submission` summary attached to an assignment detail. */
export interface SubmissionSummary {
  submitted: boolean;
  status: SubmissionReviewStatus | null;
  submittedAt: string | null;
  attachments: SubmissionAttachment[];
  review: SubmissionReviewRecord | null;
}

export interface StudentAssignmentDetail extends StudentAssignment {
  progress: DetailedProgress;
  submission: SubmissionSummary;
}

export interface StudentDashboardSummary {
  total: number;
  notStarted: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  overdue: number;
  dueSoon: number;
}

export interface StudentPathSummary {
  learningPathId: string;
  name: string;
  totalCourses: number;
  notStarted: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  nextDueDate: string | null;
}

export interface StudentDashboard {
  summary: StudentDashboardSummary;
  paths: StudentPathSummary[];
}

export interface QuestionAnswer {
  selectedAnswer: string;
  isCorrect: boolean;
  answeredAt: string;
  attemptNumber?: number;
  timeToAnswer?: number;
  score?: number;
}

export interface StudentQuestion {
  id: string;
  questionText: string;
  choices: string[];
  checkpoint: number;
  myAnswer: QuestionAnswer | null;
}

export interface StudentQuestionList {
  assignment: { id: string; courseId: string; status: AssignmentStatus };
  questions: StudentQuestion[];
}

/** `POST/DELETE` on a submission answer with the submission itself. */
export interface SubmissionRecord {
  id: string;
  userId: string;
  courseId: string;
  status: SubmissionReviewStatus;
  submittedAt: string;
  attachments: SubmissionAttachment[];
  review: SubmissionReviewRecord | null;
}

/** One file in the additive submission upload, sent as multipart/form-data. */
export interface SubmissionAttachmentInput {
  type: 'IMAGE' | 'VOICE';
  fileName: string;
  mimeType: string;
  durationSeconds?: number;
  file: Blob;
}

/* ---- Admin: submissions ------------------------------------------------ */

/** A row in the moderation queue (`GET /submissions`). */
export interface SubmissionListItem {
  id: string;
  student: { id: string; name: string; phone: string };
  course: { id: string; title: string };
  status: SubmissionReviewStatus;
  submittedAt: string;
  imageCount: number;
  voiceCount: number;
  review: { grade: number; reviewedAt: string } | null;
}

/** `GET /submissions/:id` — the full submission plus its owner and course. */
export interface SubmissionDetail extends SubmissionRecord {
  student: { id: string; name: string; phone: string };
  course: { id: string; title: string };
}

export interface SubmissionReviewInput {
  grade: number;
  textReview: string | null;
}

/* ---- Admin: analytics -------------------------------------------------- */

/** One ranked row of `GET /analytics/overview`. Tied scores share a rank, and an
 * admin's ranks stay portfolio-wide even when the page is filtered to one branch. */
export interface LeaderboardEntry {
  /** Competition rank: portfolio-wide for an admin, branch-only for a manager. */
  rank: number;
  totalRanked: number;
  branchRank: number;
  branchTotal: number;
  userId: string;
  name: string;
  branchId: string;
  branchName: string;
  score: number;
  coursesCompleted: number;
  totalCoursesAssigned: number;
  completionRate: number;
}

export type AttentionKind = 'OVERDUE' | 'LATE';

/** One course an admin should look at: open past its due day, or finished late. */
export interface AttentionRow {
  assignmentId: string;
  userId: string;
  name: string;
  phone: string;
  branchName: string;
  courseId: string;
  courseTitle: string;
  kind: AttentionKind;
  dueDate: string;
  completedAt: string | null;
}

/** A completed course whose performance rate fell below the threshold. */
export interface LowPerformer {
  assignmentId: string;
  /** Matched on (userId, courseId) since submissions are not linked to an
   * assignment; review and redo both need it. */
  submissionId: string | null;
  userId: string;
  name: string;
  branchName: string;
  courseId: string;
  courseTitle: string;
  performanceRate: number;
  dueDate: string;
  completedAt: string | null;
}

/** Branch average over learners with at least one completion; null when none. */
export interface BranchComparison {
  branchId: string;
  branchName: string;
  learnerCount: number;
  averageScore: number | null;
}

export interface AnalyticsOverview {
  leaderboard: LeaderboardEntry[];
  attention: {
    lateOrOverdue: AttentionRow[];
    lowPerformers: LowPerformer[];
  };
  branches: BranchComparison[];
  lowThreshold: number;
  branchId: string | null;
  /** True for a branch manager: every list is their own branch and `rank` in a
   * leaderboard row is that learner's branch rank, not a portfolio-wide one. */
  branchScoped: boolean;
}

/* ---- Learner statistics profile ---------------------------------------- */

/** `GET /me/stats` and the stats half of `GET /users/:id/profile`. */
export interface LearningStats {
  /** Null for a learner who has never triggered a stats write. */
  id: string | null;
  userId: string;
  totalCoursesAssigned: number;
  coursesCompleted: number;
  coursesCompletedOnTime: number;
  coursesCompletedLate: number;
  totalLearningMinutes: number;
  totalCompletionDays: number;
  totalQuestionsAnswered: number;
  totalQuestionsCorrect: number;
  totalQuestionsWrong: number;
  totalTimeToAnswerSeconds: number;
  totalPerformancePoints: number | null;
  lastActivityAt: string | null;
  updatedAt: string;
  successRate: number;
  averageTimeToAnswer: number;
  averageCompletionDays: number;
  score: number;
  overallRank: number;
  totalRankedUsers: number;
  branchRank: number;
  branchTotalUsers: number;
}

/** `GET /users/:id/profile` — the /me/profile page for someone else. */
export interface LearnerProfile {
  user: StudentListItem & { branchId: string };
  dashboard: StudentDashboard;
  stats: LearningStats;
}
