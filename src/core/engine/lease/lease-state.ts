/**
 * Internal lifecycle states of an acquired lease.
 *
 * LOST and RELEASED are terminal states.
 */
export type LeaseState = "active" | "renewing" | "lost" | "released";

/**
 * States from which a lease can no longer be used.
 */
export type TerminalLeaseState = "lost" | "released";
