# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Nexona is an AI-powered résumé analysis SaaS: a Next.js web app (repo root) and
an Expo iOS app (`mobile/`, its own pnpm project and lockfile) sharing one
Supabase project. Six AI tools — Resume Analyzer, Resume Optimizer, ATS
Compatibility Check, Cover Letter Generator, Career Insights, Interview
Preparation — all shipped on both clients. Live at
`https://nexona-nine.vercel.app`.

## Where the detail lives

This file holds only what every session needs. Read the relevant doc before
working in its area — they record decisions that look like mistakes and are not:

- `docs/features.md` — what each feature does and why; Authentication Flow
  (routes, middleware rules, Google sign-in on web and iOS, OTP-vs-link emails)
- `docs/architecture.md` — Project Structure, every AI pipeline step by step,
  model fallback, client/server import boundary, mobile API surface, rate
  limiter, Database (every table and migration), Environment Variables and the
  Supabase redirect-allowlist contract
- `docs/verification.md` — what has and has not been verified per feature, and
  the verification routines for a new AI tool and for the auth layer
- `docs/known-limitations.md`

Keep this file and those docs accurate: if a change makes a statement false,
update it in the same pass.

## Stack

Next.js 15.5 App Router · React 19.1 · TypeScript strict (`@/*` → `src/*`) ·
Tailwind v4 · shadcn/ui on Radix (`radix-ui` barrel) · Supabase
(`@supabase/ssr`) · Google Gemini via `@google/genai` (`gemini-3.6-flash`,
fallback `gemini-3.5-flash-lite`) · `unpdf` + `mammoth` · react-hook-form +
Zod 4 · pnpm 11 · Node 22 · Vercel. Mobile: Expo SDK 57, expo-router, no Zod,
no ESLint.

## Commands

- Before declaring anything done: `pnpm format`, `pnpm lint`, `pnpm typecheck`,
  `pnpm test`, `pnpm build` — and fix what they surface.
