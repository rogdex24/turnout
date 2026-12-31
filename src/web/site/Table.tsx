import { RawBlock } from "@web/ui/rawBlock";
import type { CSSProperties, ReactNode } from "react";
import { toQR } from "toqr";
import { lineOf, type Puzzle, type Round, talkOf } from "../table/puzzle.js";
import { THEMES } from "../table/world.js";
import { Header } from "./Header.js";
import { Face } from "./Invite.js";
import { tableCss } from "./tableCss.js";

/** What one person can hold: a card, or two when fewer than four play. */
export const CARDS = new Map([
  ["1", [1]],
  ["2", [2]],
  ["3", [3]],
  ["4", [4]],
  ["1+2", [1, 2]],
  ["3+4", [3, 4]],
]);

interface HandProps {
  table: number;
  cards: number[];
  /** This hand's own address, with no round in it. */
  path: string;
}
interface RoundProps extends HandProps {
  round: Round;
  puzzle: Puzzle;
}

const Page = ({ children }: { children: ReactNode }) => (
  <>
    <Header />
    <RawBlock as="style" html={tableCss()} />
    <main className="game">{children}</main>
  </>
);

/** The paper of the invite with other words on it. With `lit` the light crosses it once. */
const Paper = ({ lit = false, children }: { lit?: boolean; children: ReactNode }) => (
  <div className={`hand${lit ? " word" : ""}`}>
    <div className="invite-card">
      <Face body={children} />
    </div>
  </div>
);

/** So the longest word still fits its line. */
const lettersOf = (...words: string[]) => ({ "--letters": Math.max(4, ...words.map((word) => word.length)) }) as CSSProperties;

/** `/table`. */
export function TableStart({ isWrong }: { isWrong: boolean }) {
  return (
    <Page>
      <h1 className="headline">A game for your table</h1>
      <p>
        Each phone shows two facts about four regulars at a cafe. Read them out to each other, and together you can work out who had what.
      </p>
      <p>Three or four people, one table, about 15 minutes. At the end, each phone has a question to talk about.</p>
      <p className="actions">
        <a className="button primary" href="/table/new">
          Start a table
        </a>
      </p>
      <form className="field" action="/table">
        <label htmlFor="number">Have a number? Type it</label>
        {isWrong ? (
          <p className="fault" id="number-error" role="alert">
            A table's number has four digits, from 1000 to 9999.
          </p>
        ) : null}
        <div className="typed">
          <input
            id="number"
            name="number"
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            pattern="[1-9][0-9]{3}"
            title="Four digits, from 1000 to 9999"
            required
            aria-invalid={isWrong || undefined}
            aria-describedby={isWrong ? "number-error" : undefined}
            // biome-ignore lint/a11y/noAutofocus: the page was drawn again because of this field, and there is no script to move the focus
            autoFocus={isWrong}
          />
          <button type="submit" className="button secondary">
            Go to the table
          </button>
        </div>
      </form>
      <h2 className="section-heading">If you host an evening</h2>
      <p>
        Give each table its own number, any from 1000 to 9999. Type it above and print the page that opens: one sheet with the number, the
        code to scan and how to play.
      </p>
    </Page>
  );
}

