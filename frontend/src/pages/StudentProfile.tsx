import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useAuth } from '../contexts/AuthContext';
import ProfileView from '../features/profile/ProfileView';
import type { LearningStats, StudentDashboard as StudentDashboardData } from '../types';

export default function StudentProfile() {
  const { user } = useAuth();
  const [dashboard, setDashboard] = useState<StudentDashboardData | null>(null);
  const [stats, setStats] = useState<LearningStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [dashboardResult, statsResult] = await Promise.all([
        api.myDashboard(),
        api.getMyLearningStats(),
      ]);
      setDashboard(dashboardResult);
      setStats(statsResult);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل ملفك الشخصي.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (loading) {
    return <div className="sp-lesson-state">جارٍ تحميل ملفك الشخصي…</div>;
  }

  if (error || !user) {
    return (
      <section className="sp-lesson-state" aria-live="polite">
        <span className="empty-state-icon">
          <Icon name="close" />
        </span>
        <strong>الملف الشخصي غير متاح</strong>
        <p dir="auto">{error || 'تعذّر تحميل ملفك التعليمي.'}</p>
        <Link className="clear-filters-button" to="/me">
          العودة إلى تعلُّمي
        </Link>
      </section>
    );
  }

  return (
    <ProfileView name={user.name} self showGlobalRank dashboard={dashboard} stats={stats} />
  );
}
