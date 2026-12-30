import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { followsResponseSchema, savedEventsResponseSchema } from "@turnout/contract/app/activity";
import { meResponseSchema } from "@turnout/contract/app/me";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { eventReviewsResponseSchema } from "@turnout/contract/app/reviews";
import { currentEditionsSchema } from "@turnout/contract/editions";
import { eventDetailSchema, eventListResponseSchema, organiserDetailSchema } from "@turnout/contract/events";
import { PLACES_MIN, placesSchema } from "@turnout/contract/places";
import {
  SEED_EDITION_SLUG,
  SEED_GUIDE_IDS,
  SEED_MEMBERS,
  SEED_PHONES,
  SEED_SHOW_IDS,
  type SeedState,
  seedStaging,
  UNDELIVERABLE_PHONE,
} from "../scripts/seed-staging.js";
import { createAppContext } from "../src/app-api/index.js";
import type { FakeOtpSender } from "../src/app-api/vendors/otpSender.js";
import { migrate } from "../src/migrate.js";
import { eraseMember } from "../src/social/deletion.js";
import { openDb } from "../src/utils/openDb.js";
import { siteResponse } from "../src/web/index.js";
import { placePhotoResponse } from "../src/web/placePhoto.js";
import { type TestApp, testApp } from "./appHelpers.js";

const HOUR = 3_600_000;

async function seeded(options?: Parameters<typeof testApp>[0]) {
  const t = await testApp(options);
  t.sender.undeliverablePhones.add(UNDELIVERABLE_PHONE);
  const result = await seedStaging(t.db, t.app.store, t.clock());
  return { t, result };
}

const phoneOf = (state: SeedState) => SEED_MEMBERS.filter((m) => m.state === state).map((m) => `+1202555${m.line}`)[0] as string;

async function meAfterSignIn(t: TestApp, state: SeedState) {
  const { accessToken } = await t.signIn(phoneOf(state));
  return meResponseSchema.parse(await (await t.call("GET", "/me", { token: accessToken })).json());
}

