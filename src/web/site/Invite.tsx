import { Mark } from "@web/ui/components/brand";
import { RawBlock } from "@web/ui/rawBlock";
import type { ReactNode } from "react";
import { INVITE_JS, inviteCss } from "./inviteCard.js";

/** One side of the card. The table game has the same paper, with no stub (`Table.tsx`). */
export function Face({ back = false, body, stub }: { back?: boolean; body: ReactNode; stub?: ReactNode }) {
  return (
    <div className={`invite-face${back ? " invite-back" : ""}`} aria-hidden={back || undefined}>
      <div className="invite-paper">
        <div className="invite-foil">{back ? null : <span className="invite-light" />}</div>
        {back ? null : <span className="invite-light" />}
        <div className="invite-body">{body}</div>
        {stub ? <div className="invite-stub">{stub}</div> : null}
        {back ? null : <span className="invite-light invite-ink" />}
      </div>
    </div>
  );
}

/**
 * The invite on /i/<id>. The server writes "You" and "Somebody"; the names are only in the reader's browser (`INVITE_JS`), so nothing
 * here can print one, and the link of the button has none.
 */
export function Invite({ title, when, url }: { title: string; when: string; url: string }) {
  const reply = `Yes, I'm in for ${title}, ${when}.\n${url}`;
  return (
    <section className="invite" aria-label="Invite">
      <RawBlock as="style" html={inviteCss()} />
      <div className="invite-scene">
        <div className="invite-card">
          <Face
            body={
              <>
                <div className="invite-top">
                  <Mark className="invite-mark" />
                  <span>Invite</span>
                </div>
                <div>
                  <p>This one is for</p>
                  <p className="invite-name">
                    <bdi id="invite-to">You</bdi>
                  </p>
                  <p>
                    <bdi id="invite-from">Somebody</bdi> asked you along
                  </p>
                </div>
              </>
            }
            stub={
              <>
                <p className="invite-title">{title}</p>
                <p>{when}</p>
              </>
            }
          />
          <Face
            back
            body={<Mark className="invite-mark" />}
            stub={
              <>
                <span>Hyderabad</span>
                <span>Invite</span>
              </>
            }
          />
        </div>
      </div>
      <RawBlock as="script" html={INVITE_JS} />
      <a className="button primary" href={`https://wa.me/?text=${encodeURIComponent(reply)}`} rel="noopener noreferrer">
        Say yes on WhatsApp
      </a>
      <p className="meta">Opens WhatsApp with your reply written. Pick the chat this came from.</p>
      <p className="meta">This is an invite, not an entry ticket. The names were typed by whoever sent it. See below for how to get in.</p>
    </section>
  );
}
