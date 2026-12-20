import { afterEach, describe, expect, it, vi } from "vitest";

import type { LeaseHandle } from "../../src/core/contracts/lease-handle.js";
import { LeaseLifecycle } from "../../src/core/engine/lease/lease-lifecycle.js";
import { LeaseRenewalScheduler } from "../../src/core/engine/lease/lease-renewal-scheduler.js";
import { releaseLeaseSafely } from "../../src/core/engine/lease/lease-cleanup.js";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function createHandle(overrides: Partial<LeaseHandle> = {}): LeaseHandle {
  return {
    ownerId: "owner-1",
    fencingToken: "1" as LeaseHandle["fencingToken"],
    signal: new AbortController().signal,
    renew: vi.fn(async () => {}),
    release: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("releaseLeaseSafely", () => {
  it("stops renewal and releases the lease", async () => {
    const handle = createHandle();
    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 1000);

    scheduler.start();

    const errors = await releaseLeaseSafely(handle, lifecycle, scheduler);

    expect(errors).toEqual([]);
    expect(handle.release).toHaveBeenCalledOnce();
    expect(lifecycle.state).toBe("released");
    expect(scheduler.isRunning).toBe(false);
  });

  it("does not release if scheduler shutdown fails", async () => {
    const stopError = new Error("Scheduler shutdown failed");

    const handle = createHandle();
    const lifecycle = new LeaseLifecycle();

    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 1000);

    vi.spyOn(scheduler, "stop").mockRejectedValue(stopError);

    const errors = await releaseLeaseSafely(handle, lifecycle, scheduler);

    expect(errors).toContain(stopError);
    expect(handle.release).not.toHaveBeenCalled();
    expect(lifecycle.state).toBe("lost");
  });

  it("reports provider release failure", async () => {
    const releaseError = new Error("Release failed");

    const handle = createHandle({
      release: vi.fn(async () => {
        throw releaseError;
      }),
    });

    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 1000);

    const errors = await releaseLeaseSafely(handle, lifecycle, scheduler);

    expect(errors).toContain(releaseError);
    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.reason).toBe(releaseError);
  });

  it("preserves an existing lost state after successful release", async () => {
    const handle = createHandle();
    const lifecycle = new LeaseLifecycle();

    const lossReason = new Error("Lease ownership lost");
    lifecycle.markLost(lossReason);

    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 1000);

    const errors = await releaseLeaseSafely(handle, lifecycle, scheduler);

    expect(errors).toEqual([]);
    expect(handle.release).toHaveBeenCalledOnce();
    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.reason).toBe(lossReason);
  });

  it("marks ownership lost when the provider signal is aborted", async () => {
    const providerController = new AbortController();
    const reason = new Error("Provider reports ownership loss");

    const handle = createHandle({
      signal: providerController.signal,
    });

    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 1000);

    providerController.abort(reason);

    await releaseLeaseSafely(handle, lifecycle, scheduler);

    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.reason).toBe(reason);
  });

  it("continues to attempt release after a renewal failure", async () => {
    vi.useFakeTimers();

    const renewalError = new Error("Renewal failed");

    const handle = createHandle({
      renew: vi.fn(async () => {
        throw renewalError;
      }),
    });

    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 1000);

    scheduler.start();

    await vi.advanceTimersByTimeAsync(1000);

    expect(scheduler.hasFailed).toBe(true);
    expect(scheduler.failure).toBe(renewalError);

    const errors = await releaseLeaseSafely(handle, lifecycle, scheduler);

    expect(handle.release).toHaveBeenCalledOnce();
    expect(errors).toContain(renewalError);
    expect(lifecycle.state).toBe("lost");
  });

  it("records provider ownership loss occurring during release", async () => {
    const providerController = new AbortController();
    const reason = new Error("Ownership lost during release");

    const handle = createHandle({
      signal: providerController.signal,
      release: vi.fn(async () => {
        providerController.abort(reason);
      }),
    });

    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 1000);

    const errors = await releaseLeaseSafely(handle, lifecycle, scheduler);

    expect(handle.release).toHaveBeenCalledOnce();

    // Ownership loss should be recorded exactly once.
    expect(errors).toEqual([reason]);

    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.reason).toBe(reason);
  });
  it("records provider ownership loss while waiting for an in-flight renewal", async () => {
    vi.useFakeTimers();
  
    const providerController = new AbortController();
    const reason = new Error("Ownership lost during renewal");
  
    let completeRenewal!: () => void;
  
    const renewalPromise = new Promise<void>((resolve) => {
      completeRenewal = resolve;
    });
  
    const handle = createHandle({
      signal: providerController.signal,
      renew: vi.fn(() => renewalPromise),
    });
  
    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 100);
  
    scheduler.start();
  
    await vi.advanceTimersByTimeAsync(100);
  
    expect(handle.renew).toHaveBeenCalledOnce();
  
    const cleanupPromise = releaseLeaseSafely(
      handle,
      lifecycle,
      scheduler,
    );
  
    // Ownership is lost while cleanup is waiting for renewal.
    providerController.abort(reason);
  
    completeRenewal();
  
    const errors = await cleanupPromise;
  
    expect(handle.release).toHaveBeenCalledOnce();
    expect(errors).toEqual([reason]);
  
    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.reason).toBe(reason);
  
    expect(scheduler.isRunning).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves both provider ownership loss and release failure", async () => {
    const providerController = new AbortController();
  
    const ownershipError = new Error("Provider ownership lost");
    const releaseError = new Error("Release failed");
  
    const handle = createHandle({
      signal: providerController.signal,
      release: vi.fn(async () => {
        providerController.abort(ownershipError);
        throw releaseError;
      }),
    });
  
    const lifecycle = new LeaseLifecycle();
    const scheduler = new LeaseRenewalScheduler(handle, lifecycle, 1000);
  
    const errors = await releaseLeaseSafely(
      handle,
      lifecycle,
      scheduler,
    );
  
    expect(handle.release).toHaveBeenCalledOnce();
  
    expect(errors).toEqual([releaseError, ownershipError]);
  
    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.reason).toBe(releaseError);
  });
});
