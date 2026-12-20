import { describe, expect, it } from "vitest";

import { resolveLeaseExecutionResult } from "../../src/core/engine/lease/lease-execution-errors.js";

describe("resolveLeaseExecutionResult", () => {
  it("returns the callback result when everything succeeds", () => {
    const result = resolveLeaseExecutionResult("success", false, undefined, []);

    expect(result).toBe("success");
  });

  it("throws the original callback error", () => {
    const callbackError = new Error("Callback failed");

    expect(() =>
      resolveLeaseExecutionResult(undefined, true, callbackError, []),
    ).toThrow(callbackError);
  });

  it("throws the release error when only cleanup fails", () => {
    const releaseError = new Error("Release failed");

    expect(() =>
      resolveLeaseExecutionResult("result", false, undefined, [releaseError]),
    ).toThrow(releaseError);
  });

  it("aggregates callback and cleanup errors", () => {
    const callbackError = new Error("Callback failed");
    const releaseError = new Error("Release failed");

    try {
      resolveLeaseExecutionResult(undefined, true, callbackError, [
        releaseError,
      ]);

      throw new Error("Expected an AggregateError");
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);

      const aggregate = error as AggregateError;

      expect(aggregate.errors).toEqual([callbackError, releaseError]);

      expect(aggregate.cause).toBe(callbackError);
    }
  });

  it("aggregates multiple cleanup errors", () => {
    const schedulerError = new Error("Scheduler failed");
    const releaseError = new Error("Release failed");

    try {
      resolveLeaseExecutionResult("result", false, undefined, [
        schedulerError,
        releaseError,
      ]);

      throw new Error("Expected an AggregateError");
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);

      const aggregate = error as AggregateError;

      expect(aggregate.errors).toEqual([schedulerError, releaseError]);
    }
  });

  it("preserves undefined as a callback error", () => {
    expect(() =>
      resolveLeaseExecutionResult(undefined, true, undefined, []),
    ).toThrow();
  });

  it("preserves undefined when it is the only cleanup error", () => {
    expect(() =>
      resolveLeaseExecutionResult("result", false, undefined, [undefined]),
    ).toThrow();
  });
});
