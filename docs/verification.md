# Nexona — Verification

> Split out of `CLAUDE.md` to keep the always-loaded file small. Sibling docs:
> `docs/features.md` (Current Features, Authentication Flow),
> `docs/architecture.md` (Project Structure, AI Architecture, Database,
> Environment Variables), `docs/verification.md` (Feature Status, verification
> routines), `docs/known-limitations.md`. Keep these accurate in the same pass as
> any change that makes a statement here false.

## Feature Status

**Shipped** — Landing page, public legal pages, Authentication, Dashboard
shell, Resume Analyzer, Resume Optimizer, ATS Compatibility Check, Cover Letter
Generator, Career Insights, Interview Preparation, Account Settings (including
Delete Account on both clients). See Current Features for what each does and AI
Architecture for how the six AI-backed tools are built.

**All six tools have now shipped on mobile**: Resume Analyzer, ATS
Compatibility Check, Resume Optimizer, Cover Letter Generator, Career Insights,
and Interview Preparation. The app is at parity with the web dashboard's
toolkit.

**Account Settings has shipped on mobile too**, so the app now matches the web's
account surface as well as its toolkit. It is a root-level route inside the
existing `Stack.Protected` rather than a third tab — see Current Features for
the navigation reasoning, the OTP-vs-link password divergence, and why deletion
lives in `lib/account.ts`.

**The mobile app's navigation is a two-tab bar — Home and Tools — with the
tools behind a stack**, not a tab per tool. `app/(tabs)/tools/_layout.tsx` is a
`Stack` nested _inside_ the Tools tab: the tab bar stays visible over a pushed
tool, `Stack.Protected` in `app/_layout.tsx` keeps guarding the whole `(tabs)`
group exactly as before, and every tool gets a native header, back button, and
the iOS swipe-back gesture. Re-tapping Tools pops to the hub, which is
`NativeTabs`' `disablePopToTop` default rather than app code.

`components/ui/tool-list.tsx` is the single source of truth for that hub. It is
a discriminated union on `status`, the same shape as the web's
`dashboard-nav-items.ts` and for the same reason: a `comingSoon` entry carries
**no `href` and no `screen` field at all**, so a not-yet-built tool cannot be
navigated to or registered — a dead route is a compile error, not a runtime
one. **No `comingSoon` entry is left** — shipping Interview Prep emptied that
group, the mobile mirror of what shipping Career Insights did to the web
sidebar. Adding a seventh tool means one entry here plus one screen file under
`tools/`; neither `_layout.tsx` (which builds its `Stack.Screen` list from
`AVAILABLE_TOOLS`) nor either `app-tabs` file needs an edit. Note `ToolRow`
renders its "Soon" `Badge` per row rather than from a group, so an empty
`comingSoon` set needs no special case.

One consequence worth knowing before editing a tool screen: **screens under
`tools/` deliberately omit the `top` safe-area edge and render no in-screen
title**, because the stack header supplies both. Home, which has no stack,
keeps both. Re-adding either under `tools/` double-counts it.

**The mobile ATS Check has been exercised signed in.** Both projects pass
`format`/`lint`/`typecheck`/`build`, the `.next/static/` Gemini-bundle check is
clean, a production iOS bundle builds and contains the screen, and the route's
unauthenticated matrix is confirmed by `curl` (no header → 401, non-bearer
scheme → 401, garbage token → 401, `GET` → 405). The signed-in click-through
has since been completed manually on **both the iPad Simulator and a physical
iPhone 15**, against a local `next dev` server.

Be precise about what that covers: it is the path a user walks — pick a resume,
run the audit, read the result — not a branch-by-branch exercise of the route.
The quota-rejection and failed-persistence branches have still never been
observed running. None of it is scripted: the `QA_EMAIL`/`QA_PASSWORD` in
`.env.local` no longer authenticate and no replacement was created, so every
signed-in check here is a person tapping through the app.

**The mobile Resume Optimizer has been exercised signed in.** The mobile
project typechecks (`tsc --noEmit`), the web project passes
`format`/`lint`/`typecheck`/`test` (38/38), and a production iOS bundle exports
clean and contains the screen, its route path, and its copy. The signed-in
click-through — pick a resume, generate, read the rewrite — has been completed
manually on **both the iPad Simulator and a physical iPhone 15**, against a
local `next dev` server. As with the ATS Check, that is the user's path rather
than a branch-by-branch exercise; the quota-rejection branch of
`/api/mobile/resume-optimizer` has never been observed running.

