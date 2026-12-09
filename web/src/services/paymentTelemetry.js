export function reportAndroidPayment(attemptId, event, meta = {}) {
  if (!attemptId || typeof window.electronAPI?.reportPaymentTelemetry !== 'function') return;
  try {
    const {price, days, kind, reason} = meta;
    const payload = {attempt_id: attemptId, event_id: crypto.randomUUID(), event, channel: 'android',
      ...(Number.isInteger(price) && price > 0 ? {price} : {}),
      ...(Number.isInteger(days) && days > 0 ? {days} : {}),
      ...(['subscription', 'slots', 'custom'].includes(kind) ? {kind} : {}),
      ...(typeof reason === 'string' ? {reason} : {})};
    Promise.resolve(window.electronAPI.reportPaymentTelemetry(payload)).catch(() => {});
  } catch {
    // All telemetry is best effort; never make checkout depend on it.
  }
}
