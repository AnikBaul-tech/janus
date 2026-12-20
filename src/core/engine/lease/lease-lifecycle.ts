import type { LeaseState } from "./lease-state.js";

/**
 * Tracks the lifecycle of one acquired lease.
 *
 * This class does not communicate with the provider.
 * Backend operations are handled by LeaseProvider.
 */
export class LeaseLifecycle {
  private currentState: LeaseState = "active";

  private readonly ownershipController = new AbortController();

  private lossReason?: unknown;

  get state(): LeaseState {
    return this.currentState;
  }

  get signal(): AbortSignal {
    return this.ownershipController.signal;
  }

  get isActive(): boolean {
    return this.currentState === "active" || this.currentState === "renewing";
  }

  get reason(): unknown {
    return this.lossReason;
  }

  /**
   * Begins a renewal operation.
   *
   * Returns false if another renewal is already running
   * or the lease is no longer active.
   */
  beginRenewal(): boolean {
    if (this.currentState !== "active") {
      return false;
    }

    this.currentState = "renewing";

    return true;
  }

  /**
   * Marks the current renewal as successful.
   *
   * Returns false if the lease is no longer renewing.
   */
  completeRenewal(): boolean {
    if (this.currentState !== "renewing") {
      return false;
    }

    this.currentState = "active";

    return true;
  }

  /**
   * Marks the lease as lost after a renewal failure.
   */
  failRenewal(reason: unknown): boolean {
    if (this.currentState !== "renewing") {
      return false;
    }

    return this.markLost(reason);
  }

  /**
   * Marks ownership as lost.
   *
   * This is idempotent. The first loss reason is preserved.
   */
  markLost(reason: unknown): boolean {
    if (this.currentState !== "active" && this.currentState !== "renewing") {
      return false;
    }

    this.currentState = "lost";
    this.lossReason = reason;

    this.ownershipController.abort(reason);

    return true;
  }

  /**
   * Marks the lease as voluntarily released.
   *
   * Normal release does not abort the ownership signal.
   */
  markReleased(): boolean {
    if (this.currentState !== "active" && this.currentState !== "renewing") {
      return false;
    }

    this.currentState = "released";

    return true;
  }
}
