import type { LeaseHandle } from "../../contracts/lease-handle.js";
import type { LeaseLifecycle } from "./lease-lifecycle.js";

const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Automatically renews an acquired lease.
 *
 * The scheduler is provider-neutral. It only depends on the
 * LeaseHandle contract and the internal LeaseLifecycle.
 */
export class LeaseRenewalScheduler {
  private timer: ReturnType<typeof setTimeout> | undefined;

  private renewalInFlight: Promise<void> | undefined;

  private running = false;

  private stopped = false;

  private renewalFailure: unknown;

  private renewalFailed = false;

  constructor(
    private readonly handle: LeaseHandle,
    private readonly lifecycle: LeaseLifecycle,
    private readonly renewalIntervalMs: number,
    private readonly onFailure?: (reason: unknown) => void,
  ) {
    if (
      !Number.isSafeInteger(renewalIntervalMs) ||
      renewalIntervalMs < 1 ||
      renewalIntervalMs > MAX_TIMEOUT_MS
    ) {
      throw new RangeError(
        `Renewal interval must be an integer between 1 and ${MAX_TIMEOUT_MS} milliseconds`,
      );
    }
  }

  get isRunning(): boolean {
    return this.running && !this.stopped;
  }

  get failure(): unknown {
    return this.renewalFailure;
  }

  /**
   * Starts automatic renewal.
   *
   * Calling start more than once has no additional effect.
   */
  start(): void {
    if (this.running || this.stopped || !this.lifecycle.isActive) {
      return;
    }

    this.running = true;
    this.scheduleNextRenewal();
  }

  /**
   * Stops future renewals and waits for an ongoing renewal
   * to finish before the caller proceeds with lease release.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    this.clearTimer();

    if (this.renewalInFlight) {
      await this.renewalInFlight;
    }

    this.running = false;
  }

  private scheduleNextRenewal(): void {
    if (this.stopped || !this.lifecycle.isActive) {
      return;
    }

    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.renewalInFlight = this.performRenewal();
    }, this.renewalIntervalMs);
  }

  private async performRenewal(): Promise<void> {
    if (this.stopped || !this.lifecycle.beginRenewal()) {
      return;
    }

    try {
      await this.handle.renew();

      this.lifecycle.completeRenewal();
    } catch (error) {
      this.renewalFailure = error;
      this.lifecycle.failRenewal(error);

      this.stopped = true;
      this.clearTimer();

      try {
        this.onFailure?.(error);
      } catch {
        // Failure reporting must not create an unhandled rejection
        // or interfere with the lease-loss transition.
        this.renewalFailed = true;
      }
    } finally {
      this.renewalInFlight = undefined;

      if (!this.stopped && this.lifecycle.isActive) {
        this.scheduleNextRenewal();
      } else {
        this.running = false;
      }
    }
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  get hasFailed(): boolean {
    return this.renewalFailed;
  }
}
