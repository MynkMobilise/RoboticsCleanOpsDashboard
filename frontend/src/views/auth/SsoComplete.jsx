// Landing page after single sign-on. The backend has set the session cookie; load the profile and go on.

import { useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { homeFor, useAuth } from '../../auth/AuthContext.jsx';

export function SsoComplete() {
  const { completeSso } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const next = params.get('next');
    completeSso().then(
      (s) => nav(next && next.startsWith('/') && !next.startsWith('//') ? next : homeFor(s), { replace: true }),
      () => nav(`/login?sso_error=${encodeURIComponent('We could not finish signing you in. Please try again.')}`, { replace: true }),
    );
  }, [completeSso, nav, params]);

  return <div className="boot"><p>Signing you in…</p></div>;
}