- `pnpm test` = Node's built-in runner (`node --experimental-strip-types --test
"src/**/*.test.ts"`). No Vitest/Jest/Playwright; adding one is its own decision.
- Anything touching the AI layer: after building, `grep -rl "GoogleGenAI"
.next/static/` must return nothing.
- Mobile typecheck: `npx tsc --noEmit` in `mobile/`, after regenerating
  `.expo/types` when a route was added. `expo lint` does not work (no ESLint).
- Add shadcn components with `pnpm dlx shadcn@latest add <component>`. Always
  pnpm, never npm/yarn.
- Migrations are applied **manually** in the Supabase SQL Editor (as
  `postgres`); there is no Supabase CLI project. Every migration must be safe to
  re-run.

## Development Rules

**Workflow**

- Work sprint-by-sprint with a review gate. Implement only what the current task
  specifies, then stop and wait for review. Do not build ahead.
- Do not make architectural decisions unilaterally (new libraries, state
  management, data layer, folder restructuring) — explain the tradeoff and ask.
- Verify behavior, not just compilation. Four bugs here passed `typecheck` and
  `build` and failed only at runtime: a Radix client-boundary crash, `unpdf`
  rejecting a Node `Buffer` that satisfied its type, a `pdf-parse` worker that
  could not resolve, and a client component bundling `GoogleGenAI` through a
  shared schema import.
- When adding a library, read its installed `.d.ts` in `node_modules` rather
  than relying on recalled or documented API shapes — they have diverged here.

**Architecture**

- `src/app` holds routes only; shared UI lives in `src/components`.
- Never edit generated files in `src/components/ui/` or `src/hooks/use-mobile.ts`
  — extend or wrap. Note `ui/button.tsx` has no `"use client"` and crashes when
  rendered from a Server Component; consumers declare the boundary themselves.
- Reuse before adding: `AuthCard`, `ScoreRing`, `DecorativeBackdrop`, `cn`,
  `safeRedirectPath`, `validateResumeFile`, `ResumePicker`, `DashboardPanel` /
  `ListPanel`, `ui/accordion.tsx`.
- `lib/ai/gemini.ts` is the single entry point for AI generation — every module
  calls `requestStructuredJson`, never constructs its own client.
- **Client/server import boundary:** a schema a client component needs as a
  _value_ goes in its own `lib/ai/<tool>-schema.ts`, importing neither `./gemini`
  nor its sibling AI module. Otherwise the server-only Gemini client is bundled
  into the browser. Reference: `lib/ai/cover-letter-schema.ts`.
- A new AI tool copies the existing six: prompt + Zod schema in `lib/ai/`, a
  Server Action that re-runs `getUser()`, re-validates input, and calls
  `reserveAiUsage`/`resolveAiUsage`, a route that fetches eligibility
  server-side, a client phase-machine component, an entry in
  `dashboard-nav-items.ts`, and — if it ships on mobile — a mirroring
  `/api/mobile/*` route. Action and route duplicate the sequence, so a flow
  change must be made in both.
- **Withhold at the query, not just in the prompt.** If a tool must not see a
  stored field, leave it out of the `select`. Interview Prep's deliberately
  narrow select is the reference — do not "fix" it to match its siblings.
- **Derived tools explain the stored analysis, they never re-derive it.** No
  tool other than the Resume Analyzer may produce a score; two numbers for one
  résumé is the problem the design avoids. This is also why the Analyzer does
  not use the fallback model.

**Security**

- Use `getUser()`, never `getSession()`, for any auth decision.
- Re-validate every Server Action input server-side with the same Zod schema the
  client uses.
- Never give a server-only secret (`GEMINI_API_KEY`) a `NEXT_PUBLIC_` prefix.
- No UPDATE or DELETE RLS policy on any table — derived documents are separate
  insert-only tables for exactly this reason. Account deletion goes through the
  `SECURITY DEFINER` `delete_account()`; do not add parameters, DELETE policies,
  or a service-role key.
- The CSP's `script-src 'unsafe-inline'` is required (Next streams inline RSC
  scripts) — removing it breaks hydration everywhere. Its protection therefore
  depends on the repo staying free of `dangerouslySetInnerHTML`/`innerHTML`.
  `connect-src` is `'self'` only: the browser never calls Supabase or Gemini.
- Security headers live in `next.config.ts`, not the middleware, because the
  middleware matcher excludes `/`, `/terms`, `/privacy`.

**Middleware**

- It **must** stay at `src/middleware.ts` — a root `middleware.ts` is never
  registered in a `src/`-based project (it sat inert for several sprints).
- Its matcher is deliberately narrow (`/dashboard/:path*` and the four auth
  pages). Do not widen it to `/`. `/reset-password` is matched but deliberately
  not in `AUTH_ONLY_PATHS`.
- It does not reliably hot-reload — restart `next dev` after editing it.

**Design**

- The Design System PDF governs color, type, spacing, radius, and states.
- Every component must be responsive, accessible, and production-quality; honor
  `prefers-reduced-motion` with `motion-reduce:` on every transition.
- Do not invent copy, sections, or components not in the reference material.

## Local Development

- **Browse `http://localhost:3000`, never the LAN `Network:` URL.** Auth emails
  are built from the request `Origin`; a non-allowlisted origin makes Supabase
  silently fall back to the Site URL and `/auth/callback` is never reached.
- **Run exactly one `next dev`** (`pgrep -f "next dev"` first), and **never run
  `pnpm build` while `next dev` is running** — they share `.next`.
- `.next` is disposable: `rm -rf .next` is the reliable reset.
- The repo lives in a synced folder that leaves duplicates in `.next/` (files
  `* 2.js` and whole directories `cache 2`, `chunks 3`), causing `Duplicate
identifier` type errors. Clean with
  `find .next \( -name "* [0-9]" -o -name "* [0-9].*" \) -exec rm -rf {} +`.
- A form submit logged as `GET /route?field=…` instead of `POST` means hydration
  failed and the Server Action never ran — a build problem, not a feature bug.
- Supabase Auth email sending is rate limited. Get scriptable checks green first,
  then spend an email once.

## Environment

Copy `.env.example` to `.env.local`: `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `GEMINI_API_KEY` (server only). `src/lib/env.ts`
validates them so a missing one fails `next build`. Several required settings
live only in the Supabase dashboard (redirect allowlist, email templates' `eq
.RedirectTo` branch, Google provider) — see `docs/architecture.md` →
Environment Variables. The Gemini key is on the free tier (20 primary-model
requests/day for the whole project).
