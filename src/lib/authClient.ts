/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Cookie-backed authenticated fetch wrapper.
 * Supabase access and refresh tokens remain strictly sealed inside the server-issued
 * HttpOnly cookie (`coursology_sb_session`) and are never exposed to frontend JavaScript.
 */
let refreshPromise: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const resp = await fetch('/api/auth/session', {
        credentials: 'include',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      if (!resp.ok) return false;
      const data = await resp.json();
      return Boolean(data.authenticated);
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const makeRequest = () => {
    const headers = new Headers(init.headers);
    if (!headers.has('X-Requested-With')) {
      headers.set('X-Requested-With', 'XMLHttpRequest');
    }
    return fetch(input, {
      ...init,
      credentials: 'include',
      headers,
    });
  };

  const resp = await makeRequest();
  const urlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url;
  const isAuthEndpoint =
    urlStr.includes('/api/auth/login') ||
    urlStr.includes('/api/auth/signup') ||
    urlStr.includes('/api/auth/logout') ||
    urlStr.includes('/api/auth/session');

  if (resp.status === 401 && !isAuthEndpoint) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return makeRequest();
    }
  }

  return resp;
}
