import { beforeEach, describe, expect, it, vi } from "vitest";
import { getOpenRun, setOpenRun, subscribeOpenRun } from "../openRun";

describe("openRun store", () => {
  beforeEach(() => setOpenRun(null));

  it("is null at first", () => {
    expect(getOpenRun()).toBeNull();
  });
  it("set then get", () => {
    setOpenRun("a/b");
    expect(getOpenRun()).toBe("a/b");
  });
  it("calls a listener on change, not on the same value", () => {
    const fn = vi.fn();
    const off = subscribeOpenRun(fn);
    setOpenRun("a");
    expect(fn).toHaveBeenCalledTimes(1);
    setOpenRun("a");
    expect(fn).toHaveBeenCalledTimes(1);
    setOpenRun("b");
    expect(fn).toHaveBeenCalledTimes(2);
    off();
  });
  it("unsubscribe stops calls", () => {
    const fn = vi.fn();
    const off = subscribeOpenRun(fn);
    off();
    setOpenRun("a");
    expect(fn).not.toHaveBeenCalled();
  });
  it("set(null) clears", () => {
    setOpenRun("a");
    setOpenRun(null);
    expect(getOpenRun()).toBeNull();
  });
});
