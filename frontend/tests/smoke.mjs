import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const files = (dir) =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory() ? files(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
    );
const sourceFiles = files(path.join(root, 'src')).filter(
  (f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts'),
);

// 1) Syntax-check every TypeScript/TSX source file.
for (const file of sourceFiles) {
  const source = fs.readFileSync(file, 'utf8');
  const result = ts.transpileModule(source, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
    fileName: file,
    reportDiagnostics: true,
  });
  const errors = (result.diagnostics || []).filter(
    (d) => d.category === ts.DiagnosticCategory.Error,
  );
  assert.equal(
    errors.length,
    0,
    `syntax errors in ${file}: ${errors
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' '))
      .join('; ')}`,
  );
}

// 2) Expected pages and routes exist.
for (const name of [
  'Dashboard',
  'Courses',
  'LearningPaths',
  'Submissions',
  'UsersPage',
  'StudentDashboard',
  'StudentAssignment',
]) {
  assert.ok(
    fs.existsSync(path.join(root, 'src', 'pages', `${name}.tsx`)),
    `missing page ${name}`,
  );
}
assert.ok(
  fs.existsSync(path.join(root, 'src', 'features', 'courses', 'CreateCourseModal.tsx')),
  'missing component CreateCourseModal',
);
for (const name of ['SignInPage', 'CreateAccountPage', 'ForgotPasswordPage', 'ResetPasswordPage']) {
  assert.ok(
    fs.existsSync(path.join(root, 'src', 'pages', 'auth', `${name}.tsx`)),
    `missing auth page ${name}`,
  );
}
const app = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
for (const route of [
  '/login',
  '/create-account',
  '/forgot-password',
  '/reset-password',
  '/dashboard',
  '/courses',
  '/learning-paths',
  '/submissions',
  '/users',
  '/me',
]) {
  assert.ok(app.includes(`path="${route}"`), `missing route ${route}`);
}

// 3) Every API path used by the client is documented in the backend contract.
  const apiClient = fs.readFileSync(path.join(root, 'src', 'services', 'api', 'client.ts'), 'utf8');
const backendApiDoc = path.join(
  root,
  '..',
  '..',
  'Backend-v2',
  'backend',
  'docs',
  'API.md',
);
if (fs.existsSync(backendApiDoc)) {
  const contract = fs.readFileSync(backendApiDoc, 'utf8');
  for (const endpoint of [
    'POST /auth/login',
    'GET /auth/me',
    'POST /users',
    'POST /auth/forgot-password',
    'POST /auth/reset-password',
    'GET /reference-data/branches',
    'GET /reference-data/jobs',
    'GET /students',
    'GET /courses',
    'GET /account-requests',
    'POST /account-requests/:id/approve',
    'PATCH /students/:id/activate',
    'DELETE /students/:id',
    'GET /submissions',
  ]) {
    assert.ok(contract.includes(endpoint), `backend contract is missing ${endpoint}`);
  }
  const plainPaths = [
    "'/auth/login'",
    "'/auth/me'",
    "'/auth/forgot-password'",
    "'/auth/reset-password'",
    "'/users'",
    "'/reference-data/branches'",
    "'/reference-data/jobs'",
  ];
  const templatePaths = ['`/students`', '`/students/'];
  for (const used of [...plainPaths, ...templatePaths]) {
    assert.ok(
      apiClient.includes(used) || apiClient.includes('`/students${'),
      `client is missing the ${used} endpoint`,
    );
  }
  const coursesPaths = apiClient.split('`/courses${').length - 1;
  assert.ok(coursesPaths >= 2, 'client is missing the GET /courses list and count endpoints');

  const coursesPage = fs.readFileSync(path.join(root, 'src', 'pages', 'Courses.tsx'), 'utf8');
  for (const call of ['listCourses(', 'courseCount(']) {
    assert.ok(coursesPage.includes(call), `Courses page never calls ${call.replace('(', '')}`);
  }

  // GET /auth/me answers with { user }; an un-unwrapped response leaves the
  // session without a role, which redirects protected routes forever.
  assert.ok(
    apiClient.includes('{ user: CurrentUser }'),
    'GET /auth/me envelope is not unwrapped in the API client',
  );

  // Signup requests live in /account-requests — they are not INACTIVE users.
  assert.ok(
    apiClient.includes('`/account-requests${') &&
      apiClient.includes('`/account-requests/'),
    'client is missing the account-requests list/approve endpoints',
  );
  const dashboard = fs.readFileSync(path.join(root, 'src', 'pages', 'Dashboard.tsx'), 'utf8');
  assert.ok(
    dashboard.includes('listAccountRequests('),
    'dashboard never loads account requests',
  );
  assert.ok(
    dashboard.includes('approveAccountRequest('),
    'dashboard never approves account requests',
  );
  for (const stale of ["status: 'INACTIVE'", 'activateStudent(', 'deleteStudent(']) {
    assert.ok(
      !dashboard.includes(stale),
      `dashboard still drives requests through the student-account flow (${stale})`,
    );
  }
  const shell = fs.readFileSync(path.join(root, 'src', 'components', 'layout', 'AppShell.tsx'), 'utf8');
  assert.ok(shell.includes('accountRequestCount('), 'sidebar badge ignores account requests');
  assert.ok(!shell.includes("status: 'INACTIVE'"), 'sidebar badge counts INACTIVE students');

  // Creating a course walks several endpoints; the client must match the contract.
  for (const endpoint of [
    'POST /courses',
    'POST /assignments',
    'POST /courses/:courseId/questions',
    'GET /learning-paths',
    'PUT /learning-paths/:id/courses',
    'POST /learning-paths/:id/assign',
  ]) {
    assert.ok(contract.includes(endpoint), `backend contract is missing ${endpoint}`);
  }
  for (const used of [
    "'/courses'",
    "'/assignments'",
    '`/courses/${courseId}/questions`',
    '`/learning-paths${',
    '`/learning-paths/${id}`',
    '`/learning-paths/${id}/courses`',
    '`/learning-paths/${id}/assign`',
  ]) {
    assert.ok(apiClient.includes(used), `client is missing ${used}`);
  }
}

