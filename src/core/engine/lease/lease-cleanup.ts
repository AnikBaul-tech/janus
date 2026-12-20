import type { LeaseHandle } from "../../contracts/lease-handle.js";
import type { LeaseLifecycle } from "./lease-lifecycle.js";
import type { LeaseRenewalScheduler } from "./lease-renewal-scheduler.js";

/**
 * Stops automatic renewal and safely releases a lease.
 *
 * Returns every cleanup or ownership-loss error encountered.
 */
export async function releaseLeaseSafely(
  handle: LeaseHandle,
  lifecycle: LeaseLifecycle,
  scheduler: LeaseRenewalScheduler,
): Promise<unknown[]> {
  const errors: unknown[] = [];

  let schedulerStopped = false;
  let providerLossRecorded = false;

  const recordProviderLoss = (): void => {
    if (!handle.signal.aborted || providerLossRecorded) {
      return;
    }

    providerLossRecorded = true;
    lifecycle.markLost(handle.signal.reason);
    errors.push(handle.signal.reason);
  };

  try {
    await scheduler.stop();
    schedulerStopped = true;
  } catch (error) {
    errors.push(error);
    lifecycle.markLost(error);
  }

  if (scheduler.hasFailed) {
    errors.push(scheduler.failure);
  }

  recordProviderLoss();

  if (!schedulerStopped) {
    return errors;
  }

  try {
    await handle.release();

    // The provider may report ownership loss during release.
    recordProviderLoss();

    if (!handle.signal.aborted) {
      lifecycle.markReleased();
    }
  } catch (error) {
    errors.push(error);
    lifecycle.markLost(error);
    recordProviderLoss();
  }

  return errors;
}
