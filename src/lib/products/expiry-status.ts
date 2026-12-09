export type ProductExpiryStatus = {
  kind: "expired" | "expiring";
  daysLeft: number;
  label: string;
};

/**
 * Returns expired / near-expiry status for a product with expiry_date set,
 * or null if no expiry date is set or it is beyond the alert window.
 */
export function getProductExpiryStatus(
  expiryDate: string | null | undefined,
  alertDays?: number | null,
  todayIso?: string,
): ProductExpiryStatus | null {
  if (!expiryDate) return null;
  const expMs = Date.parse(`${expiryDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(expMs)) return null;
  const nowStr = todayIso || new Date().toISOString().slice(0, 10);
  const nowMs = Date.parse(`${nowStr}T00:00:00Z`);
  const daysLeft = Math.floor((expMs - nowMs) / 86_400_000);
  const threshold = Math.max(1, Number(alertDays || 30));
  if (daysLeft < 0) {
    return { kind: "expired", daysLeft, label: "Expired" };
  }
  if (daysLeft <= threshold) {
    return {
      kind: "expiring",
      daysLeft,
      label: daysLeft === 0 ? "Expires today" : `Exp in ${daysLeft}d`,
    };
  }
  return null;
}
