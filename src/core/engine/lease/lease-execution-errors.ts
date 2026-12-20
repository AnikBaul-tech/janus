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
  if (callbackFailed && cleanupErrors.length > 0) {
    throw new AggregateError(
      [callbackError, ...cleanupErrors],
      "Lease operation and cleanup both failed",
      { cause: callbackError },
    );
  }

  if (callbackFailed) {
    throw callbackError;
  }

  if (cleanupErrors.length === 1) {
    throw cleanupErrors[0];
  }

  if (cleanupErrors.length > 1) {
    throw new AggregateError([...cleanupErrors], "Lease cleanup failed", {
      cause: cleanupErrors[0],
    });
  }

  return result;
}
