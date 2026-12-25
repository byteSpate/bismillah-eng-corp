---
status: active
last_reviewed: 2026-12-25
---

# ADR-0008: Vercel hosts the trial

Status: Accepted, for the trial only
Date: 2026-12-25

## Context

The client has no hosting yet, and the trial shouldn't wait for it. The owner asked for both apps on Vercel for now. Vercel runs a function per request: it has no lasting disk, no cron command and no long-running server, all of which [ADR-0005](0005-cpanel-runtime-limits.md) counts on.

## Options

A. **Wait for the client's host.** Nothing to build, but no trial.

B. **Vercel for the pages, another host for the servers.** The servers run unchanged, but there is a second account, and the login cookies need both on one address.

C. **Both on Vercel, with a second entry point.** Pages and API stay on one address. Files, logs and timed jobs each need another way.

## Decision

We choose **C**, beside the normal release and not in place of it:

- `server/src/serverless.ts` is the entry for such a host. It reuses the app, and keeps one database connection for each running copy.
- `FILE_STORE=database` keeps uploads in the collection `file_contents`; the default stays the disk. `LOG_TO=stdout` sends the log to the host.
- Vercel's timer calls `/api/jobs/<job>` with a secret (`CRON_SECRET`). Only the jobs in `server/src/jobs/timed.ts` can be started this way.
- Each app is its own Vercel project with its own secrets and its own database, as [ADR-0007](0007-fully-separate-apps-own-stock.md) requires.
- `tools/vercel.mjs` packs the same release that goes to the client's host.

## Consequences

- **Sample data only.** There is no backup job on Vercel, and the database accepts connections from any address, since Vercel has no fixed one.
- Vercel refuses requests over 4.5 MB, so larger uploads fail there although the app allows 10 MB.
- On the free plan a job runs at some moment within its hour. The attendance day is therefore closed just after midnight instead of at 23:55.
- Before real use, read Vercel's terms for the free plan, or move to the client's host. The trial's data is not carried over.
