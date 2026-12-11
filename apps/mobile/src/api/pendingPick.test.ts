import { clearPickOrigin, notePickOrigin, pickOrigin, takePendingPick } from "./pendingPick";
import { memoryKv, PREF_KEYS } from "./prefs";

const asset = { uri: "file:///cache/picked.jpg", width: 800, height: 600, fileName: "picked.jpg", mimeType: "image/jpeg", fileSize: 1000 };
const picked = async () => ({ canceled: false as const, assets: [asset] });

describe("a picture picked while Android recreated the app", () => {
  test("reaches the screen that opened the picker, once", async () => {
    const prefs = memoryKv();
    notePickOrigin(prefs, { screen: "profile" });
    expect(pickOrigin(prefs)).toEqual({ screen: "profile" });
    expect(await takePendingPick(prefs, { screen: "profile" }, picked)).toEqual(asset);
    expect(await takePendingPick(prefs, { screen: "profile" }, picked)).toBeNull();
  });

  test("a note left by the parked ticket screen is read as none", () => {
    const prefs = memoryKv();
    prefs.set(PREF_KEYS.pickOrigin, JSON.stringify({ screen: "ticket", planId: "p-1" }));
    expect(pickOrigin(prefs)).toBeNull();
  });

  test("nothing comes back when the picker answered normally, was closed, or failed", async () => {
    const prefs = memoryKv();
    notePickOrigin(prefs, { screen: "profile" });
    clearPickOrigin(prefs);
    expect(await takePendingPick(prefs, { screen: "profile" }, picked)).toBeNull();
    notePickOrigin(prefs, { screen: "profile" });
    expect(await takePendingPick(prefs, { screen: "profile" }, async () => ({ canceled: true as const, assets: null }))).toBeNull();
    notePickOrigin(prefs, { screen: "profile" });
    expect(await takePendingPick(prefs, { screen: "profile" }, async () => ({ code: "ERR", message: "no" }))).toBeNull();
    notePickOrigin(prefs, { screen: "profile" });
    expect(await takePendingPick(prefs, { screen: "profile" }, async () => null)).toBeNull();
    expect(pickOrigin(prefs)).toBeNull();
  });
});