// 4) The create-course modal drives every optional step through the API client.
const modal = fs.readFileSync(
  path.join(root, 'src', 'features', 'courses', 'CreateCourseModal.tsx'),
  'utf8',
);
for (const call of [
  'createCourse(',
  'createQuestion(',
  'assignCourse(',
  'listStudents(',
  'listLearningPaths(',
  'getLearningPath(',
  'setPathCourses(',
]) {
  assert.ok(modal.includes(call), `create-course modal never calls ${call.replace('(', '')}`);
}

// PUT replaces the whole path listing, so the courses already inside it must be
// read back and resent — otherwise the path silently loses them.
assert.ok(
  modal.indexOf('getLearningPath(') < modal.indexOf('setPathCourses('),
  'path courses are not read before the replace is sent',
);
assert.ok(
  modal.includes("err.code === 'ASSIGNMENT_ALREADY_EXISTS'"),
  'existing assignments are not counted separately',
);
assert.ok(modal.includes('DUPLICATE_RESOURCE'), 'duplicate titles are not surfaced inline');

// The static design uses global class names; the portal keeps the modal
// namespaced so page styles cannot leak into it, and lets <dialog> paint the
// scrim instead of stacking a fixed overlay of its own.
assert.ok(!modal.includes('scrim'), 'modal adds its own scrim element');
assert.ok(
  !/className="(?:modal|scrim|field|input|data-row|shortcut|check|primary|secondary)\b/.test(modal),
  'create-course modal uses un-namespaced design classes',
);

