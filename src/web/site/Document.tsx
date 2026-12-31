import { HOST_POST_PATH } from "@turnout/contract/hostPost";
import { chromeCss } from "@web/ui/chrome";
import { RawBlock } from "@web/ui/rawBlock";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SITE_NAME, TAKEDOWN_EMAIL } from "../config.js";
import { INTER_URL } from "../fonts.js";
import { designTokensCss } from "../map/tokens.js";
import { THEME_BOOT_JS, THEME_CSS, THEME_TOGGLE_JS } from "../theme.js";
import { siteCss } from "./styles.js";

interface DocumentProps {
  title: string;
  jsonLd?: object;
  /** What a chat or a search shows for the address. */
  share?: { description: string; url: string; image: string | null };
  /** The page's one address, from the root of the site: the host in front of us decides the rest. */
  canonical?: string;
  /** Keeps the page out of search results. */
  noindex?: boolean;
  children: ReactNode;
}

/**
 * A server-rendered page: the shared tokens and Inter, the chrome and the page's own arrangement, the theme boot in the head
 * (so a stored choice never flashes) and the theme button's script at the end. No other script, no bundle. The inline blobs
 * are fixed strings from our own code (and the JSON-LD with its `<` escaped), so they go in as raw HTML.
 */
function Document({ title, jsonLd, share, canonical, noindex, children }: DocumentProps) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${title} · ${SITE_NAME}`}</title>
        {share ? (
          <>
            <meta name="description" content={share.description} />
            <meta property="og:type" content="website" />
            <meta property="og:site_name" content={SITE_NAME} />
            <meta property="og:title" content={title} />
            <meta property="og:description" content={share.description} />
            <meta property="og:url" content={share.url} />
            {share.image ? <meta property="og:image" content={share.image} /> : null}
            <meta name="twitter:card" content={share.image ? "summary_large_image" : "summary"} />
          </>
        ) : null}
        {noindex ? <meta name="robots" content="noindex" /> : null}
        {canonical ? <link rel="canonical" href={canonical} /> : null}
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <RawBlock as="script" html={THEME_BOOT_JS} />
        {jsonLd ? <RawBlock as="script" type="application/ld+json" html={JSON.stringify(jsonLd).replace(/</g, "\\u003c")} /> : null}
        <link rel="preload" href={INTER_URL} as="font" type="font/woff2" crossOrigin="" />
        <RawBlock as="style" html={`${designTokensCss()}\n${chromeCss()}\n${THEME_CSS}\n${siteCss()}`} />
      </head>
      <body className="site">
        <div className="page">{children}</div>
        <footer className="page foot">
          {/* siteResponse takes it out while there are too few places. */}
          <span id="places-link">
            <a href="/places">Places to go on your own</a> ·{" "}
          </span>
          <a href="/table">A game for your table</a> · <a href={HOST_POST_PATH}>List your event, free</a> · Takedown:{" "}
          <a href={`mailto:${TAKEDOWN_EMAIL}`}>{TAKEDOWN_EMAIL}</a>
        </footer>
        <RawBlock as="script" html={THEME_TOGGLE_JS} />
      </body>
    </html>
  );
}

/** The whole document as a string: `<!doctype html>` and the page. */
export function renderDocument(props: DocumentProps): string {
  return `<!doctype html>${renderToStaticMarkup(<Document {...props} />)}`;
}
