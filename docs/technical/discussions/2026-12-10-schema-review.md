# 2026-12-10: schema review

Three independent reads of the schema, then one design. The result is [`../schema-target.md`](../schema-target.md).

## Who looked, and how

- **Claude:** read the dumped schema (36 tables, 2 views, 47 indexes) and counted query sites per table.
- **Codex (gpt-6.2-astra):** reviewed the schema against the code's queries and reproduced bugs with the repo fixtures.
- **Fable 5.2:** designed a schema from a written product spec without seeing ours, as a fresh perspective.

## What was wrong

1. **High:** `event` stored a source's listing but was used as the real occurrence. When a sync made another listing canonical:
   - The home feed dropped a date-only event with an operator start.
   - The "waiting" count read zero.
   - Delisting the old listing withdrew live plans.

   Fix: separate `event` and `listing`.
2. **Medium:** group membership had two authorities, `plan.group_id` and `group_member.plan_id`, kept in sync by hand. A plan could hold current rows in two groups.
3. **Medium:** "near me" filtered and sorted by the source's coordinates, not the venue's point.
4. **Low:** a group could stay `locked` forever if the ticker was down from before T-3h until after the feedback window.
5. **Low:** ticker passes loaded all live rows and filtered time in JavaScript (a full scan every 30 s at scale).
6. **Low:** leftovers from growing by `ALTER TABLE`. Triggers stood in for CHECKs, no table was `STRICT`, one table held a single column, and one column was never read.

## What we kept

- ULID keys and UTC ISO text times.
- CHECK on every enum.
- `notice` as an outbox with a dedupe key.
- Client idempotency keys.
- Snapshot columns on `plan`.
- One owner module per table.
- Singular table names (all 36 already were, and `group` is a reserved word).

## Ideas adopted from the fresh design

- Every column is a fact, a decision or an act. Hence the `src_` and `snap_` prefixes.
- Plan state follows the group (`in_group`), so the reveal updates one row.
- Presence and check-in are columns on the membership.
- Personal data in `member_private`, so erasure is a delete.
- Composite foreign keys that carry a rule (same event and kind).

## Ideas rejected

- **Integer keys plus public ids:** two ids per row, for bytes we don't miss.
- **Integer millisecond times:** 162 write sites for no measurable gain.
- **Lookup tables for category and area:** the vocabulary already lives in `@turnout/contract`.
- **A stored "listable" projection:** a copy that can go stale. Revisit if the listing page measures slow.

## On "as few tables as possible"

Table count is not the measure. One fact in one place is.

- One value per row is a column, and many is a table.
- A different thing with its own identity gets its own table, even when it looks like "more fields".

The target ends with about the same count as today, and with fewer ways to store something wrong.
