import { describe, expect, it, vi } from "vitest";

import { LeaseLifecycle } from "../../src/core/engine/lease/lease-lifecycle.js";

describe("LeaseLifecycle", () => {
  it("starts in active state", () => {
    const lifecycle = new LeaseLifecycle();

    expect(lifecycle.state).toBe("active");
    expect(lifecycle.isActive).toBe(true);
    expect(lifecycle.signal.aborted).toBe(false);
  });

  it("transitions from active to renewing", () => {
    const lifecycle = new LeaseLifecycle();

    expect(lifecycle.beginRenewal()).toBe(true);
    expect(lifecycle.state).toBe("renewing");
    expect(lifecycle.isActive).toBe(true);
  });

  it("does not allow overlapping renewal attempts", () => {
    const lifecycle = new LeaseLifecycle();

    expect(lifecycle.beginRenewal()).toBe(true);
    expect(lifecycle.beginRenewal()).toBe(false);

    expect(lifecycle.state).toBe("renewing");
  });

  it("returns to active after successful renewal", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.beginRenewal();

    expect(lifecycle.completeRenewal()).toBe(true);
    expect(lifecycle.state).toBe("active");
  });

  it("allows another renewal after successful renewal", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.beginRenewal();
    lifecycle.completeRenewal();

    expect(lifecycle.beginRenewal()).toBe(true);
  });

  it("transitions to lost when renewal fails", () => {
    const lifecycle = new LeaseLifecycle();
    const reason = new Error("Renewal failed");

    lifecycle.beginRenewal();

    expect(lifecycle.failRenewal(reason)).toBe(true);
    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.isActive).toBe(false);
  });

  it("aborts the ownership signal when lease is lost", () => {
    const lifecycle = new LeaseLifecycle();
    const reason = new Error("Lease expired");

    lifecycle.markLost(reason);

    expect(lifecycle.signal.aborted).toBe(true);
    expect(lifecycle.signal.reason).toBe(reason);
  });

  it("preserves the first ownership-loss reason", () => {
    const lifecycle = new LeaseLifecycle();

    const firstReason = new Error("First failure");
    const secondReason = new Error("Second failure");

    expect(lifecycle.markLost(firstReason)).toBe(true);
    expect(lifecycle.markLost(secondReason)).toBe(false);

    expect(lifecycle.reason).toBe(firstReason);
    expect(lifecycle.signal.reason).toBe(firstReason);
  });

  it("does not allow renewal after ownership loss", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.markLost(new Error("Ownership lost"));

    expect(lifecycle.beginRenewal()).toBe(false);
    expect(lifecycle.completeRenewal()).toBe(false);
    expect(lifecycle.state).toBe("lost");
  });

  it("transitions from active to released", () => {
    const lifecycle = new LeaseLifecycle();

    expect(lifecycle.markReleased()).toBe(true);
    expect(lifecycle.state).toBe("released");
    expect(lifecycle.isActive).toBe(false);
  });

  it("does not abort the ownership signal on normal release", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.markReleased();

    expect(lifecycle.signal.aborted).toBe(false);
  });

  it("does not allow renewal after release", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.markReleased();

    expect(lifecycle.beginRenewal()).toBe(false);
    expect(lifecycle.completeRenewal()).toBe(false);
    expect(lifecycle.state).toBe("released");
  });

  it("allows release during renewal", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.beginRenewal();

    expect(lifecycle.markReleased()).toBe(true);
    expect(lifecycle.state).toBe("released");

    // A late renewal result must not reactivate the lease.
    expect(lifecycle.completeRenewal()).toBe(false);
    expect(lifecycle.state).toBe("released");
  });

  it("does not allow a lost lease to become released", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.markLost(new Error("Ownership lost"));

    expect(lifecycle.markReleased()).toBe(false);
    expect(lifecycle.state).toBe("lost");
  });

  it("makes repeated release calls safe", () => {
    const lifecycle = new LeaseLifecycle();

    expect(lifecycle.markReleased()).toBe(true);
    expect(lifecycle.markReleased()).toBe(false);
    expect(lifecycle.state).toBe("released");
  });

  it("does not overwrite an existing loss reason when renewal fails", () => {
    const lifecycle = new LeaseLifecycle();

    const firstReason = new Error("Provider ownership lost");
    const secondReason = new Error("Renewal failed");

    lifecycle.markLost(firstReason);

    expect(lifecycle.failRenewal(secondReason)).toBe(false);
    expect(lifecycle.state).toBe("lost");
    expect(lifecycle.reason).toBe(firstReason);
    expect(lifecycle.signal.reason).toBe(firstReason);
  });

  it("does not transition a released lease to lost after renewal failure", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.beginRenewal();
    lifecycle.markReleased();

    expect(lifecycle.failRenewal(new Error("Late renewal failure"))).toBe(
      false,
    );

    expect(lifecycle.state).toBe("released");
    expect(lifecycle.signal.aborted).toBe(false);
  });

  it("does not allow a late renewal failure to overwrite release", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.beginRenewal();

    // Simulate release completing before the renewal result is processed.
    lifecycle.markReleased();

    expect(lifecycle.markLost(new Error("Late ownership loss"))).toBe(false);
    expect(lifecycle.state).toBe("released");
  });

  it("does not change state when renewal completes after release", () => {
    const lifecycle = new LeaseLifecycle();

    lifecycle.beginRenewal();
    lifecycle.markReleased();

    expect(lifecycle.completeRenewal()).toBe(false);
    expect(lifecycle.state).toBe("released");
    expect(lifecycle.isActive).toBe(false);
  });

  it("emits only one abort event for repeated ownership-loss attempts", () => {
    const lifecycle = new LeaseLifecycle();

    const listener = vi.fn();
    lifecycle.signal.addEventListener("abort", listener);

    lifecycle.markLost(new Error("First failure"));
    lifecycle.markLost(new Error("Second failure"));

    expect(listener).toHaveBeenCalledOnce();
    expect(lifecycle.state).toBe("lost");
  });
});
