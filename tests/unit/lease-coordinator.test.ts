import { afterEach, describe, expect, it, vi } from "vitest";

import type { LeaseHandle } from "../../src/core/contracts/lease-handle.js";
import type { LeaseProvider } from "../../src/core/contracts/lease-provider.js";
import type { FencingToken } from "../../src/core/types/fencing-token.js";

import { DefaultLeaseCoordinator } from "../../src/core/engine/lease/lease-coordinator-impl.js";

function createHandle(overrides: Partial<LeaseHandle> = {}): LeaseHandle {
  return {
    ownerId: "owner-1",
    fencingToken: "1" as FencingToken,
    signal: new AbortController().signal,
    renew: vi.fn(async () => {}),
    release: vi.fn(async () => {}),
    ...overrides,
  };
}

function createProvider(handle: LeaseHandle): LeaseProvider {
  return {
    capabilities: {
      scope: "distributed",
      mutex: false,
      semaphore: false,
      leases: true,
      leaseRenewal: true,
      fencingTokens: true,
      atomicOwnershipValidation: true,
    },
    acquireLease: vi.fn(async () => handle),
  };
}

const defaultOptions = {
  leaseDurationMs: 3000,
};

describe("DefaultLeaseCoordinator", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("acquires, executes, and releases a lease", async () => {
    const handle = createHandle();
    const provider = createProvider(handle);
    const coordinator = new DefaultLeaseCoordinator(provider);

    const callback = vi.fn(async () => "completed");

    const result = await coordinator.withLease(
      "report-generation",
      defaultOptions,
      callback,
    );

    expect(result).toBe("completed");
    expect(provider.acquireLease).toHaveBeenCalledOnce();
    expect(callback).toHaveBeenCalledOnce();
    expect(handle.release).toHaveBeenCalledOnce();
  });

  it("provides ownership information to the callback", async () => {
    const handle = createHandle();
    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    await coordinator.withLease(
      "report-generation",
      defaultOptions,
      async (context) => {
        expect(context.ownerId).toBe("owner-1");
        expect(context.fencingToken).toBe("1");
        expect(context.signal).toBeInstanceOf(AbortSignal);
        expect(context.signal.aborted).toBe(false);
      },
    );
  });

  it("does not acquire a lease for an invalid key", async () => {
    const handle = createHandle();
    const provider = createProvider(handle);
    const coordinator = new DefaultLeaseCoordinator(provider);

    await expect(
      coordinator.withLease("   ", defaultOptions, async () => {}),
    ).rejects.toThrow(TypeError);

    expect(provider.acquireLease).not.toHaveBeenCalled();
  });

  it("does not acquire a lease when the renewal interval is invalid", async () => {
    const handle = createHandle();
    const provider = createProvider(handle);
    const coordinator = new DefaultLeaseCoordinator(provider);

    await expect(
      coordinator.withLease(
        "short-lease",
        { leaseDurationMs: 2 },
        async () => {},
      ),
    ).rejects.toThrow(RangeError);

    expect(provider.acquireLease).not.toHaveBeenCalled();
  });

  it("does not execute the callback if caller cancellation already occurred", async () => {
    const caller = new AbortController();
    const reason = new Error("Cancelled before execution");

    caller.abort(reason);

    const handle = createHandle();
    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    const callback = vi.fn(async () => "completed");

    await expect(
      coordinator.withLease(
        "report-generation",
        {
          ...defaultOptions,
          signal: caller.signal,
        },
        callback,
      ),
    ).rejects.toBe(reason);

    expect(callback).not.toHaveBeenCalled();
    expect(handle.release).toHaveBeenCalledOnce();
  });

  it("propagates caller cancellation during callback execution", async () => {
    const caller = new AbortController();
    const reason = new Error("Operation cancelled");

    const handle = createHandle();
    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    let finishCallback!: () => void;

    const callbackPromise = new Promise<void>((resolve) => {
      finishCallback = resolve;
    });

    const operation = coordinator.withLease(
      "report-generation",
      {
        ...defaultOptions,
        signal: caller.signal,
      },
      async () => {
        await callbackPromise;
        return "completed";
      },
    );

    await Promise.resolve();

    caller.abort(reason);
    finishCallback();

    await expect(operation).rejects.toBe(reason);

    // Caller cancellation does not itself mark provider ownership lost.
    expect(handle.release).toHaveBeenCalledOnce();
  });

  it("propagates provider ownership loss", async () => {
    const providerController = new AbortController();
    const reason = new Error("Provider reports ownership loss");

    const handle = createHandle({
      signal: providerController.signal,
    });

    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    let finishCallback!: () => void;

    const callbackPromise = new Promise<void>((resolve) => {
      finishCallback = resolve;
    });

    const operation = coordinator.withLease(
      "report-generation",
      defaultOptions,
      async () => {
        await callbackPromise;
        return "completed";
      },
    );

    await Promise.resolve();

    providerController.abort(reason);
    finishCallback();

    await expect(operation).rejects.toBe(reason);

    expect(handle.release).toHaveBeenCalledOnce();
  });

  it("preserves callback failure when release succeeds", async () => {
    const callbackError = new Error("Callback failed");

    const handle = createHandle();
    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    await expect(
      coordinator.withLease("report-generation", defaultOptions, async () => {
        throw callbackError;
      }),
    ).rejects.toBe(callbackError);

    expect(handle.release).toHaveBeenCalledOnce();
  });

  it("preserves release failure when callback succeeds", async () => {
    const releaseError = new Error("Release failed");

    const handle = createHandle({
      release: vi.fn(async () => {
        throw releaseError;
      }),
    });

    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    await expect(
      coordinator.withLease(
        "report-generation",
        defaultOptions,
        async () => "completed",
      ),
    ).rejects.toBe(releaseError);
  });

  it("aggregates callback and release failures", async () => {
    const callbackError = new Error("Callback failed");
    const releaseError = new Error("Release failed");

    const handle = createHandle({
      release: vi.fn(async () => {
        throw releaseError;
      }),
    });

    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    try {
      await coordinator.withLease(
        "report-generation",
        defaultOptions,
        async () => {
          throw callbackError;
        },
      );

      throw new Error("Expected an AggregateError");
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);

      const aggregate = error as AggregateError;

      expect(aggregate.errors).toEqual([callbackError, releaseError]);

      expect(aggregate.cause).toBe(callbackError);
    }
  });

  it("does not release a lease if acquisition fails", async () => {
    const acquisitionError = new Error("Acquisition failed");

    const provider: LeaseProvider = {
      capabilities: {
        scope: "distributed",
        mutex: false,
        semaphore: false,
        leases: true,
        leaseRenewal: true,
        fencingTokens: true,
        atomicOwnershipValidation: true,
      },
      acquireLease: vi.fn(async () => {
        throw acquisitionError;
      }),
    };

    const coordinator = new DefaultLeaseCoordinator(provider);

    await expect(
      coordinator.withLease(
        "report-generation",
        defaultOptions,
        async () => {},
      ),
    ).rejects.toBe(acquisitionError);
  });

  it("renews the lease automatically while the callback is running", async () => {
    vi.useFakeTimers();

    const handle = createHandle();
    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    let finishCallback!: () => void;

    const callbackPromise = new Promise<void>((resolve) => {
      finishCallback = resolve;
    });

    const operation = coordinator.withLease(
      "report-generation",
      defaultOptions,
      async () => {
        await callbackPromise;
        return "completed";
      },
    );

    await vi.advanceTimersByTimeAsync(1000);

    expect(handle.renew).toHaveBeenCalledOnce();

    finishCallback();

    await expect(operation).resolves.toBe("completed");

    expect(handle.release).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops renewal and propagates renewal failure", async () => {
    vi.useFakeTimers();

    const renewalError = new Error("Renewal failed");

    const handle = createHandle({
      renew: vi.fn(async () => {
        throw renewalError;
      }),
    });

    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    let finishCallback!: () => void;

    const callbackPromise = new Promise<void>((resolve) => {
      finishCallback = resolve;
    });

    const operation = coordinator.withLease(
      "report-generation",
      defaultOptions,
      async ({ signal }) => {
        await callbackPromise;
        signal.throwIfAborted();
        return "completed";
      },
    );

    // The default lease duration is 3000 ms,
    // so the first renewal is scheduled after 1000 ms.
    await vi.advanceTimersByTimeAsync(1000);

    expect(handle.renew).toHaveBeenCalledOnce();

    finishCallback();

    await expect(operation).rejects.toBe(renewalError);

    expect(handle.release).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("notifies the running callback when caller cancellation occurs", async () => {
    const caller = new AbortController();
    const reason = new Error("Caller cancelled operation");

    const handle = createHandle();
    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    let callbackStarted!: () => void;

    const started = new Promise<void>((resolve) => {
      callbackStarted = resolve;
    });

    const operation = coordinator.withLease(
      "report-generation",
      {
        ...defaultOptions,
        signal: caller.signal,
      },
      async ({ signal }) => {
        callbackStarted();

        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => resolve(), {
            once: true,
          });
        });

        expect(signal.aborted).toBe(true);
        expect(signal.reason).toBe(reason);

        return "completed";
      },
    );

    await started;

    caller.abort(reason);

    await expect(operation).rejects.toBe(reason);

    expect(handle.release).toHaveBeenCalledOnce();
  });

  it("notifies the running callback when provider ownership is lost", async () => {
    const providerController = new AbortController();
    const reason = new Error("Provider ownership lost");

    const handle = createHandle({
      signal: providerController.signal,
    });

    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));

    let callbackStarted!: () => void;

    const started = new Promise<void>((resolve) => {
      callbackStarted = resolve;
    });

    const operation = coordinator.withLease(
      "report-generation",
      defaultOptions,
      async ({ signal }) => {
        callbackStarted();

        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => resolve(), {
            once: true,
          });
        });

        expect(signal.aborted).toBe(true);
        expect(signal.reason).toBe(reason);

        return "completed";
      },
    );

    await started;

    providerController.abort(reason);

    await expect(operation).rejects.toBe(reason);

    expect(handle.release).toHaveBeenCalledOnce();
  });

  it("does not execute the callback if provider ownership is already lost", async () => {
    const providerController = new AbortController();
    const reason = new Error("Ownership lost before execution");
  
    providerController.abort(reason);
  
    const handle = createHandle({
      signal: providerController.signal,
    });
  
    const coordinator = new DefaultLeaseCoordinator(createProvider(handle));
  
    const callback = vi.fn(async () => "completed");
  
    await expect(
      coordinator.withLease(
        "report-generation",
        defaultOptions,
        callback,
      ),
    ).rejects.toBe(reason);
  
    expect(callback).not.toHaveBeenCalled();
    expect(handle.release).toHaveBeenCalledOnce();
  });
});
