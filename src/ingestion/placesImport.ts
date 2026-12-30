/** `places-import`: makes and updates drafts of places from a committed JSON file (content/places/README.md) and stores their photos. */
import type { Database } from "bun:sqlite";
import { PLACE_KINDS, PLACE_NAME_MAX, PLACE_POINT_SOURCES, PLACE_TEXT_MAX, placeAddressSchema } from "@turnout/contract/places";
import { z } from "zod";
import { AREAS } from "../catalog/area.js";
import {
  createPlace,
  importedPlace,
  PLACE_PHOTO_PREFIX,
  type PlaceFacts,
  type PlacePhotoRow,
  placeById,
  savePlace,
  setPlacePhoto,
} from "../catalog/cityPlace.js";
import { isUsablePoint } from "../catalog/venue.js";
import { type FetchLike, sleep, USER_AGENT } from "../utils/http.js";
import { reencodeJpeg } from "../utils/image.js";
import type { ObjectStore } from "../utils/objectStore.js";

const PHOTO_HOST = "https://upload.wikimedia.org";
/** One of the widths Wikimedia keeps ready. It turns the picture upright too, which an original may need. */
const PHOTO_WIDTH = 1280;
const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
const PHOTO_MAX_PIXELS = 40_000_000;
const PHOTO_TIMEOUT_MS = 30_000;
const PHOTO_EVERY_MS = 1000;
/** Wikimedia's robot policy: wait as long as a 429 says. A longer wait than this is for the next run. */
const PHOTO_MAX_WAIT_S = 60;

const text = z.string().trim().min(1).max(PLACE_TEXT_MAX);
const orNone = <T extends z.ZodType<string>>(schema: T) =>
  z.union([z.literal("").transform(() => null), schema as z.ZodType<string>]).pipe(z.string().nullable());

const itemSchema = z
  .strictObject({
    qid: orNone(z.string().regex(/^Q\d+$/)),
    name: z.string().trim().min(1).max(PLACE_NAME_MAX),
    kind: z.enum(PLACE_KINDS),
    line: text,
    /** Where the line's facts are from. Kept in the file, for whoever checks it. */
    line_sources: z.array(placeAddressSchema),
    alone: text,
    heads_up: orNone(text),
    official_url: orNone(placeAddressSchema),
    lat: z.number(),
    lng: z.number(),
    point_source: z.enum(PLACE_POINT_SOURCES),
    area: z.enum(AREAS),
    photo: z.strictObject({
      commons_file: z.string().trim().min(1).max(240),
      author: z.string().trim().min(1).max(200),
      licence: z.string().trim().min(1).max(100),
      licence_url: placeAddressSchema,
      file_page: placeAddressSchema,
    }),
  })
  .refine(({ lat, lng }) => isUsablePoint(lat, lng), { path: ["lat"], message: "the point is not a place in Hyderabad" });

type Item = z.infer<typeof itemSchema>;

export const placesFileSchema = z.array(itemSchema).superRefine((items, context) => {
  for (const key of ["qid", "name"] as const) {
    const seen = new Set<string>();
    for (const [index, item] of items.entries()) {
      const value = item[key]?.toLowerCase();
      if (value === undefined) continue;
      if (seen.has(value)) context.addIssue({ code: "custom", path: [index, key], message: "is in the file twice" });
      seen.add(value);
    }
  }
});

/** Where Wikimedia serves a file of this name: the two folders are the start of the name's MD5. The ready-made width first, then the original. */
export function commonsPhotoUrls(file: string): string[] {
  const plain = file.replace(/^File:/i, "").replaceAll(" ", "_");
  const name = plain.charAt(0).toUpperCase() + plain.slice(1);
  const hash = new Bun.CryptoHasher("md5").update(name).digest("hex");
  const at = `${hash[0]}/${hash.slice(0, 2)}/${encodeURIComponent(name)}`;
  const root = `${PHOTO_HOST}/wikipedia/commons`;
  return [`${root}/thumb/${at}/${PHOTO_WIDTH}px-${encodeURIComponent(name)}`, `${root}/${at}`];
}

/** The body, or an error once it passes the limit: a length the server names is not to be trusted. */
async function readLimited(response: Response): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body === null) throw new Error("Wikimedia sent nothing");
  const reader = response.body.getReader();
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.length;
    if (size > PHOTO_MAX_BYTES) {
      await reader.cancel();
      throw new Error("the photo is larger than 15 MB");
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}

export interface PlacesImportOptions {
  db: Database;
  store: ObjectStore;
  /** The parsed JSON of the file. */
  content: unknown;
  now: () => Date;
  log: (line: string) => void;
  fetchImpl?: FetchLike;
  waitMs?: number;
}

export interface PlacesImportResult {
  created: number;
  updated: number;
  /** Published or edited by the operator, so their words are left as they are. */
  skipped: number;
  /** Drafts whose photo could not be fetched. The next run tries again. */
  withoutPhoto: number;
}

function factsOf(item: Item): PlaceFacts {
  const { name, kind, area, lat, lng, line, alone } = item;
  return {
    name,
    kind,
    area,
    lat,
    lng,
    pointSource: item.point_source,
    line,
    alone,
    headsUp: item.heads_up,
    officialUrl: item.official_url,
  };
}

