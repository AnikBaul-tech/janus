/**
 * Creates the signal exposed to an application callback.
 *
 * The resulting signal is aborted when:
 * - The provider reports lease ownership loss.
 * - The engine marks the lease as lost.
 * - The caller requests cancellation.
 *
 * The original abort reason is preserved.
 */
export function createLeaseExecutionSignal(
  providerSignal: AbortSignal,
  lifecycleSignal: AbortSignal,
  callerSignal?: AbortSignal,
): AbortSignal {
  const signals = [providerSignal, lifecycleSignal, callerSignal].filter(
    (signal): signal is AbortSignal => signal !== undefined,
  );

  return AbortSignal.any(signals);
}
