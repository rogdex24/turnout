import { memorySecretStore, SECRET_KEYS } from "@/api/secureStorage";
import { SAMPLE_PHONE } from "./fixtures";
import type { Challenge } from "./SignInFlow";
import { forgetChallenge, loadChallenge, saveChallenge } from "./savedChallenge";

const NOW = Date.parse("2026-12-09T10:00:00.000Z");
const CHALLENGE: Challenge = {
  phone: SAMPLE_PHONE,
  challengeId: "c-1",
  sentAt: NOW,
  resendOpensAt: NOW + 30_000,
  expiresAt: NOW + 600_000,
};

describe("the saved sign-in challenge", () => {
  test("comes back until it expires, and holds no code", async () => {
    const secure = memorySecretStore();
    await saveChallenge(secure, CHALLENGE);
    expect(Object.keys(JSON.parse(secure.dump()[SECRET_KEYS.otpChallenge] ?? "{}")).sort()).toEqual([
      "challengeId",
      "expiresAt",
      "phone",
      "resendOpensAt",
      "sentAt",
    ]);
    expect(await loadChallenge(secure, NOW + 1_000)).toEqual(CHALLENGE);
  });

  test("is removed once expired", async () => {
    const secure = memorySecretStore();
    await saveChallenge(secure, CHALLENGE);
    expect(await loadChallenge(secure, CHALLENGE.expiresAt)).toBeNull();
    expect(secure.dump()[SECRET_KEYS.otpChallenge]).toBeUndefined();
  });

  test("an unreadable value is removed", async () => {
    const secure = memorySecretStore({ [SECRET_KEYS.otpChallenge]: '{"phone":"x"}' });
    expect(await loadChallenge(secure, NOW)).toBeNull();
    expect(secure.dump()[SECRET_KEYS.otpChallenge]).toBeUndefined();
  });

  test("forget removes it", async () => {
    const secure = memorySecretStore();
    await saveChallenge(secure, CHALLENGE);
    await forgetChallenge(secure);
    expect(await loadChallenge(secure, NOW)).toBeNull();
  });
});
