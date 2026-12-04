import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { isStaffPath } from '@/lib/staff-routes';

/**
 * Adds `noindex, nofollow` to the page head while a staff or team screen is
 * open (checker, HOD desk, teacher review, games), and removes it when the
 * visitor moves on. Rendered once next to CanonicalTag, so no staff page has to
 * remember to do it. robots.txt carries the matching Disallow lines.
 */
export const StaffNoIndex = () => {
  const { pathname } = useLocation();
  const staff = isStaffPath(pathname);

  useEffect(() => {
    if (!staff) return;
    const tag = document.createElement('meta');
    tag.name = 'robots';
    tag.content = 'noindex, nofollow';
    document.head.appendChild(tag);
    return () => tag.remove();
  }, [staff]);

  return null;
};

export default StaffNoIndex;
