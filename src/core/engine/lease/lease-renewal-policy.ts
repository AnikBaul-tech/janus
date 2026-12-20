const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Calculates the default automatic renewal interval.
 *
 * A lease is renewed approximately three times during
 * its configured lifetime.
 */
export function resolveRenewalInterval(leaseDurationMs: number): number {
  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs < 1) {
    throw new RangeError("Lease duration must be a positive safe integer");
  }

  const interval = Math.floor(leaseDurationMs / 3);

  if (interval < 1) {
    throw new RangeError("Lease duration is too short for automatic renewal");
  }

  if (interval > MAX_TIMEOUT_MS) {
    throw new RangeError(
      "Calculated renewal interval exceeds the supported timer range",
    );
  }

  return interval;
}
