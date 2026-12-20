/**
 * Combines callback and cleanup failures without losing
 * the original callback error.
 *
 * The callbackFailed flag is necessary because JavaScript
 * permits throwing undefined.
 */

export function resolveLeaseExecutionResult<T>(
  result: T,
  callbackFailed: boolean,
  callbackError: unknown,
  cleanupErrors: readonly unknown[],
): T {
  const remainingCleanupErrors = callbackFailed
    ? cleanupErrors.filter((error) => !Object.is(error, callbackError))
    : [...cleanupErrors];

  if (callbackFailed && remainingCleanupErrors.length > 0) {
    throw new AggregateError(
      [callbackError, ...remainingCleanupErrors],
      "Lease operation and cleanup both failed",
      { cause: callbackError },
    );
  }

  if (callbackFailed) {
    throw callbackError;
  }

  if (remainingCleanupErrors.length === 1) {
    throw remainingCleanupErrors[0];
  }

  if (remainingCleanupErrors.length > 1) {
    throw new AggregateError(remainingCleanupErrors, "Lease cleanup failed", {
      cause: remainingCleanupErrors[0],
    });
  }

  return result;
}
