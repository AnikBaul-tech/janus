import { describe, expect, it } from "vitest";

import { LeaseLifecycle } from "../../src/core/engine/lease/lease-lifecycle.js";
import { createLeaseExecutionSignal } from "../../src/core/engine/lease/lease-execution-signal.js";

describe("createLeaseExecutionSignal", () => {
  it("creates a signal that is initially active", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
    );

    expect(signal.aborted).toBe(false);
  });

  it("propagates provider ownership loss", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
    );

    const reason = new Error("Provider reports lease loss");

    provider.abort(reason);

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);
  });

  it("propagates lifecycle ownership loss", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
    );

    const reason = new Error("Lease renewal failed");

    lifecycle.markLost(reason);

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);
  });

  it("propagates caller cancellation", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();
    const caller = new AbortController();

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
      caller.signal,
    );

    const reason = new Error("Application cancelled operation");

    caller.abort(reason);

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);
  });

  it("preserves the first abort reason", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();
    const caller = new AbortController();

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
      caller.signal,
    );

    const callerReason = new Error("Caller cancelled");
    const ownershipReason = new Error("Lease lost");

    caller.abort(callerReason);
    lifecycle.markLost(ownershipReason);

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(callerReason);
  });

  it("supports a caller signal that is already aborted", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();
    const caller = new AbortController();

    const reason = new Error("Already cancelled");

    caller.abort(reason);

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
      caller.signal,
    );

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);
  });

  it("works without a caller signal", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
    );

    provider.abort();

    expect(signal.aborted).toBe(true);
  });

  it("does not abort the source signals when the composed signal is aborted", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();
    const caller = new AbortController();

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
      caller.signal,
    );

    caller.abort();

    expect(signal.aborted).toBe(true);
    expect(provider.signal.aborted).toBe(false);
    expect(lifecycle.signal.aborted).toBe(false);
  });

  it("supports a provider signal that is already aborted", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();
    const reason = new Error("Provider ownership already lost");

    provider.abort(reason);

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
    );

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);
  });

  it("supports a lifecycle signal that is already aborted", () => {
    const provider = new AbortController();
    const lifecycle = new LeaseLifecycle();
    const reason = new Error("Lease already lost");

    lifecycle.markLost(reason);

    const signal = createLeaseExecutionSignal(
      provider.signal,
      lifecycle.signal,
    );

    expect(signal.aborted).toBe(true);
    expect(signal.reason).toBe(reason);
  });
});
