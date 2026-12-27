/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { registerSW } from 'virtual:pwa-register';

let updateTrigger: ((reloadPage?: boolean) => Promise<void>) | null = null;

export function initServiceWorkerUpdates(options?: {
  onNeedRefresh?: (applyUpdate: () => Promise<void>) => void;
  onOfflineReady?: () => void;
}): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  updateTrigger = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (options?.onNeedRefresh) {
        options.onNeedRefresh(async () => {
          if (updateTrigger) {
            await updateTrigger(true);
          }
        });
      }
    },
    onOfflineReady() {
      options?.onOfflineReady?.();
    },
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      // Check periodically for updates when online without duplicating caches
      setInterval(() => {
        if (navigator.onLine) {
          void registration.update().catch(() => {});
        }
      }, 60 * 60 * 1000);
    },
    onRegisterError(err) {
      console.warn('Service worker registration skipped:', err);
    },
  });
}
