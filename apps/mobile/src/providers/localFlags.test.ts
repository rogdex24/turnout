import { memoryKv, PREF_KEYS } from "../api/prefs";
import { createLocalFlags } from "./localFlags";

describe("local flags", () => {
  test("start from what is stored", () => {
    const prefs = memoryKv();
    prefs.set(PREF_KEYS.welcomeSeen, "1");
    prefs.set(PREF_KEYS.acceptedNotice, "2026-10-26");
    prefs.set(PREF_KEYS.usageConsent, "0");
    prefs.set(PREF_KEYS.locationAnswer, "0");
    expect(createLocalFlags(prefs).getSnapshot()).toEqual({
      welcomeSeen: true,
      acceptedNotice: "2026-10-26",
      usageAnswer: false,
      locationAsked: true,
    });
    expect(createLocalFlags(memoryKv()).getSnapshot()).toEqual({
      welcomeSeen: false,
      acceptedNotice: null,
      usageAnswer: null,
      locationAsked: false,
    });
  });

  test("write through to the store and tell listeners with a new snapshot", () => {
    const prefs = memoryKv();
    const flags = createLocalFlags(prefs);
    const listener = jest.fn();
    flags.subscribe(listener);
    const before = flags.getSnapshot();

    flags.markWelcomeSeen();
    expect(prefs.getString(PREF_KEYS.welcomeSeen)).toBe("1");
    expect(flags.getSnapshot()).not.toBe(before);
    expect(flags.getSnapshot().welcomeSeen).toBe(true);

    flags.acceptNotice("2026-10-26");
    expect(flags.getSnapshot().acceptedNotice).toBe("2026-10-26");

    // A no is an answer too.
    flags.answerLocation(false);
    expect(prefs.getString(PREF_KEYS.locationAnswer)).toBe("0");
    expect(flags.getSnapshot().locationAsked).toBe(true);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  test("refresh reads a store that was changed from outside and tells listeners", () => {
    const prefs = memoryKv();
    const flags = createLocalFlags(prefs);
    flags.markWelcomeSeen();
    flags.acceptNotice("2026-10-26");
    const listener = jest.fn();
    flags.subscribe(listener);
    prefs.remove(PREF_KEYS.acceptedNotice);
    prefs.set(PREF_KEYS.usageConsent, "1");
    flags.refresh();
    expect(flags.getSnapshot()).toEqual({ welcomeSeen: true, acceptedNotice: null, usageAnswer: true, locationAsked: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test("an unsubscribed listener hears nothing", () => {
    const flags = createLocalFlags(memoryKv());
    const listener = jest.fn();
    flags.subscribe(listener)();
    flags.markWelcomeSeen();
    expect(listener).not.toHaveBeenCalled();
  });

  test("the snapshot is stable between changes", () => {
    const flags = createLocalFlags(memoryKv());
    expect(flags.getSnapshot()).toBe(flags.getSnapshot());
  });
});