const creditOf = ({ photo }: Item) => ({
  author: photo.author,
  licence: photo.licence,
  licenceUrl: photo.licence_url,
  sourceUrl: photo.file_page,
});

/** Throws with every fault of the file when it does not hold to the shape, before anything is written. */
export async function importPlaces(options: PlacesImportOptions): Promise<PlacesImportResult> {
  const { db, store, now, log } = options;
  const parsed = placesFileSchema.safeParse(options.content);
  if (!parsed.success) throw new Error(`The file is not right:\n${z.prettifyError(parsed.error)}`);
  const fetchImpl: FetchLike = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const result: PlacesImportResult = { created: 0, updated: 0, skipped: 0, withoutPhoto: 0 };
  let asked = false;
  let refused = false;

  const download = async (file: string): Promise<Uint8Array> => {
    let status = 0;
    for (const url of commonsPhotoUrls(file)) {
      if (refused) throw new Error("Wikimedia asked us to slow down, run the import again later");
      if (asked) await sleep(options.waitMs ?? PHOTO_EVERY_MS);
      asked = true;
      // Its robot policy refuses a client that does not say who it is and how to reach them, as USER_AGENT does.
      const ask = () =>
        fetchImpl(url, {
          headers: { "user-agent": USER_AGENT, accept: "image/*" },
          // Never to another host.
          redirect: "error",
          signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
        });
      let response = await ask();
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after")) || 10;
        if (seconds <= PHOTO_MAX_WAIT_S) {
          await sleep(options.waitMs ?? seconds * 1000);
          response = await ask();
        }
        refused = response.status === 429;
      }
      if (response.ok) return readLimited(response);
      status = response.status;
      // Only a width that is not there sends us to the original. Told to slow down, a second request would be worse.
      if (status !== 400 && status !== 404) break;
    }
    throw new Error(`Wikimedia answered ${status}`);
  };

  const fetchPhoto = async (item: Item, slug: string): Promise<PlacePhotoRow> => {
    const { bytes, width, height } = await reencodeJpeg(await download(item.photo.commons_file), {
      maxPixels: PHOTO_MAX_PIXELS,
      maxSide: PHOTO_WIDTH,
    });
    // The name changes with the picture, so its address can be cached for good.
    const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 16);
    const key = `${PLACE_PHOTO_PREFIX}${slug}-${hash}.jpg`;
    await store.put(key, bytes, "image/jpeg");
    return { key, width, height, ...creditOf(item) };
  };

  for (const item of parsed.data) {
    const at = now().toISOString();
    // The files are in no backup, so a row can name one that went with a disk.
    const stored = importedPlace(db, item.name, item.qid)?.photo?.key;
    const lostKey = stored !== undefined && (await store.get(stored)) === null ? stored : null;
    // The admin is another process, so the row is read again in the transaction that writes it, with nothing awaited between.
    const { place, change } = db
      .transaction(() => {
        const known = importedPlace(db, item.name, item.qid);
        if (known?.editedAt) return { place: known, change: "skipped" as const };
        const id = known?.id ?? createPlace(db, factsOf(item), item.qid, at);
        if (id === null) throw new Error(`${item.name}: the name gives no address, use some Latin letters or digits`);
        if (known) savePlace(db, id, factsOf(item), at);
        // Invariant: this transaction has just written the row.
        return { place: placeById(db, id)!, change: known ? ("updated" as const) : ("created" as const) };
      })
      .immediate();
    result[change] += 1;
    if (change === "skipped") log(`${item.name}: skipped, the operator has ${place.state === "published" ? "published" : "edited"} it`);

    const old = place.photo;
    const lost = old !== null && old.key === lostKey;
    const sameCredit = old !== null && Object.entries(creditOf(item)).every(([key, value]) => old[key as keyof PlacePhotoRow] === value);
    if (sameCredit && !lost) continue;
    // The admin has no field for the photo or its credit, so on a draft they are always the file's. What is live changes by the operator alone.
    if (old && !lost && place.state === "published") {
      log(`${item.name}: the file has another photo or credit, unpublish it and import again to take it`);
      continue;
    }
    let photo: PlacePhotoRow;
    if (old && !lost && old.sourceUrl === item.photo.file_page) photo = { ...old, ...creditOf(item) };
    else {
      try {
        photo = await fetchPhoto(item, place.slug);
      } catch (error) {
        result.withoutPhoto += old ? 0 : 1;
        const why = error instanceof Error ? error.message : String(error);
        log(`${item.name}: ${old ? "kept its old photo" : "no photo"}, ${why}`);
        continue;
      }
    }
    // The download took a while, and the operator may have published or deleted the place meanwhile.
    const written = db
      .transaction(() => {
        const current = placeById(db, place.id);
        if (current === null || (current.state === "published" && !lost)) return false;
        setPlacePhoto(db, place.id, photo, at);
        return true;
      })
      .immediate();
    if (written && change === "skipped") log(`${item.name}: took the file's photo and credit`);
    const kept = written ? photo.key : old?.key;
    for (const key of new Set([old?.key, photo.key])) if (key !== undefined && key !== kept) await store.delete(key);
  }
  return result;
}