/** The code for an address, dark on white in both themes, because many cameras do not read a light one on dark. */
function QrCode({ text }: { text: string }) {
  const dots = toQR(text, 0); // 0 is error level M. One byte for each module, row by row
  const size = Math.sqrt(dots.length);
  const quiet = 4;
  let path = "";
  dots.forEach((dot, i) => {
    if (dot) path += `M${(i % size) + quiet} ${Math.floor(i / size) + quiet}h1v1h-1z`;
  });
  const side = size + quiet * 2;
  return (
    <svg className="qr" viewBox={`0 0 ${side} ${side}`} shapeRendering="crispEdges" role="img" aria-label="Code to scan for this table">
      <path d={`M0 0h${side}v${side}H0z`} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}

/** `/table/<number>`: what the first phone shows to the others, and the one sheet a host prints. */
export function TablePage({ table, address, host }: { table: number; address: string; host: string }) {
  return (
    <Page>
      <section className="sheet">
        <h1 className="number">
          <span>Table</span>
          {table}
        </h1>
        <QrCode text={address} />
        <p className="meta">
          Scan the code, or open {host}/table and type {table}.
        </p>
        <ol className="how">
          <li>Open this table on every phone and take one card each, 1 to 4. Three of you? One takes two.</li>
          <li>Read your two facts out. Together, the four cards answer one question.</li>
          <li>Three rounds give three words. Then each phone has a question to talk about.</li>
        </ol>
      </section>
      <section className="screen">
        <h2 className="section-heading">Take a card</h2>
        <p>Say your number out loud, so nobody takes the same.</p>
        <div className="takes">
          {[1, 2, 3, 4].map((card) => (
            <a key={card} href={`/table/${table}/${card}`} aria-label={`Card ${card}`}>
              {card}
            </a>
          ))}
        </div>
        <p>Only three of you? One takes 3 and 4. Only two? Then the other takes 1 and 2.</p>
        <p className="actions">
          <a className="button secondary" href={`/table/${table}/3+4`}>
            Take 3 and 4
          </a>
          <a className="button secondary" href={`/table/${table}/1+2`}>
            Take 1 and 2
          </a>
        </p>
      </section>
    </Page>
  );
}

const heldBy = (cards: number[]): string => (cards.length > 1 ? `Cards ${cards.join(" and ")}` : `Card ${cards[0]}`);

const Where = ({ table, round, cards }: { table: number; round: Round; cards: number[] }) => (
  <p className="meta">
    Round {round} of 3 · Table {table} · {heldBy(cards)}
  </p>
);

/** A round, before its answer. A wrong one shows the same page with one line on top, which takes the focus. */
export function TableCard({ table, cards, round, puzzle, isWrong }: RoundProps & { isWrong: boolean }) {
  const { theme, people, seats, things, question, hint } = puzzle;
  return (
    <Page>
      <h1>{theme.day}</h1>
      <Where table={table} round={round} cards={cards} />
      {isWrong ? (
        // biome-ignore lint/a11y/noAutofocus: the page was drawn again because of this, and there is no script to move the focus
        <p className="card summary" role="alert" tabIndex={-1} autoFocus>
          Not that one. Read the cards out again.
        </p>
      ) : null}
      <p>{theme.scene}</p>
      <dl>
        <dt>People</dt>
        <dd>{people.join(", ")}</dd>
        <dt>Seats</dt>
        <dd>{seats.join(", ")}</dd>
        <dt>{theme.list}</dt>
        <dd>{things.join(", ")}</dd>
      </dl>
      <Paper>
        <h2 className="label">{cards.length > 1 ? "Your four facts" : "Your two facts"}</h2>
        <ul>
          {cards
            .flatMap((card) => puzzle.cards[card - 1] ?? [])
            .map((fact) => (
              <li key={fact}>
                <p>{fact}</p>
              </li>
            ))}
        </ul>
      </Paper>
      <p className="meta">Read them out. Don't hand over your phone. "Or" means one of the two, not both.</p>
      <h2 className="section-heading" id="question">
        {question}
      </h2>
      <form className="answers" aria-labelledby="question">
        <input type="hidden" name="round" value={round} />
        {things.map((thing, i) => (
          <button key={thing} type="submit" name="answer" value={i + 1} className="button secondary">
            {thing[0]!.toUpperCase() + thing.slice(1)}
          </button>
        ))}
      </form>
      <details>
        <summary className="link">Stuck?</summary>
        <p>{hint}</p>
      </details>
    </Page>
  );
}

/** The right answer: the word of the round, read as the light crosses it. */
export function TableWord({ table, cards, path, round, puzzle }: RoundProps) {
  const next = THEMES.at(round); // none after the last round
  return (
    <Page>
      <h1>{puzzle.theme.day}, solved</h1>
      <Where table={table} round={round} cards={cards} />
      <Paper lit>
        <p>{["Your first word", "Your second word", "Your last word"][round - 1]}</p>
        <p className="invite-name" style={lettersOf(puzzle.word)}>
          {puzzle.word}
        </p>
      </Paper>
      <p>Everyone taps the same answer on their own phone, then go on together.</p>
      <p className="actions">
        <a className="button primary" href={`${path}?round=${next ? round + 1 : "end"}`}>
          {next ? `Next: ${next.day}` : "Next: the three words"}
        </a>
      </p>
    </Page>
  );
}

/** After the last round: the line, and one question for this phone. */
export function TableEnd({ table, cards, origin }: HandProps & { origin: string }) {
  const line = lineOf(table);
  const message = `Let's play this at our table. Three or four of us, one phone each, about 15 minutes.\n${origin}/table`;
  return (
    <Page>
      <p className="meta">
        Table {table} · {heldBy(cards)}
      </p>
      <h1 className="line" style={lettersOf(...line)}>
        {line.map((word) => (
          <span key={word}>{word} </span>
        ))}
      </h1>
      <p>Each of you has a different question. Take turns. Pass if you like.</p>
      <Paper>
        <h2 className="label">{cards.length > 1 ? "Your questions" : "Your question"}</h2>
        <ul>
          {cards.map((card) => (
            <li key={card}>
              <p>{talkOf(table, card)}</p>
            </li>
          ))}
        </ul>
      </Paper>
      <h2 className="section-heading">Bring one more person next time</h2>
      <p className="actions">
        <a className="button primary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} rel="noopener noreferrer">
          Send the game on WhatsApp
        </a>
      </p>
      <p>To play again, one of you starts a new table and the others scan it.</p>
      <p className="actions">
        <a className="button secondary" href="/table/new">
          Play again
        </a>
      </p>
      <a className="link" href="/this-weekend">
        What's on this weekend
      </a>
    </Page>
  );
}

/** A number or a card there is none of. */
export const NoTable = () => (
  <Page>
    <h1 className="headline">There is no such table</h1>
    <p>A table's number has four digits, and its cards are 1 to 4.</p>
    <p className="actions">
      <a className="button secondary" href="/table">
        Go to the game
      </a>
    </p>
  </Page>
);
