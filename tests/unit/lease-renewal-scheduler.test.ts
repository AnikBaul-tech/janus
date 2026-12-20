import { afterEach, describe, expect, it, vi } from "vitest";

import type { LeaseHandle } from "../../src/core/contracts/lease-handle.js";
import { LeaseLifecycle } from "../../src/core/engine/lease/lease-lifecycle.js";
import { LeaseRenewalScheduler } from "../../src/core/engine/lease/lease-renewal-scheduler.js";
import { resolveRenewalInterval } from "../../src/core/engine/lease/lease-renewal-policy.js";

function createHandle(
  renew: () => Promise<void> = async () => {},
): LeaseHandle {
  return {
    ownerId: "owner-1",
    fencingToken: "1" as LeaseHandle["fencingToken"],
    signal: new AbortController().signal,
    renew: vi.fn(renew),
    release: vi.fn(async () => {}),
  };
}

describe("LeaseRenewalScheduler", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("starts and schedules the first renewal", async () => {
    vi.useFakeTimers();

    const handle = createHandle();
    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 100);

    scheduler.start();

    expect(scheduler.isRunning).toBe(true);
    expect(handle.renew).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);

    expect(handle.renew).toHaveBeenCalledTimes(1);
    expect(lifecycle.state).toBe("active");

    await scheduler.stop();
  });

  it("does not start more than once", async () => {
    vi.useFakeTimers();

    const handle = createHandle();
    const scheduler = new LeaseRenewalScheduler(
      handle,
      new LeaseLifecycle(),
      100,
    );

    scheduler.start();
    scheduler.start();

    await vi.advanceTimersByTimeAsync(100);

    expect(handle.renew).toHaveBeenCalledTimes(1);

    await scheduler.stop();
  });

  it("schedules another renewal after a successful renewal", async () => {
    vi.useFakeTimers();

    const handle = createHandle();
    const scheduler = new LeaseRenewalScheduler(
      handle,
      new LeaseLifecycle(),
      100,
    );

    scheduler.start();

    await vi.advanceTimersByTimeAsync(200);

    expect(handle.renew).toHaveBeenCalledTimes(2);

    await scheduler.stop();
  });

  it("does not overlap renewal requests", async () => {
    vi.useFakeTimers();

    let completeRenewal!: () => void;

    const renewalPromise = new Promise<void>((resolve) => {
      completeRenewal = resolve;
    });

    const handle = createHandle(() => renewalPromise);
    const scheduler = new LeaseRenewalScheduler(
      handle,
      new LeaseLifecycle(),
      100,
    );

    scheduler.start();

    await vi.advanceTimersByTimeAsync(100);

    expect(handle.renew).toHaveBeenCalledTimes(1);

    // The next renewal must not start while the first is pending.
    await vi.advanceTimersByTimeAsync(500);

    expect(handle.renew).toHaveBeenCalledTimes(1);

    completeRenewal();

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(100);

    expect(handle.renew).toHaveBeenCalledTimes(2);

    await scheduler.stop();
  });

  it("marks the lease lost when renewal fails", async () => {
    vi.useFakeTimers();

    const error = new Error("Backend unavailable");
    const handle = createHandle(async () => {
      throw error;
    });

    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 100);

    scheduler.start();

    await vi.advanceTimersByTimeAsync(100);

    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.reason).toBe(error);
    expect(lifecycle.signal.aborted).toBe(true);
    expect(scheduler.failure).toBe(error);
    expect(scheduler.isRunning).toBe(false);
  });

  it("reports renewal failure through the callback", async () => {
    vi.useFakeTimers();

    const error = new Error("Renewal failed");
    const onFailure = vi.fn();

    const scheduler = new LeaseRenewalScheduler(
      createHandle(async () => {
        throw error;
      }),
      new LeaseLifecycle(),
      100,
      onFailure,
    );

    scheduler.start();

    await vi.advanceTimersByTimeAsync(100);

    expect(onFailure).toHaveBeenCalledOnce();
    expect(onFailure).toHaveBeenCalledWith(error);
  });

  it("stops future renewals", async () => {
    vi.useFakeTimers();

    const handle = createHandle();
    const scheduler = new LeaseRenewalScheduler(
      handle,
      new LeaseLifecycle(),
      100,
    );

    scheduler.start();
    await scheduler.stop();

    await vi.advanceTimersByTimeAsync(500);

    expect(handle.renew).not.toHaveBeenCalled();
    expect(scheduler.isRunning).toBe(false);
  });

  it("waits for an in-flight renewal before stopping", async () => {
    vi.useFakeTimers();

    let completeRenewal!: () => void;

    const renewalPromise = new Promise<void>((resolve) => {
      completeRenewal = resolve;
    });

    const handle = createHandle(() => renewalPromise);
    const scheduler = new LeaseRenewalScheduler(
      handle,
      new LeaseLifecycle(),
      100,
    );

    scheduler.start();

    await vi.advanceTimersByTimeAsync(100);

    let stopCompleted = false;

    const stopPromise = scheduler.stop().then(() => {
      stopCompleted = true;
    });

    await Promise.resolve();

    expect(stopCompleted).toBe(false);

    completeRenewal();
    await stopPromise;

    expect(stopCompleted).toBe(true);
  });

  it("does not renew a lease that is no longer active", async () => {
    vi.useFakeTimers();

    const handle = createHandle();
    const lifecycle = new LeaseLifecycle();

    lifecycle.markReleased();

    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 100);

    scheduler.start();

    await vi.advanceTimersByTimeAsync(500);

    expect(handle.renew).not.toHaveBeenCalled();
    expect(scheduler.isRunning).toBe(false);
  });

  it("rejects invalid renewal intervals", () => {
    const handle = createHandle();
    const lifecycle = new LeaseLifecycle();

    expect(() => new LeaseRenewalScheduler(handle, lifecycle, 0)).toThrow(
      RangeError,
    );

    expect(() => new LeaseRenewalScheduler(handle, lifecycle, -10)).toThrow(
      RangeError,
    );

    expect(() => new LeaseRenewalScheduler(handle, lifecycle, 1.5)).toThrow(
      RangeError,
    );
  });
});

describe("resolveRenewalInterval", () => {
  it("calculates one-third of the lease duration", () => {
    expect(resolveRenewalInterval(3000)).toBe(1000);
    expect(resolveRenewalInterval(9000)).toBe(3000);
  });

  it("rejects invalid lease durations", () => {
    expect(() => resolveRenewalInterval(0)).toThrow(RangeError);
    expect(() => resolveRenewalInterval(-100)).toThrow(RangeError);
    expect(() => resolveRenewalInterval(1.5)).toThrow(RangeError);
  });

  it("rejects durations too short for renewal", () => {
    expect(() => resolveRenewalInterval(2)).toThrow(RangeError);
  });
});
