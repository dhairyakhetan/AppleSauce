import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth-context';
import { hasSkippedRole, roleGate } from '@/lib/role-gate';

/**
 * Hook to ensure user has selected a role and agreed to terms.
 * Uses the centralized profile from AuthProvider instead of fetching independently.
 */
export function useRequireRole() {
  const { user, loading: authLoading, profile, profileLoading, profileFailed, retryProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.pathname + location.search;

  useEffect(() => {
    if (authLoading || profileLoading) return;
    if (!user) return;
    // The account could not be read (a bad connection). That is NOT "no role yet": sending a teacher to the role
    // chooser here lets them answer it and lose the teacher role (site-wide audit B1). The caller shows a retry.
    if (profileFailed) return;

    const to = roleGate(profile, { skipped: hasSkippedRole(user.id), from });
    if (to) navigate(to, { replace: true });
  }, [user, authLoading, profile, profileLoading, profileFailed, from, navigate]);

  return { profileFailed: Boolean(user) && !authLoading && !profileLoading && profileFailed, retryProfile };
}

