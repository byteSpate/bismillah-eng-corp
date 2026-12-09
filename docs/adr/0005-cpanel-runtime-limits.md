---
status: active
last_reviewed: 2026-12-08
---

# ADR-0005: Design for shared hosting: cron + CLI jobs, pure-JS dependencies, nothing important in memory

Status: Accepted
> *Note 2026-12-09 (M0):* job logs go to the app's daily log file (`app-YYYY-MM-DD.log`), not a separate `jobs.log`; `logs:prune` keeps 14 days. See [architecture.md §6](../architecture.md#6-background-jobs).
Date: 2026-12-03 · Recorded from: [trd.md §2, §5.1](../trd.md#51-hosting-rules), [architecture.md §6](../architecture.md#6-background-jobs)

## Context

The API runs as a cPanel Node.js app on shared hosting ([ADR-0001](0001-express-and-vite-spa-on-cpanel.md)). On this kind of host:
- the Node process can be stopped when idle and restarted on the next request;
- native add-ons (`bcrypt`, `sharp`, `canvas`, `argon2`) often fail to build;
- there is no Redis, no queue service, no long-lived WebSocket support and no headless Chrome;
- cPanel offers cron.

The app still needs scheduled work (close the attendance day, roll leave over at year end, check stock integrity), PDFs, password hashing and notifications.

## Options

A. **In-process schedulers and queues** (`node-cron`, BullMQ, Agenda). They silently stop when the host stops the process, and BullMQ needs Redis.

B. **An external worker or cloud functions.** Works, but adds a paid service and a second place to deploy, against the "cheap to run" goal.

C. **cPanel cron calling a CLI entry point**, plus pure-JS libraries and polling.

## Decision

We choose **C**:
- Scheduled work is `cron → node dist/cli.js <job>`. Jobs are idempotent and log to `~/app-data/logs/jobs.log`.
- Only pure-JS dependencies: **bcryptjs** (not bcrypt), **pdfkit** (not Puppeteer), **exceljs**.
- No in-process cron, queues or WebSockets. The notification bell polls every 60 s.
- Nothing important lives in memory: login attempts, lockouts and idempotency keys are stored in MongoDB.
- Uploads go to local disk under `APP_DATA_DIR`, outside `public_html`.

## Consequences

- Before adding any dependency, check that it has no native build step. A dependency with `node-gyp` in its install is rejected.
- A `keep-warm` cron pings `/api/health` every 5 minutes during shop hours, so the first sale of the morning isn't a cold start (`NFR-6`).
- Jobs must be safe to run twice; tests cover that.
- If the client later moves to a VPS, this ADR can be superseded, but nothing here blocks that move.
