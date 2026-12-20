import type { LeaseProvider } from "../../contracts/lease-provider.js";
import type { LeaseOptions } from "../../types/lease-options.js";
import type { LeaseExecutionContext } from "../lease-execution-context.js";
import type { LeaseCoordinator } from "../lease-coordinator.js";

import { resolveLeaseOptions } from "../../types/lease-options.js";
import { LeaseLifecycle } from "./lease-lifecycle.js";
import { LeaseRenewalScheduler } from "./lease-renewal-scheduler.js";
import { resolveRenewalInterval } from "./lease-renewal-policy.js";
import { createLeaseExecutionSignal } from "./lease-execution-signal.js";
import { releaseLeaseSafely } from "./lease-cleanup.js";
import { resolveLeaseExecutionResult } from "./lease-execution-errors.js";

/**
 * Default implementation of the LeaseCoordinator contract.
 *
 * Coordinates acquisition, renewal, callback execution,
 * cancellation, and safe release.
 */
export class DefaultLeaseCoordinator implements LeaseCoordinator {
  constructor(private readonly provider: LeaseProvider) {}

  async withLease<T>(
    key: string,
    options: LeaseOptions,
    callback: (context: LeaseExecutionContext) => T | Promise<T>,
  ): Promise<T> {
    if (typeof key !== "string" || !key.trim()) {
      throw new TypeError("Lease key cannot be empty");
    }

    if (typeof callback !== "function") {
      throw new TypeError("Lease callback must be a function");
    }

    const resolvedOptions = resolveLeaseOptions(options);

    // Validate the renewal policy before acquiring a lease.
    // This prevents acquiring a lease that cannot be renewed.
    const renewalInterval = resolveRenewalInterval(
      resolvedOptions.leaseDurationMs,
    );

    const handle = await this.provider.acquireLease(key, resolvedOptions);

    const lifecycle = new LeaseLifecycle();

    const scheduler = new LeaseRenewalScheduler(
      handle,
      lifecycle,
      renewalInterval,
    );

    const executionSignal = createLeaseExecutionSignal(
      handle.signal,
      lifecycle.signal,
      resolvedOptions.signal,
    );

    const context: LeaseExecutionContext = {
      ownerId: handle.ownerId,
      fencingToken: handle.fencingToken,
      signal: executionSignal,
    };

    /**
     * Provider-reported ownership loss is different from
     * caller cancellation. It must update the lifecycle.
     */
    const handleProviderLoss = (): void => {
      lifecycle.markLost(handle.signal.reason);

      // Stop future renewal attempts immediately.
      // Cleanup will await this operation before release.
      void scheduler.stop();
    };

    handle.signal.addEventListener("abort", handleProviderLoss, { once: true });

    // Handle a provider signal that was already aborted
    // before the listener was registered.
    if (handle.signal.aborted) {
      handleProviderLoss();
    }

    scheduler.start();

    let result!: T;
    let callbackFailed = false;
    let callbackError: unknown;

    try {
      executionSignal.throwIfAborted();

      result = await callback(context);

      // Caller cancellation must still be honored if the callback
      // ignored its signal and returned successfully.
      resolvedOptions.signal?.throwIfAborted();
    } catch (error) {
      callbackFailed = true;
      callbackError = error;
    }

    let cleanupErrors: unknown[];

    try {
      cleanupErrors = await releaseLeaseSafely(handle, lifecycle, scheduler);
    } finally {
      handle.signal.removeEventListener("abort", handleProviderLoss);
    }

    return resolveLeaseExecutionResult(
      result,
      callbackFailed,
      callbackError,
      cleanupErrors,
    );
  }
}
