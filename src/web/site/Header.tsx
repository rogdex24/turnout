import { Brand } from "@web/ui/components/brand";
import { ViewSwitch } from "@web/ui/components/view-switch";
import { ArrowLeft } from "lucide-react";
import { SITE_NAME } from "../config.js";
import { ThemeToggle } from "./ThemeToggle.js";

/**
 * The header of the listing and event pages: the brand, the List / Map switch when the page has a map counterpart (its hrefs
 * carry the shared filters), and the theme button. The same lockup, switch and button as the map's top row.
 */
export function Header({ view }: { view?: { current: "list" | "map"; list: string; map: string } }) {
  return (
    <header className="site-head">
      <a className="brand-link" href="/">
        <Brand name={SITE_NAME} />
      </a>
      {view ? <ViewSwitch {...view} /> : null}
      <span className="grow" />
      <ThemeToggle />
    </header>
  );
}

/** The way from one event or host to the rest. */
export const AllEvents = () => (
  <a className="link back" href="/">
    <ArrowLeft className="i" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />
    All events
  </a>
);