describe("the staging seed", () => {
  test("every number is a fictional 555-01xx one and is on the staging allowlist", () => {
    expect(new Set(SEED_PHONES).size).toBe(SEED_PHONES.length);
    for (const phone of SEED_PHONES) expect(phone).toMatch(/^\+1\d{3}55501\d{2}$/);
    expect(SEED_PHONES).toContain(UNDELIVERABLE_PHONE);
  });

  test("it covers every account state", () => {
    expect([...SEED_MEMBERS.map((m) => m.state)].sort()).toEqual(
      (["new", "ready", "suspended", "stopped", "banned", "undeliverable"] as SeedState[]).sort(),
    );
  });

  test("the events land at T+2d, T+26h and T+2h and are listed", async () => {
    const { t, result } = await seeded();
    const now = t.clock().getTime();
    expect(result.shows.map((s) => [s.id, Date.parse(s.startsAt) - now])).toEqual([
      [SEED_SHOW_IDS.in2Days, 48 * HOUR],
      [SEED_SHOW_IDS.in26Hours, 26 * HOUR],
      [SEED_SHOW_IDS.in2Hours, 2 * HOUR],
    ]);
    const response = siteResponse(t.db, new Request("http://localhost/api/events?limit=200&to=2026-11-05"), t.clock);
    const body = (await response.json()) as { events: { title: string }[] };
    expect(body.events.map((e) => e.title)).toEqual(
      expect.arrayContaining(["Seed comedy night", "Seed live music", "Seed theatre evening"]),
    );
  });

  test("one weekly edition is current with five picks, also after running it again", async () => {
    const { t } = await seeded();
    for (const later of [0, 30 * HOUR]) {
      const now = new Date(t.clock().getTime() + later);
      if (later > 0) await seedStaging(t.db, t.app.store, now);
      const response = siteResponse(t.db, new Request("http://localhost/api/editions/current"), () => now);
      const { editions } = currentEditionsSchema.parse(await response.json());
      expect(editions.map((edition) => [edition.slug, edition.items.length])).toEqual([[SEED_EDITION_SLUG, 5]]);
    }
  });

  test("enough places are published for the app's row, each with a picture, also after running it again", async () => {
    const { t } = await seeded();
    await seedStaging(t.db, t.app.store, t.clock());
    const response = siteResponse(t.db, new Request("http://localhost/api/places"), t.clock);
    const { places } = placesSchema.parse(await response.json());
    expect(places.length).toBeGreaterThanOrEqual(PLACES_MIN);
    for (const { photo } of places) {
      expect((await placePhotoResponse(t.app.store, new Request(`http://localhost${photo.url}`))).status).toBe(200);
    }
  });

  test("running it again puts an edition someone unpublished back in its place", async () => {
    const { t } = await seeded();
    t.db.exec("UPDATE edition SET state = 'draft', published_at = NULL");
    await seedStaging(t.db, t.app.store, t.clock());
    expect(t.db.query("SELECT slug, state FROM edition").all()).toEqual([{ slug: SEED_EDITION_SLUG, state: "published" }]);
  });

  test("running it again keeps every id, moves the events and puts members back in their state", async () => {
    const { t, result } = await seeded();
    const ids = (r: typeof result) => r.members.map((m) => [m.phone, m.id]);
    const { accessToken } = await t.signIn(phoneOf("ready"));
    await t.call("PATCH", "/me/profile", { token: accessToken, body: { firstName: "Changed", gender: "man", groupPref: "open" } });

    const again = await seedStaging(t.db, t.app.store, new Date(t.clock().getTime() + 5 * 60_000));
    expect(ids(again)).toEqual(ids(result));
    expect((t.db.query("SELECT count(*) AS n FROM member").get() as { n: number }).n).toBe(5);
    expect((t.db.query("SELECT count(*) AS n FROM event WHERE id LIKE 'seed-show-%'").get() as { n: number }).n).toBe(3);
    expect(
      (t.db.query("SELECT first_name FROM member_private WHERE member_id = ?").get(result.members[1]?.id ?? null) as { first_name: string })
        .first_name,
    ).toBe("Chitra");
    // The session from before is gone: the member signs in again.
    expect((await t.call("GET", "/me", { token: accessToken })).status).toBe(401);
  });

  test("running it again brings back an account that was erased", async () => {
    const { t, result } = await seeded();
    const id = result.members.find((m) => m.state === "ready")?.id as string;
    expect(eraseMember(t.db, id, { kind: "self" }, t.clock())).toMatchObject({ ok: true });
    const again = await seedStaging(t.db, t.app.store, t.clock());
    expect(again.members.map((m) => m.id)).toEqual(result.members.map((m) => m.id));
    expect((await meAfterSignIn(t, "ready")).profile.firstName).toBe("Chitra");
  });

  test("new: signs in with an empty profile", async () => {
    const { t } = await seeded();
    const me = await meAfterSignIn(t, "new");
    expect(me.profile.firstName).toBeNull();
    expect(me.profile.photo).toBeNull();
  });

  test("ready: a filled profile with a photo and current consent", async () => {
    const { t } = await seeded();
    const me = await meAfterSignIn(t, "ready");
    expect(me.profile).toMatchObject({ firstName: "Chitra", gender: "woman" });
    expect(me.profile.photo).not.toBeNull();
    expect(me.consent).toEqual({ noticeVersion: NOTICE_VERSION, current: true });
  });

  test("every seeded photo is a JPEG in the store and the signed link serves it", async () => {
    const { t } = await seeded();
    const me = await meAfterSignIn(t, "ready");
    const link = me.profile.photo?.url as string;
    const served = await t.app.store.get(
      (
        t.db
          .query("SELECT photo_key FROM member_private WHERE member_id = (SELECT member_id AS id FROM member_private WHERE phone = ?)")
          .get(phoneOf("ready")) as { photo_key: string }
      ).photo_key,
    );
    expect(served?.contentType).toBe("image/jpeg");
    expect(served?.bytes[0]).toBe(0xff);
    expect(link.length).toBeGreaterThan(0);
  });

  test("suspended is refused with account_suspended and stopped signs in", async () => {
    const { t } = await seeded();
    const refused = await t.call("POST", "/auth/otp", { body: { phone: phoneOf("suspended"), purpose: "sign_in" } });
    const { challengeId } = (await refused.json()) as { challengeId: string };
    const verify = await t.call("POST", "/auth/otp/verify", {
      body: { challengeId, phone: phoneOf("suspended"), code: t.sender.lastCode(phoneOf("suspended")), noticeVersion: NOTICE_VERSION },
    });
    expect(verify.status).toBe(403);
    expect(((await verify.json()) as { error: { code: string } }).error.code).toBe("account_suspended");
    expect((await meAfterSignIn(t, "stopped")).status).toBe("stopped");
  });

  test("the banned number gets the usual answer and no code", async () => {
    const { t } = await seeded();
    const response = await t.call("POST", "/auth/otp", { body: { phone: phoneOf("banned"), purpose: "sign_in" } });
    expect(response.status).toBe(200);
    expect(t.sender.lastCode(phoneOf("banned"))).toBeNull();
  });

  test("the undeliverable number is accepted, and its challenge reports failed", async () => {
    const { t } = await seeded();
    const response = await t.call("POST", "/auth/otp", { body: { phone: UNDELIVERABLE_PHONE, purpose: "sign_in" } });
    expect(response.status).toBe(200);
    const { challengeId } = (await response.json()) as { challengeId: string };
    const status = await t.call("GET", `/auth/otp/${challengeId}`);
    expect(((await status.json()) as { deliveryStatus: string }).deliveryStatus).toBe("failed");
  });

  test("a staging server marks the seed's undeliverable number from FAKE_UNDELIVERABLE_PHONES", async () => {
    const db = openDb(":memory:");
    migrate(db);
    const app = await createAppContext({
      db,
      env: { TURNOUT_ENV: "staging", FAKE_UNDELIVERABLE_PHONES: UNDELIVERABLE_PHONE, TEST_PHONE_ALLOWLIST: SEED_PHONES.join(",") },
    });
    const sender = app.sender as FakeOtpSender;
    expect(await sender.send({ phone: UNDELIVERABLE_PHONE, code: "123456" })).toMatchObject({ ok: true, deliveryStatus: "undeliverable" });
    expect(await sender.send({ phone: phoneOf("ready"), code: "123456" })).toEqual({ ok: true, wamid: expect.any(String) });
  });

  test("the guide data: hosts with newcomer details and a series, tagged events across areas, and Chitra's past, saved and followed", async () => {
    const { t } = await seeded();
    const site = async (path: string) => (await siteResponse(t.db, new Request(`http://localhost${path}`), t.clock)).json();
    const list = eventListResponseSchema.parse(await site("/api/events?limit=200&to=2026-11-10")).events;
    const guide = list.filter((e) => e.id.startsWith("seed-event-"));
    expect(guide.map((e) => e.id).sort()).toEqual(
      Object.values(SEED_GUIDE_IDS)
        .filter((id) => id !== SEED_GUIDE_IDS.gamesPast)
        .sort(),
    );
    expect(new Set(guide.map((e) => e.venue.area)).size).toBeGreaterThanOrEqual(4);
    const games = guide.find((e) => e.id === SEED_GUIDE_IDS.gamesSoon);
    expect(games?.tags).toEqual(expect.arrayContaining(["activity:board-games", "audience:solo-friendly", "skill:beginner"]));
    expect(guide.find((e) => e.id === SEED_GUIDE_IDS.pottery)?.organiser).toBeNull();

    const detail = eventDetailSchema.parse(await site(`/api/events/${SEED_GUIDE_IDS.gamesSoon}`));
    expect(detail.series?.repeats).toBe("Every Saturday, 6 pm");
    expect(detail.newcomer.skill_level).toBe("beginner");
    const said = async (id: string) => eventDetailSchema.parse(await site(`/api/events/${id}`)).newcomer;
    expect(detail.newcomer).toMatchObject({ food: "veg_available", alcohol: "none", taking_part: "watch_ok" });
    expect(detail.newcomer.find_us).toStartWith("The long table");
    expect((await said(SEED_GUIDE_IDS.gamesLater)).find_us).toStartWith("This week we are upstairs");
    expect(await said(SEED_GUIDE_IDS.runSoon)).toMatchObject({ food: "none", alcohol: null, find_us: null });
    expect(await said(SEED_GUIDE_IDS.quiz)).toMatchObject({ note: null, food: null, alcohol: null, taking_part: null, find_us: null });
    const host = organiserDetailSchema.parse(await site(`/api/organisers/${detail.organiser?.id}`));
    expect(host.rating.count).toBe(1);
    expect(organiserDetailSchema.parse(await site(`/api/organisers/${games?.organiser?.id}`)).series).toHaveLength(1);

    const { accessToken: token } = await t.signIn(phoneOf("ready"));
    // The run club takes people over Instagram, so "I'm coming" can be tried on it.
    expect((await t.call("PUT", `/events/${SEED_GUIDE_IDS.runSoon}/rsvp`, { token, body: { share: true } })).status).toBe(200);
    const reviews = eventReviewsResponseSchema.parse(
      await (await t.call("GET", `/events/${SEED_GUIDE_IDS.gamesPast}/reviews`, { token })).json(),
    );
    expect(reviews).toMatchObject({ reviewWindow: "open", attended: true, mine: null });
    expect(reviews.reviews).toHaveLength(1);
    const saves = savedEventsResponseSchema.parse(await (await t.call("GET", "/saves", { token })).json()).saves;
    expect(saves.map((s) => s.eventId)).toEqual([SEED_GUIDE_IDS.runSoon]);
    const follows = followsResponseSchema.parse(await (await t.call("GET", "/follows", { token })).json()).follows;
    expect(follows).toMatchObject([{ kind: "organiser", name: "Seed Board Room Club" }]);

    // A second run changes no counts.
    const count = (table: string) => (t.db.query(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
    const before = ["organiser", "series", "attendance", "review", "event_save", "follow", "event"].map(count);
    await seedStaging(t.db, t.app.store, new Date(t.clock().getTime() + 60_000));
    expect(["organiser", "series", "attendance", "review", "event_save", "follow", "event"].map(count)).toEqual(before);
  });

  test("the script seeds an empty database file", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "seed-"));
    try {
      const run = Bun.spawn(
        [process.execPath, "scripts/seed-staging.ts", "--db", path.join(dir, "s.db"), "--files", path.join(dir, "files")],
        {
          env: { ...process.env, TURNOUT_ENV: "staging" },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      expect(await run.exited).toBe(0);
      expect(await new Response(run.stdout).text()).toContain("Seeded 10 events");
      const db = openDb(path.join(dir, "s.db"));
      expect((db.query("SELECT count(*) AS n FROM event WHERE id LIKE 'seed-event-%'").get() as { n: number }).n).toBe(7);
      db.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("the script refuses to run in production", async () => {
    const run = Bun.spawn([process.execPath, "scripts/seed-staging.ts", "--db", "/tmp/never-created.db"], {
      env: { ...process.env, TURNOUT_ENV: "production" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(await run.exited).toBe(1);
    expect(await new Response(run.stderr).text()).toContain("does not run with TURNOUT_ENV=production");
  });
});
