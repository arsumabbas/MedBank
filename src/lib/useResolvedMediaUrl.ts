/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { LOCAL_APKG_MEDIA_PREFIX, resolveLocalApkgMediaUrl } from './localApkgStore';

/**
 * Resolves `idb-apkg://...` local IndexedDB media URIs to cached Blob object URLs.
 * Standard `http(s)://`, `data:`, `blob:`, and relative `/api/...` URLs pass straight through.
 */
export function useResolvedMediaUrl(uri?: string | null): string | undefined {
  const isLocal = Boolean(uri && uri.startsWith(LOCAL_APKG_MEDIA_PREFIX));
  const [resolved, setResolved] = useState<string | undefined>(
    isLocal ? undefined : uri || undefined
  );

  useEffect(() => {
    if (!uri) {
      setResolved(undefined);
      return;
    }
    if (!uri.startsWith(LOCAL_APKG_MEDIA_PREFIX)) {
      setResolved(uri);
      return;
    }
    let cancelled = false;
    setResolved(undefined);
    void resolveLocalApkgMediaUrl(uri).then((url) => {
      if (!cancelled) {
        setResolved(url || undefined);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [uri]);

  return resolved;
}
