import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';

import { AppShell } from './components/layout/AppShell';
import { IconSprite } from './components/ui/Icons';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import Dashboard from './pages/Dashboard';
import Courses from './pages/Courses';
import CreateAccountPage from './pages/auth/CreateAccountPage';
import ForgotPasswordPage from './pages/auth/ForgotPasswordPage';
import ResetPasswordPage from './pages/auth/ResetPasswordPage';
import SignInPage from './pages/auth/SignInPage';
import LearningPaths from './pages/LearningPaths';
import StudentAssignment from './pages/StudentAssignment';
import StudentDashboard from './pages/StudentDashboard';
import Submissions from './pages/Submissions';
import UsersPage from './pages/UsersPage';
import type { Role } from './types';

function Protected({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="full-page-state">Loading session…</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to={user.role === 'ADMIN' ? '/dashboard' : '/me'} replace />;
  }
  return <AppShell>{children}</AppShell>;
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
            <Protected roles={['ADMIN']}>
              <UsersPage />
            </Protected>
          }
        />
        <Route
          path="/me"
          element={
            <Protected roles={['STUDENT']}>
              <StudentDashboard />
            </Protected>
          }
        />
        <Route
          path="/me/assignments/:id"
          element={
            <Protected roles={['STUDENT']}>
              <StudentAssignment />
            </Protected>
          }
        />
        <Route
          path="/"
          element={
            <Protected>
              <Navigate to="/dashboard" replace />
            </Protected>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthProvider>
  );
}