**Still not run: `expo lint`** — the mobile project has no ESLint dependency or
config at all, so linting it would mean installing one, which is its own
decision. Note also that string checks against a Hermes bundle need care:
strings containing non-ASCII (the `…` in "Generating your optimized resume…")
are stored UTF-16 and an ASCII `grep` misses them.

**The mobile Cover Letter Generator has been exercised signed in.** The mobile
project typechecks, the web project passes `format`/`lint`/`typecheck`/`test`
(38/38), and a production iOS bundle contains the screen, its route path, and
its copy — including the field labels and the validation messages, which are
assembled from template literals and so appear in the bundle as fragments
rather than whole strings. Authenticated generation was completed and verified
on **both the iPad Simulator and a physical iPhone 15**, and the multiline
job-description field's keyboard behaviour under the stack header was verified
on the iPad Simulator.

Two things about this route's probes are worth recording, because the obvious
expectation is wrong. **The route checks the bearer token before it parses the
body**, so an unauthenticated malformed body answers `401`, not `400` — the two
`400` branches (`Expected a JSON request body.` and `That request couldn't be
processed.`) are reachable only with a real session and have never been
exercised. Confirmed unauthenticated against a local server: valid-shaped
`POST` → 401, `{}` → 401, non-JSON → 401, `GET` → 405.

**The mobile Career Insights screen has been exercised signed in on the iPad
Simulator.** The mobile project typechecks (`tsc --noEmit`, after regenerating
`.expo/types`), the web project passes `format:check`/`lint`/`typecheck`/`test`
(38/38), and a production iOS bundle exports clean and contains the screen, its
route path, its API path, the `career_insights` table name, the "Insights
ready" annotation, every fit/impact/priority badge label, and the empty-
`skillGaps` copy — that last one and the loading copy only as **UTF-16**, since
both contain a non-ASCII character and an ASCII `grep` misses them. The route's
unauthenticated matrix was confirmed by `curl` against a local server: no header
→ 401, non-bearer scheme → 401, garbage token → 401, `{}` → 401, non-JSON → 401,
`GET` → 405 — the same bearer-before-body ordering as the Cover Letter route
above, so its two `400` branches are likewise unexercised.

Because this round changed `mobile/src/lib/analyses.ts`, which all three
list-driven tools share, the **ATS Check and Resume Optimizer were re-checked
signed in on the iPad Simulator** in the same sitting and both still work.

Be precise about what that covers, because it is narrower than the records
above. It is **iPad Simulator only — the physical iPhone 15 was not tested for
Career Insights in this round**, unlike the ATS Check, Optimizer, and Cover
Letter, each of which was exercised on both. It is the path a user walks, not a
branch-by-branch exercise: the empty-`skillGaps` result, the empty-picker state,
and the quota-rejection branch of `/api/mobile/career-insights` have **not** been
observed running. What was confirmed is that generation works end to end; the
stored-insights cache hit and "Generate again" were not separately verified,
so the free-re-open path this tool shares with the ATS Check remains untested
on mobile.

**The mobile Interview Preparation screen has been exercised signed in on the
iPad Simulator.** The mobile project typechecks (`tsc --noEmit`, after
regenerating `.expo/types`), the web project passes
`format:check`/`lint`/`typecheck`/`test` (38/38), and a production iOS bundle
exports clean and contains the screen, its route path, its API path, the
`interview_preps` table name, the "Prep ready" annotation, every category and
priority badge label, both collapsible section labels, and the empty-state copy
— with the loading copy and the two chevron glyphs only as **UTF-16**, since
each contains a non-ASCII character and an ASCII `grep` misses them. The
route's unauthenticated matrix was confirmed by `curl` against a local server:
no header → 401, non-bearer scheme → 401, garbage token → 401, `{}` → 401,
non-JSON → 401, `GET` → 405 — the same bearer-before-body ordering as the Cover
Letter and Career Insights routes, so its two `400` branches are likewise
unexercised.

**The collapsible was the point of this pass, and it holds.** Resume selection,
first generation, and the results view all worked; multiple question cards were
expanded and collapsed, **including one mid-list**, and `LayoutAnimation`
behaved correctly inside the `ScrollView` — no jumping, stuttering, or
unexpected layout movement, and no visual overflow or unexpected rendering.
That is the one thing static checks could never have told us: the question card
is the first animated interaction in the app and the only mobile component not
built from an existing primitive. Backing out and re-opening the same resume
returned the stored preparation with no error and the "Prep ready" marker
present, and "Generate again" started a fresh generation.

