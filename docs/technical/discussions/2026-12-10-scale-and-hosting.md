# 2026-12-10: scale and hosting

How far one VM with SQLite goes, whether Cloudflare can host Turnout, and when to move up.

## SQLite

- **Published numbers.** Bun with SQLite (WAL, `synchronous = NORMAL`, the settings we use) does about 52k point reads a second and about 20k inserts a second over HTTP on a laptop ([source](https://dulak.pages.dev/database/performance/)). On the same machine Postgres did about 30k point reads a second, without HTTP.
- **What decides a move.** How many machines must write (the writer topology), not traffic. SQLite has one writer at a time and one machine. Move when you need a second app server, failover in seconds rather than minutes, or many writers with long transactions.
- **Turnout's own estimate.** Even at 100k members and 20k going out on a busy night, the peak is about 600 requests and 250 writes a second, well within one box. Our only measurement so far is 60 requests a second on a laptop: p95 of 34.7 ms, no `SQLITE_BUSY`. The load test on the real VPS replaces these estimates.
- **What will hurt first.** Not SQLite. CPU on the single JavaScript thread (photo processing, now bounded), a missed index, or the one box going down on a Saturday night.

## Cloudflare

- **Workers cannot run Turnout as it is.** `bun:sqlite` is synchronous in 53 files and 412 call sites, and the grouping code needs `BEGIN IMMEDIATE`, which D1 does not support. Durable Objects fit the single-writer model, but moving there is a port of weeks.
- **Containers would run Bun unchanged,** but their disk is wiped on restart, so a SQLite file is unsafe there.
- **Worth doing now:** Cloudflare in front of the VM (DNS, TLS, DDoS protection, caching for the public site) and R2 for photos and Litestream backups. Both are S3-compatible and have no egress fee.

## The ladder

| Stage | Shape | Move up when |
|---|---|---|
| 1 | One VM in India: Bun and SQLite, Litestream to R2, Cloudflare in front | Now |
| 2 | A bigger VM; the public site in its own process | CPU above 70% at peak, or p95 above 150 ms |
| 3 | Managed Postgres with a standby, 2+ app containers, a load balancer | Failover in seconds is needed, `SQLITE_BUSY` errors at peak, or a second region |
| 4 | Read replicas, a cache, queues, per-city partitioning | Many cities, several teams |

The code is already shaped for stage 3: modules own their tables, the ticker takes a lease that works across processes, and the API keeps no state in the process. The cost of stage 3 is making the data layer async.

## What to measure

Requests and writes a second at peak, p50/p95/p99 per route, 5xx and 429 rates, event-loop lag (not measured yet), `SQLITE_BUSY` errors, DB and WAL size, ticker pass time, egress, OTP spend, and the restore time.
