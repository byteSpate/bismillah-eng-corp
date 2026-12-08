---
status: active
last_reviewed: 2026-12-08
---

# ADR-0001: Express 5 API and a Vite React SPA, hosted on cPanel shared hosting

Status: Accepted; partly superseded by [ADR-0006](0006-two-standalone-apps.md) (2026-12-08): no Turborepo monorepo, two standalone apps, hosting is the client's choice. Express 5 + Vite React SPA still stands.
Date: 2026-12-03 · Recorded from: [plan.md, 2026-12-03 (rev 2)](../plan.md)
Replaces: the NestJS API choice in plan.md, 2026-12-03 (first entry), decision 2

## Context

The client wants the app to run cheaply on one Bangladeshi cPanel shared-hosting account (Dhaka Web Host, 5 GB NVMe, BDIX) with no paid cloud services ([prd.md §2](../prd.md#2-core-objectives), objective 5). Shared hosting runs Node apps through the cPanel "Setup Node.js App" selector, may stop the process when idle, and allows no native add-ons.

It is an internal, logged-in tool for 10–40 users. There is no public page and no SEO need.

Most of the code will be written with AI agents, so the stack must make wrong structure easy to spot.

## Options

A. **NestJS API + Vite React SPA.** The first plan. Pros: modules, guards and pipes enforce structure. Cons: new to the team on this host; heavier boot and memory; class-validator would duplicate the zod schemas the web app needs.

B. **Express 5 API + Vite React SPA.** Pros: the team's proven stack, already running on this exact host for the inventory apps; small and fast to cold-start; Express 5 forwards async errors. Cons: no built-in structure, so we must enforce it ourselves.

C. **Next.js full stack.** Pros: one framework. Cons: an SSR Node process costs memory on shared hosting for no SEO benefit; server components add a client/server split we don't need.

## Decision

We choose **B: Express 5 + React 19 / Vite SPA in a Turborepo + pnpm monorepo**, because it has no deployment risk on the target host and the team can read every line.

We get the structure Nest would have given by fixing it in conventions and tests instead:
- every feature has the same five files and one direction, `routes → controller → service → model` ([trd.md §3](../trd.md#3-directory-layout));
- every route uses `authenticate → authorize → validate`, and a test fails any route without `authorize` ([trd.md §6.2](../trd.md#62-middleware-chain-express));
- zod schemas in `@bec/shared` are the single contract for API and web.

## Consequences

- The SPA is static files in `public_html`, served by LiteSpeed at no Node cost. Only the API is a Node app (at `/api`).
- Same origin for SPA and API: no CORS, and cookies are `SameSite=Strict`.
- Structure depends on discipline: the route-permission test, lint and code review must stay in CI from M0.
- NestJS, Next.js, SSR and server components are out. Changing that needs a new ADR.
- Related: [ADR-0005](0005-cpanel-runtime-limits.md) lists what the hosting forbids.
