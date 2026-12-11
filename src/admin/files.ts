import path from "node:path";
import { diskStore, type ObjectStore, type S3Config, s3Store } from "../utils/objectStore.js";

/** The stored files the admin deletes when it erases or bans an account (the profile photo). */
export interface AdminFiles {
  store: ObjectStore;
}

const clean = (value: string | undefined): string | undefined => value?.trim() || undefined;

/**
 * The same files the app API writes, read with the same settings (OBJECT_STORE, FILES_DIR, S3_*). With the in-memory store (a test
 * or staging fake that another process cannot see) or incomplete S3 settings the admin has none, and the app's nightly sweep removes
 * the files an erased account left.
 */
export function adminFilesFromEnv(env: Record<string, string | undefined>): AdminFiles | null {
  const kind = clean(env.OBJECT_STORE) ?? "disk";
  if (kind === "disk") return { store: diskStore({ dir: path.resolve(clean(env.FILES_DIR) ?? "data/files"), link: (key) => key }) };
  if (kind === "s3") {
    const bucket = clean(env.S3_BUCKET);
    const accessKeyId = clean(env.S3_ACCESS_KEY_ID);
    const secretAccessKey = clean(env.S3_SECRET_ACCESS_KEY);
    if (bucket === undefined || accessKeyId === undefined || secretAccessKey === undefined) return null;
    const config: S3Config = { bucket, accessKeyId, secretAccessKey, endpoint: clean(env.S3_ENDPOINT), region: clean(env.S3_REGION) };
    // The admin makes no links, so the presign lifetime is never used.
    return { store: s3Store(config, { ttlSeconds: 300 }) };
  }
  return null;
}
