import { useCallback, useEffect, useState } from 'react';

export function matchRoute(pathname) {
  if (pathname === '/' || pathname === '/create') {
    return { name: 'create', params: {} };
  }

  const joinMatch = pathname.match(/^\/join\/([^/]+)$/);
  if (joinMatch) {
    return { name: 'join', params: { token: decodeURIComponent(joinMatch[1]) } };
  }

  const incidentMatch = pathname.match(/^\/incidents\/([^/]+)$/);
  if (incidentMatch) {
    return { name: 'dashboard', params: { incidentId: decodeURIComponent(incidentMatch[1]) } };
  }

  return { name: 'not_found', params: {} };
}

export function useRouter() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [navState, setNavState] = useState(() => window.history.state || null);

  useEffect(() => {
    const handlePopState = (event) => {
      setPathname(window.location.pathname);
      setNavState(event.state || null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((to, state = null, replace = false) => {
    if (replace) {
      window.history.replaceState(state, '', to);
    } else {
      window.history.pushState(state, '', to);
    }
    setPathname(window.location.pathname);
    setNavState(state);
  }, []);

  return {
    pathname,
    navState,
    route: matchRoute(pathname),
    navigate,
  };
}