const styles = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
for (const selector of ['.ccm-modal', '.ccm-scroll', '.ccm-footer', '.ccm-data-row']) {
  assert.ok(styles.includes(selector), `missing modal style ${selector}`);
}
assert.ok(
  !/^\s*\.scrim\s*\{/m.test(styles),
  'index.css defines a global .scrim rule that can collide with pages',
);

const coursesPage = fs.readFileSync(path.join(root, 'src', 'pages', 'Courses.tsx'), 'utf8');
assert.ok(
  coursesPage.includes('<CreateCourseModal'),
  'Courses page does not render the create-course modal',
);
assert.ok(
  coursesPage.includes('setCreateOpen(true)'),
  'the Create New Course button never opens the modal',
);
assert.ok(
  !coursesPage.includes("comingSoon('Course creation')"),
  'the Create New Course button is still a placeholder',
);

// 5) The shared assignment selector drives both Assign actions through the API.
const pathsPage = fs.readFileSync(
  path.join(root, 'src', 'pages', 'LearningPaths.tsx'),
  'utf8',
);
const assignmentModal = fs.readFileSync(
  path.join(root, 'src', 'features', 'assignments', 'AssignmentModal.tsx'),
  'utf8',
);
for (const call of ['listStudents(', 'assignCourse(', 'assignPathUsers(']) {
  assert.ok(
    assignmentModal.includes(call),
    `assignment selector never calls ${call.replace('(', '')}`,
  );
}
assert.ok(
  assignmentModal.includes("'ASSIGNMENT_ALREADY_EXISTS'"),
  'a user who already has the course is not counted separately',
);
assert.ok(
  !assignmentModal.includes('scrim'),
  'assignment selector paints its own scrim instead of using the dialog backdrop',
);
// The prototype's two method cards are gone: the user list shows straight away.
assert.ok(
  !assignmentModal.includes('cas-method') && !assignmentModal.includes('choose assignment method'),
  'assignment selector still renders the removed method chooser',
);
assert.ok(
  apiClient.includes('`/learning-paths/${id}/assign`'),
  'client is missing the learning-path assign endpoint',
);

// Both list pages open the same dialog from their Assign action.
// The paths page uses the dedicated mixed-selection modal, so the expected
// component differs per page.
for (const [page, modal, openCall] of [
  [coursesPage, '<AssignmentModal', 'openAssign(course)'],
  [pathsPage, '<PathAssignmentModal', 'openAssign(path)'],
]) {
  assert.ok(page.includes(modal), 'a list page does not render the selector');
  assert.ok(page.includes('action-assign'), 'a list page is missing the Assign action');
  assert.ok(page.includes(openCall), `a list page never opens the selector via ${openCall}`);
}
assert.ok(
  pathsPage.includes('<span>تعيين</span>'),
  'the learning-path Assign action has no label',
);
assert.ok(
  coursesPage.includes('<span>تعيين</span>'),
  'the course Assign action label drifted from the shared Arabic term',
);
assert.ok(
  !coursesPage.includes('action-update'),
  'the course Assign action is still labelled Update',
);
for (const rule of ['.cas-dialog', '.cas-panel', '.cas-btn-primary']) {
  assert.ok(styles.includes(rule), `index.css is missing the ${rule} style`);
}

// 6) The Review action opens the ported course-details dialog, which shows the
// course plus its questions, learning paths and assigned users, and can change
// or delete each of them through the API.
const detailsModal = fs.readFileSync(
  path.join(root, 'src', 'features', 'courses', 'CourseDetailsModal.tsx'),
  'utf8',
);
for (const call of [
  'getCourse(',
  'updateCourse(',
  'deleteCourse(',
  'listCourseQuestions(',
  'deleteCourseQuestion(',
  'listAssignments(',
  'updateAssignment(',
  'removeAssignment(',
  'getLearningPath(',
  'setPathCourses(',
]) {
  assert.ok(
    detailsModal.includes(call),
    `course-details dialog never calls ${call.replace('(', '')}`,
  );
}
assert.ok(
  detailsModal.indexOf('getLearningPath(') < detailsModal.indexOf('setPathCourses('),
  'path courses are not read before the replace is sent',
);
assert.ok(
  detailsModal.includes('{ hidden: newHiddenState }'),
  'Hide no longer sends the hidden flag it toggles',
);
assert.ok(
  !/updateAssignment\([^)]*\{ hidden: true \}/.test(detailsModal),
  'Remove still hides the assignment instead of deleting it',
);
assert.ok(
  apiClient.includes("method: 'DELETE'") && apiClient.includes('/assignments/${id}'),
  'client is missing the assignment delete endpoint',
);
assert.ok(
  !detailsModal.includes("busyId || assignment.status === 'COMPLETED'"),
  'Remove still refuses to delete a finished assignment',
);
assert.ok(
  detailsModal.includes('ستُحذف درجة هذا الكورس وسينخفض المعدل العام'),
  'removing a finished course does not warn that the grade is lost',
);
assert.ok(
  !detailsModal.includes('scrim'),
  'course-details dialog paints its own scrim instead of using the dialog backdrop',
);
assert.ok(
  !/className="(?:modal|modal-header|modal-footer|panel-heading|list-panel|question-row|path-row|user-row|trash-button|close-button|update-button|description-box|metric-box)\b/.test(
    detailsModal,
  ),
  'course-details dialog uses un-namespaced design classes',
);
for (const rule of ['.cod-dialog', '.cod-panel', '.cod-btn-update', '.cod-trash']) {
  assert.ok(styles.includes(rule), `index.css is missing the ${rule} style`);
}
assert.ok(
  coursesPage.includes('<CourseDetailsModal') && coursesPage.includes('setReviewCourseId(course.id)'),
  'the Review action does not open the course-details dialog',
);
assert.ok(
  !fs.existsSync(path.join(root, 'src', 'features', 'courses', 'CourseReviewModal.tsx')),
  'the superseded CourseReviewModal is still present',
);