Because this round changed `mobile/src/lib/analyses.ts`, which all four
list-driven tools share, the **ATS Check, Resume Optimizer, and Career Insights
were re-checked signed in on the iPad Simulator** in the same sitting and all
three still work.

Be precise about what that covers. It is **iPad Simulator only — the physical
iPhone 15 was not tested for Interview Preparation**, which remains outstanding;
the ATS Check, Optimizer, and Cover Letter each have a record on both. It is
the path a user walks, not a branch-by-branch exercise: the empty-picker state
and the quota-rejection branch of `/api/mobile/interview-prep` have **not** been
observed running, and no error-copy path has been exercised on this screen.

**Delete Account is verified only as far as static analysis reaches.** Its
migration and Server Action are covered by
`delete-account-action.test.ts` — no-parameter signature, `auth.uid()`-only
identity, `search_path = ''`, the revoke/grant pair, no policies, no
service-role, and an argument-free `.rpc()` call — and those assertions were
mutation-tested to confirm they fail when each property is violated. The
plpgsql body was parsed and validated against the live database via a
session-local `pg_temp` function, which persists nothing. The migration has
since been applied (see below), but no end-to-end deletion has been executed
against a real account.

**The mobile Account Settings screen has been verified by static checks only.**
The mobile project typechecks (`tsc --noEmit`, after regenerating `.expo/types`
— `settings.tsx` is a new route, so typed routes do not know `/settings` until
they are rebuilt), the web project passes
`format:check`/`lint`/`typecheck`/`test` (38/38), and a production iOS bundle
exports clean and contains the screen, all four section titles, the pinned
`https://nexona-nine.vercel.app` origin with `/privacy` and `/terms`, the
`delete_account` RPC name, the `DELETE` confirmation phrase, every button and
field label, and the information-row copy — with the four pending labels and
the em-dashed Danger Zone warning only as **UTF-16**, since each contains a
non-ASCII character and an ASCII `grep` misses them. Note the apostrophe copy
is **ASCII**, not UTF-16: `&apos;` in JSX decodes to a straight `'`, so
searching those strings as UTF-16 gives a false negative.

Be precise about what that does **not** cover, because it is much narrower than
every record above. **Nothing on this screen has been exercised on a device or
a simulator** — not the navigation from Home, not the information rows, not the
legal links, not the password flow, not the delete confirmation. In particular:

- **The three-phase OTP password flow is entirely unexercised.** No code has
  been sent, verified, or used to set a password from Settings.
- **`verifyOtp({ type: 'recovery' })` has never been called with a live
  session.** Every existing call in this app runs signed out. It is expected to
  succeed and replace the current session, but that is an expectation, not an
  observation, and no type check can confirm it.
- **Migration `0009` is applied, and `public.delete_account()` exists in the
  live database** — confirmed directly against `information_schema.routines`
  and the function's own catalog entry (`SECURITY DEFINER`, `search_path = ''`,
  owned by `postgres`, zero arguments, matching the spec exactly). **No actual
  deletion has been observed on either client, though.** Neither the failure
  path nor the success path has been exercised end to end — the first real
  execution will still be the first account deletion this project has ever
  performed.
- The auth regression implied by the `app/_layout.tsx` edit — signed-out launch,
  sign-in, sign-out, and all six tools still opening — has **not** been re-run.

**On what "verified" means here.** Every tool has passed `format`, `lint`,
`typecheck`, `build`, the `.next/static/` Gemini-bundle check, a live model
call against its real prompt and schema, and a signed-out route-guard check.
The signed-in click-through — first generation, cache hit, regenerate, empty
state — has been performed manually by the maintainer, and is the one step no
automated harness in this repo covers. `pnpm test` exists but covers only
static assertions and pure logic — see `docs/known-limitations.md`.

**The authentication layer additionally has its own verification record**, from
the sprint that activated the middleware: the compiled-matcher proof (12/12),
the PKCE HTTP matrix (13/13), the authenticated route matrix (21/21), and
tool-route content assertions behind live middleware (6/6). Both browser-bound
PKCE flows — sign-up confirmation and password recovery — were completed
manually end to end and corroborated server-side, recovery from the dev log's
request sequence and sign-up from the `auth.users` timing (`created_at` →
`confirmation_sent_at` → `email_confirmed_at` → `last_sign_in_at`). See
Important Notes for the routine that produced these.

