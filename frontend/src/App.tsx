import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { AppShell } from './components/layout/AppShell';
import { IconSprite } from './components/ui/Icons';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import AccountPage from './pages/AccountPage';
import Dashboard from './pages/Dashboard';
import Courses from './pages/Courses';
import Analytics from './pages/Analytics';
import CreateAccountPage from './pages/auth/CreateAccountPage';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage';
import ResetPasswordPage from './pages/auth/ResetPasswordPage';
import SignInPage from './pages/auth/SignInPage';
import LearningPaths from './pages/LearningPaths';
import LearnerProfilePage from './pages/LearnerProfilePage';
import StudentAssignment from './pages/StudentAssignment';
import StudentDashboard from './pages/StudentDashboard';
import StudentProfile from './pages/StudentProfile';
import Submissions from './pages/Submissions';
import UsersPage from './pages/UsersPage';
import type { Role } from './types';

/** Both learner roles reach the /me portal; a manager simply has an extra workspace. */
const LEARNER_ROLES: Role[] = ['STUDENT', 'MANAGER'];

function Protected({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="full-page-state">جارٍ التحقق من الجلسة…</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={user.role === 'ADMIN' ? '/dashboard' : '/me'} replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={user?.role === 'ADMIN' ? '/dashboard' : '/me'} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <IconSprite />
      <Routes>
        <Route path="/login" element={<SignInPage />} />
        <Route path="/create-account" element={<CreateAccountPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route
          path="/dashboard"
          element={
            <Protected roles={['ADMIN']}>
              <Dashboard />
            </Protected>
          }
        />
        <Route
          path="/courses"
          element={
            <Protected roles={['ADMIN']}>
              <Courses />
            </Protected>
          }
        />
        <Route
          path="/learning-paths"
          element={
            <Protected roles={['ADMIN']}>
              <LearningPaths />
            </Protected>
          }
        />
        <Route
          path="/submissions"
          element={
            <Protected roles={['ADMIN']}>
              <Submissions />
            </Protected>
          }
        />
        <Route
          path="/users"
          element={
            <Protected roles={['ADMIN', 'MANAGER']}>
              <UsersPage />
            </Protected>
          }
        />
        <Route
          path="/users/:id/profile"
          element={
            <Protected roles={['ADMIN', 'MANAGER']}>
              <LearnerProfilePage />
            </Protected>
          }
        />
        <Route
          path="/analytics"
          element={
            <Protected roles={['ADMIN', 'MANAGER']}>
              <Analytics />
            </Protected>
          }
        />
        <Route
          path="/account"
          element={
            <Protected>
              <AccountPage />
            </Protected>
          }
        />
        <Route
          path="/me"
          element={
            <Protected roles={LEARNER_ROLES}>
              <StudentDashboard />
            </Protected>
          }
        />
        <Route
          path="/me/profile"
          element={
            <Protected roles={LEARNER_ROLES}>
              <StudentProfile />
            </Protected>
          }
        />
        <Route
          path="/me/assignments/:id"
          element={
            <Protected roles={LEARNER_ROLES}>
              <StudentAssignment />
            </Protected>
          }
        />
        <Route
          path="/"
          element={
            <Protected>
              <HomeRedirect />
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