// 7) Submission uploads travel as multipart files, not base64 JSON: the server
// streams each part to disk and enforces the 5 MB submission budget while the
// request arrives, so the client must hand it real bytes under the right names.
assert.ok(
  apiClient.includes('new FormData()') &&
    apiClient.includes("form.append('voiceDurationSeconds'") &&
    apiClient.includes("attachment.type === 'VOICE' ? 'voice' : 'images'"),
  'submission upload does not build the multipart body the API expects',
);
assert.ok(
  apiClient.includes('options.body instanceof FormData'),
  'the HTTP client still forces Content-Type on a FormData body, which drops the boundary',
);
assert.ok(
  /SubmissionAttachmentInput[\s\S]{0,400}file: Blob/.test(
    fs.readFileSync(path.join(root, 'src', 'types', 'index.ts'), 'utf8'),
  ),
  'SubmissionAttachmentInput does not carry a Blob',
);
for (const file of ['services/api/client.ts', 'pages/StudentAssignment.tsx', 'types/index.ts']) {
  const source = fs.readFileSync(path.join(root, 'src', file), 'utf8');
  assert.ok(
    !source.includes('dataBase64') && !source.includes('readAsBase64'),
    `${file} still encodes attachments as base64`,
  );
}
const studentPage = fs.readFileSync(
  path.join(root, 'src', 'pages', 'StudentAssignment.tsx'),
  'utf8',
);
assert.ok(
  studentPage.includes('const MAX_SUBMISSION_BYTES = 5 * 1024 * 1024') &&
    studentPage.includes('file: draft.file'),
  'the student page does not apply the 5 MB budget to the files it sends',
);

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
assert.match(html, /<html lang="ar" dir="rtl">/);
assert.ok(!html.includes('fonts.googleapis.com'), 'fonts must be self-hosted');
assert.ok(styles.includes('cairo-arabic.woff2') && styles.includes('cairo-latin.woff2'));
const shell = fs.readFileSync(path.join(root, 'src/components/layout/AppShell.tsx'), 'utf8');
assert.ok(shell.includes("label: 'الكورسات'") && shell.includes("label: 'المسارات التعليمية'"));

const errorSource = fs.readFileSync(path.join(root, 'src/services/api/errorMessages.ar.ts'), 'utf8');
const errorModule = ts.transpileModule(errorSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const errorModuleUrl = `data:text/javascript;base64,${Buffer.from(errorModule).toString('base64')}`;
const { arabicMessageForCode, arabicErrorMessages, FALLBACK_AR_MESSAGE } = await import(errorModuleUrl);
for (const message of Object.values(arabicErrorMessages)) assert.match(message, /[\u0600-\u06ff]/);
for (const code of ['UNKNOWN_CODE', '__proto__', 'constructor', 'toString']) {
  assert.equal(arabicMessageForCode(code), FALLBACK_AR_MESSAGE);
}
for (const file of files(path.join(root, '../backend/src')).filter((f) => f.endsWith('.ts'))) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (ts.isNewExpression(node) && node.expression.getText(source) === 'AppError') {
      const code = node.arguments?.[1];
      if (code && ts.isStringLiteral(code)) {
        assert.ok(Object.hasOwn(arabicErrorMessages, code.text), `missing Arabic error: ${code.text}`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

const eventsModuleUrl = `data:text/javascript;base64,${Buffer.from('export function notifyUnauthorized() {}').toString('base64')}`;
const clientModule = ts.transpileModule(apiClient, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
  .replace("'../../lib/events'", JSON.stringify(eventsModuleUrl))
  .replace("'./errorMessages.ar'", JSON.stringify(errorModuleUrl))
  .replace('import.meta.env.VITE_API_URL', "'/api/v1'");
const originalFetch = globalThis.fetch;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: () => null, setItem() {}, removeItem() {} },
});
try {
  const { api, ApiError } = await import(`data:text/javascript;base64,${Buffer.from(clientModule).toString('base64')}`);
  globalThis.fetch = async () => new Response(JSON.stringify({ error: {
    code: 'INVALID_CREDENTIALS', message: 'Invalid credentials.',
  } }), { status: 401 });
  await assert.rejects(api.me(), (error) => error instanceof ApiError
    && error.status === 401 && error.code === 'INVALID_CREDENTIALS'
    && error.message === arabicErrorMessages.INVALID_CREDENTIALS);
  globalThis.fetch = async () => new Response('<html>Bad gateway</html>', { status: 502 });
  await assert.rejects(api.me(), (error) => error.message === FALLBACK_AR_MESSAGE);
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  for (const request of [() => api.me(), () => api.loadSubmissionAttachment('test', 'image')]) {
    await assert.rejects(request(), (error) => error instanceof TypeError
      && error.message === arabicErrorMessages.NETWORK_ERROR);
  }
  const cancelled = new DOMException('Aborted', 'AbortError');
  globalThis.fetch = async () => { throw cancelled; };
  await assert.rejects(api.me(), (error) => error === cancelled);
} finally {
  globalThis.fetch = originalFetch;
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else delete globalThis.localStorage;
}

console.log(`smoke: ${sourceFiles.length} source files OK; Arabic labels and API errors OK`);
