import type { FencingToken } from "../types/fencing-token.js";

/**
 * Information about the lease currently protecting an operation.
 */
export interface LeaseExecutionContext {
  /**
   * Unique identity of the current lease owner.
   */
  readonly ownerId: string;

  /**
   * Monotonically increasing fencing token.
   *
   * Pass this to downstream resources that validate fencing.
   */
  readonly fencingToken: FencingToken;

  /**
   * Aborted when:
   * - The lease is lost.
   * - Ownership cannot be safely confirmed.
   * - The caller cancels the operation.
   *
   * Application callbacks should observe this signal.
   */
  readonly signal: AbortSignal;
}
