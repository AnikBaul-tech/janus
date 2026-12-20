import type { LeaseHandle } from "../../contracts/lease-handle.js";
import type { LeaseLifecycle } from "./lease-lifecycle.js";
import type { LeaseRenewalScheduler } from "./lease-renewal-scheduler.js";

/**
 * Stops automatic renewal and safely releases a lease.
 *
 * Returns all errors encountered during cleanup.
 *
 * If stopping the scheduler fails, provider release is skipped
 * because an in-flight renewal may still be running.
 */
export async function releaseLeaseSafely(
  handle: LeaseHandle,
  lifecycle: LeaseLifecycle,
  scheduler: LeaseRenewalScheduler,
): Promise<unknown[]> {
  const errors: unknown[] = [];

  let schedulerStopped = false;

  try {
    await scheduler.stop();
    schedulerStopped = true;
  } catch (error) {
    errors.push(error);
    lifecycle.markLost(error);
  }

  // A renewal failure is captured by the scheduler and lifecycle.
  if (scheduler.failure !== undefined) {
    errors.push(scheduler.failure);
  }
  if (scheduler.hasFailed) {
    errors.push(scheduler.failure);
  }

  // A provider may independently report that ownership was lost.
  if (handle.signal.aborted) {
    lifecycle.markLost(handle.signal.reason);
  }

  if (!schedulerStopped) {
    return errors;
  }

  try {
    await handle.release();

    // This succeeds only if the lease has not already been lost.
    lifecycle.markReleased();
  } catch (error) {
    errors.push(error);
    lifecycle.markLost(error);
  }

  return errors;
}
