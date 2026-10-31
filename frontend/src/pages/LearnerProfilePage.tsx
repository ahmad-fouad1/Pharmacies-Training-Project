import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { api } from '../services/api/client';
import { Icon } from '../components/ui/Icons';
import { useAuth } from '../contexts/AuthContext';
import ProfileView from '../features/profile/ProfileView';
import type { LearnerProfile } from '../types';

export default function LearnerProfilePage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const [profile, setProfile] = useState<LearnerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setProfile(await api.learnerProfile(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر تحميل الملف الشخصي لهذا المتدرّب.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const isAdmin = user?.role === 'ADMIN';

  if (loading) {
    return <div className="sp-lesson-state">جارٍ تحميل الملف الشخصي للمتدرّب…</div>;
  }

  if (error || !profile) {
    return (
      <section className="sp-lesson-state" aria-live="polite">
        <span className="empty-state-icon">
          <Icon name="close" />
        </span>
        <strong>الملف الشخصي غير متاح</strong>
        <p dir="auto">{error || 'تعذّر تحميل بيانات هذا المتدرّب.'}</p>
        <Link className="clear-filters-button" to="/users">
          العودة إلى قائمة المتدرّبين
        </Link>
      </section>
    );
  }

  return (
    <>
      <div className="lp-banner">
        <span className="lp-banner-icon">
          <Icon name="user" />
        </span>
        <div className="lp-banner-copy">
          <strong>عرض ملف <bdi>{profile.user.name}</bdi></strong>
          <span>
            <bdi>{profile.user.branch.name}</bdi> · <bdi>{profile.user.job.name}</bdi>
          </span>
        </div>
        <Link className="sp-panel-link lp-banner-back" to="/users">
          العودة إلى قائمة المتدرّبين
          <Icon name="chevron" />
        </Link>
      </div>

      <ProfileView
        name={profile.user.name}
        self={false}
        showGlobalRank={isAdmin}
        dashboard={profile.dashboard}
        stats={profile.stats}
      />
    </>
  );
}
