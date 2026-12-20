import type { LeaseExecutionContext } from "./lease-execution-context.js";
import type { LeaseOptions } from "../types/lease-options.js";

export interface LeaseCoordinator {
  /**
   * Acquires a lease, executes the callback while managing
   * its lifecycle, and releases the lease afterward.
   *
   * The callback receives ownership information and a signal
   * that indicates cancellation or ownership loss.
   *
   * The callback must cooperate with cancellation. The engine
   * cannot forcibly stop arbitrary JavaScript execution.
   */
  withLease<T>(
    key: string,
    options: LeaseOptions,
    callback: (context: LeaseExecutionContext) => T | Promise<T>,
  ): Promise<T>;
}
