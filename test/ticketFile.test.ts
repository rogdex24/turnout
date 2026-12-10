import { describe, expect, test } from "bun:test";
import { checkPdf, sniffTicketFile } from "../src/app-api/ticketFile.js";
import { UPLOAD_CONCURRENCY, uploadSlots } from "../src/app-api/upload.js";
import {
  cleanPdf,
  cleanPdfWithStream,
  cleanPng,
  encryptedPdf,
  pdfWithDeflateBomb,
  pdfWithEscapedName,
  pdfWithIndirectFilter,
  pdfWithMarkerInStream,
  pdfWithOpaqueFilter,
  pdfWithOpenAction,
  truncatedPdf,
  zipRenamedPdf,
} from "./fixtures/tickets/index.js";

describe("sniffTicketFile", () => {
  test("names a file by its first bytes", () => {
    expect(sniffTicketFile(cleanPdf())).toBe("pdf");
    expect(sniffTicketFile(cleanPng())).toBe("png");
    expect(sniffTicketFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
  });

  test("a ZIP with a .pdf name, an empty file and plain text are nothing", () => {
    expect(sniffTicketFile(zipRenamedPdf())).toBeNull();
    expect(sniffTicketFile(new Uint8Array(0))).toBeNull();
    expect(sniffTicketFile(Buffer.from("hello"))).toBeNull();
  });
});

describe("checkPdf", () => {
  test("a plain PDF and one with a deflated content stream pass", async () => {
    expect(await checkPdf(cleanPdf())).toEqual({ ok: true });
    expect(await checkPdf(cleanPdfWithStream())).toEqual({ ok: true });
  });

  test("a PDF that runs something when it opens is refused", async () => {
    expect(await checkPdf(pdfWithOpenAction())).toEqual({ ok: false, reason: "active_content" });
  });

  test("a marker written with a hex escape in its name is still found", async () => {
    expect(await checkPdf(pdfWithEscapedName())).toEqual({ ok: false, reason: "active_content" });
  });

  test("every banned name is found inside a compressed stream", async () => {
    for (const marker of ["/JavaScript", "/JS", "/OpenAction", "/AA", "/Launch", "/EmbeddedFile", "/RichMedia"]) {
      expect(await checkPdf(pdfWithMarkerInStream(marker))).toEqual({ ok: false, reason: "active_content" });
    }
  });

  test("a longer name that only starts like a banned one is not a match", async () => {
    expect(await checkPdf(pdfWithMarkerInStream("/JSONData"))).toEqual({ ok: true });
    expect(await checkPdf(pdfWithMarkerInStream("/AAPL"))).toEqual({ ok: true });
  });

  test("a stream it cannot look inside, an indirect filter and an encrypted file are refused", async () => {
    expect(await checkPdf(pdfWithOpaqueFilter())).toEqual({ ok: false, reason: "unreadable_stream" });
    expect(await checkPdf(pdfWithIndirectFilter())).toEqual({ ok: false, reason: "unreadable_stream" });
    expect(await checkPdf(encryptedPdf())).toEqual({ ok: false, reason: "encrypted" });
  });

  test("a deflate bomb is refused without being unpacked in full", async () => {
    expect(await checkPdf(pdfWithDeflateBomb())).toEqual({ ok: false, reason: "unreadable_stream" });
  });

  test("a file with no header or no trailer is refused", async () => {
    expect(await checkPdf(truncatedPdf())).toEqual({ ok: false, reason: "no_trailer" });
    expect(await checkPdf(zipRenamedPdf())).toEqual({ ok: false, reason: "no_header" });
    expect(await checkPdf(new Uint8Array(0))).toEqual({ ok: false, reason: "no_header" });
  });
});

describe("upload processing", () => {
  test("at most two uploads are processed at once, the rest wait their turn and all finish, a failing one included", async () => {
    expect(UPLOAD_CONCURRENCY).toBe(2);
    let running = 0;
    let peak = 0;
    const started: number[] = [];
    const releases: (() => void)[] = [];
    const jobs = [0, 1, 2, 3, 4].map((index) =>
      uploadSlots(async () => {
        running += 1;
        peak = Math.max(peak, running);
        started.push(index);
        await new Promise<void>((resolve) => releases.push(resolve));
        running -= 1;
        if (index === 1) throw new Error("bad file");
        return index;
      }),
    );
    const settled = Promise.allSettled(jobs);
    await Bun.sleep(5);
    expect(started).toEqual([0, 1]);
    while (releases.length > 0) {
      releases.shift()?.();
      await Bun.sleep(1);
    }
    const results = await settled;
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled", "fulfilled", "fulfilled"]);
    expect(started).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(2);
  });
});
