import { expect, test } from "bun:test";
import { decodeEntities } from "../src/utils/entities.js";

test("a name reads as people write it", () => {
  expect(decodeEntities("Spaces &amp; Events")).toBe("Spaces & Events");
  expect(decodeEntities("Women&#39;s run, it&#x2019;s on&nbsp;Sunday")).toBe("Women's run, it\u2019s on Sunday");
  expect(decodeEntities("&#128512; Rock&#160;&AMP; Roll")).toBe("\u{1f600} Rock & Roll");
});

test("one pass only, and what is not a reference stays", () => {
  expect(decodeEntities("&amp;lt;b&amp;gt;")).toBe("&lt;b&gt;");
  expect(decodeEntities("R&B; Q&A, &unknown; &#0; &#xD800; &#1114112;")).toBe("R&B; Q&A, &unknown; &#0; &#xD800; &#1114112;");
});
