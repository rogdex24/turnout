import { PHONES, type TestApp } from "../appHelpers.js";
import { type SeedMember, seedMember } from "./socialFixture.js";

export interface Session {
  memberId: string;
  token: string;
  phone: string;
}

/** A member with a profile and a photo, signed in through the real sign-in route. */
export async function memberSession(t: TestApp, phoneIndex: number, options: SeedMember = {}): Promise<Session> {
  const memberId = seedMember(t.db, t.clock(), { ...options, phoneIndex });
  const phone = PHONES[phoneIndex] as string;
  const tokens = await t.signIn(phone);
  return { memberId, token: tokens.accessToken, phone };
}
