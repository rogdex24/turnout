import { isEmbedPage, mayLoadInEmbed, readEmbedMessage, reelEmbedUrl } from "./reelEmbed";

const code = "CODE1x";
const embed = reelEmbedUrl(code);

describe("mayLoadInEmbed", () => {
  test("loads the embed page and about:blank in the top frame", () => {
    expect(mayLoadInEmbed({ url: embed, isTopFrame: true }, code)).toBe(true);
    expect(mayLoadInEmbed({ url: `${embed}?cr=1`, isTopFrame: true }, code)).toBe(true);
    expect(mayLoadInEmbed({ url: "about:blank", isTopFrame: true }, code)).toBe(true);
  });

  test("stops a login redirect, another reel, another host and another scheme in the top frame", () => {
    for (const url of [
      "https://www.instagram.com/accounts/login/?next=/reel/CODE1x/embed/",
      reelEmbedUrl("OTHER"),
      "https://www.instagram.com.evil.example/reel/CODE1x/embed/",
      "https://evil.example/https://www.instagram.com/reel/CODE1x/embed/",
      "http://www.instagram.com/reel/CODE1x/embed/",
      "instagram://reel/CODE1x",
      "intent://reel#Intent;scheme=instagram;end",
      `${embed}../../accounts/login/`,
      `${embed}%2E%2E/%2e%2e/accounts/login/`,
    ]) {
      expect(mayLoadInEmbed({ url, isTopFrame: true }, code)).toBe(false);
    }
  });

  test("treats a request without isTopFrame (Android's direct path) as the top frame", () => {
    expect(mayLoadInEmbed({ url: "https://www.instagram.com/accounts/login/" }, code)).toBe(false);
    expect(mayLoadInEmbed({ url: embed }, code)).toBe(true);
  });

  test("lets a frame inside the page load https only", () => {
    expect(mayLoadInEmbed({ url: "https://www.instagram.com/static/frame.html", isTopFrame: false }, code)).toBe(true);
    expect(mayLoadInEmbed({ url: "http://example.com/", isTopFrame: false }, code)).toBe(false);
    expect(mayLoadInEmbed({ url: "instagram://reel/x", isTopFrame: false }, code)).toBe(false);
  });
});

describe("readEmbedMessage", () => {
  test("reads the three messages from the reel's own page", () => {
    expect(readEmbedMessage({ url: embed, data: "ready" }, code)).toBe("ready");
    expect(readEmbedMessage({ url: embed, data: "playing" }, code)).toBe("playing");
    expect(readEmbedMessage({ url: embed, data: "error" }, code)).toBe("error");
  });

  test("reads a message that Android labels with the page's origin only", () => {
    expect(readEmbedMessage({ url: "https://www.instagram.com", data: "ready" }, code)).toBe("ready");
    expect(readEmbedMessage({ url: "https://www.instagram.com/", data: "playing" }, code)).toBe("playing");
  });

  test("drops other words and other pages", () => {
    expect(readEmbedMessage({ url: embed, data: '{"t":"ready"}' }, code)).toBeNull();
    expect(readEmbedMessage({ url: embed, data: "open" }, code)).toBeNull();
    expect(readEmbedMessage({ url: "https://evil.example/", data: "ready" }, code)).toBeNull();
    expect(readEmbedMessage({ url: "https://www.instagram.com.evil.example", data: "ready" }, code)).toBeNull();
    expect(readEmbedMessage({ url: "https://static.cdninstagram.com", data: "ready" }, code)).toBeNull();
  });

  test("isEmbedPage escapes the shortcode", () => {
    expect(isEmbedPage("https://www.instagram.com/reel/a/b/embed/", "a/b")).toBe(false);
  });
});