## Verification Routines

**How a new AI tool actually gets verified**, since a green build proves very
little here (see the four runtime-only bugs below). The routine that has caught
real problems, in order:

1. A **throwaway harness** in the scratchpad that calls the real `request*`
   function against Gemini with a seeded résumé, then asserts on the result.
   This is the only thing that proves Gemini accepts the `responseSchema` at
   all — `minItems`/`maxItems` are strings in that API, and a wrong shape fails
   at call time, invisibly to `tsc`. Seed the fixture with the condition you
   want to test: Interview Prep's harness used a résumé with a deliberate
   14-month gap and a 7-month tenure, and confirmed the model raised both as
   separate `resumeProbe` questions rather than trusting that it would.
2. **Assert on calibration, not just shape.** Category spread, count in range,
   forbidden-pattern regexes for scores and salary figures, and a token check
   that every grounding field references real résumé content.
3. **`grep -rl "GoogleGenAI" .next/static/`** after building — must be empty.
4. **Render the results component for real** if it uses a primitive the app
   hasn't exercised. A temporary `"use client"` page rendering the component
   with fixed data, fetched over HTTP and grepped for markers and ordering,
   catches client-boundary crashes and sort bugs; delete it immediately after,
   and re-run `typecheck` **after** the next build, since `.next/types` holds
   stale references to a deleted route until it regenerates.
5. **Anon-key RLS probe** against a new table: `SELECT` must return `[]` and
   `INSERT` must be rejected by policy. Note the PostgREST schema endpoint
   rejects the anon key, so column defaults and nullability cannot be
   introspected from outside — those need a catalog query in the SQL Editor.
6. **Signed-out route guard** via `curl` — expect `307` to `/sign-in`.

The signed-in click-through is manual. Everything above is scriptable and
should be scripted.

**How the authentication layer gets verified**, which is a different routine
because the failure modes are routing and cookies rather than model output:

1. **Prove the matcher against the compiled manifest, not the source config.**
   Read `.next/server/middleware-manifest.json` after `next build` and run its
   `matchers[].regexp` against candidate paths. This is what catches an
   unregistered middleware — `sortedMiddleware: []` means it never runs. It
   **requires a production build**: `next dev` writes an empty middleware
   manifest, so the same check against a dev build proves nothing. Always assert
   positive controls alongside the exclusions; a matcher that matched nothing
   would otherwise pass every "must be excluded" case.
2. **Drive the HTTP matrix with a real cookie jar.** Sign in through
   `createServerClient` with an in-memory `Map` for cookies, then replay them on
   `fetch`. Letting `@supabase/ssr` produce the cookies tests the actual chunked
   format the middleware parses, rather than a hand-rolled guess at it. Assert on
   status **and** `Location`, since a wrong-but-present redirect is the likely
   bug.
3. **Distinguish middleware from the layout guard.** Some results only the
   middleware can produce: an authenticated `GET /sign-in` returning `307` (the
   layout never runs there), and a signed-out `GET /dashboard/<tool>` whose
   `next` carries the real nested path (the layout hardcodes `/dashboard`).
   Those two are the proof it is genuinely executing.
4. **Probe `redirect_to` resolution without an inbox** — see Environment
   Variables. Cheap, repeatable, and the only way to test the allowlist without
   spending a rate-limited email.
5. **Read the dev log for `POST` vs `GET` on form routes.** A `GET` with the
   field in the query string means hydration failed and the Server Action never
   ran, so nothing reached Supabase. Without this check a broken build looks
   exactly like a broken feature.
6. **Confirm manual PKCE flows server-side rather than trusting the browser.**
   Recovery leaves a legible sequence in the dev log
   (`POST /forgot-password` → `GET /auth/callback?code=…&next=%2Freset-password`
   → `GET /reset-password 200` → `POST /reset-password 303` →
   `GET /sign-in?notice=reset-success`). Sign-up confirmation is legible in
   `auth.users` timing: `created_at` → `confirmation_sent_at` →
   `email_confirmed_at` → `last_sign_in_at`.

Reserve the emails. Both browser-bound flows cost a send, and the rate limit is
low enough that a few iterations exhaust it — so get the scriptable checks green
first, then spend an email once.
