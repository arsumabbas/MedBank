/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

let monitoringInitialized = false;
let lastReportAt = 0;

function sanitizeClientMessage(raw: unknown): string {
  const str = typeof raw === 'string' ? raw : raw instanceof Error ? raw.message : String(raw || 'Unknown error');
  return str
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[JWT_REDACTED]')
    .slice(0, 260);
}

export function reportClientRuntimeError(params: {
  message: unknown;
  component?: string;
  kind?: string;
  route?: string;
}): void {
  const now = Date.now();
  // Throttle bursts so a render loop cannot flood the backend
  if (now - lastReportAt < 3000) return;
  lastReportAt = now;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const payload = JSON.stringify({
    message: sanitizeClientMessage(params.message),
    component: params.component || 'window',
    kind: params.kind || 'error',
    route: params.route || (typeof window !== 'undefined' ? window.location.pathname : '/'),
  });

  try {
    void fetch('/api/telemetry/client-error', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Telemetry must never crash UI
  }
}

export function initClientErrorMonitoring(): () => void {
  if (typeof window === 'undefined' || monitoringInitialized) {
    return () => {};
  }
  monitoringInitialized = true;

  const onWindowError = (event: ErrorEvent) => {
    reportClientRuntimeError({
      message: event.error?.message || event.message || 'Unhandled window error',
      component: event.filename ? event.filename.split('/').pop() : 'window',
      kind: 'window_error',
    });
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    reportClientRuntimeError({
      message:
        event.reason instanceof Error
          ? event.reason.message
          : typeof event.reason === 'string'
          ? event.reason
          : 'Unhandled promise rejection',
      component: 'promise',
      kind: 'unhandled_rejection',
    });
  };

  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    window.removeEventListener('error', onWindowError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
    monitoringInitialized = false;
  };
}
