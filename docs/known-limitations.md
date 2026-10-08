# Nexona — Known Limitations

> Split out of `CLAUDE.md` to keep the always-loaded file small. Sibling docs:
> `docs/features.md` (Current Features, Authentication Flow),
> `docs/architecture.md` (Project Structure, AI Architecture, Database,
> Environment Variables), `docs/verification.md` (Feature Status, verification
> routines), `docs/known-limitations.md`. Keep these accurate in the same pass as
> any change that makes a statement here false.

## Known Limitations

- **Migration `0009` is applied — `public.delete_account()` exists in the live
  database — but the account-deletion flow has still never been exercised end
  to end on either client.** Both clients are wired correctly and the function
  is live, but tapping through the mobile Danger Zone or clicking through the
  web one has not actually been done: the first real execution will still be
  the first account deletion this project has ever performed, so it belongs on
  a throwaway account when it happens.
- **Neither client can edit the account email or the display name.** Both are
  read-only on the web settings page and on the mobile one, because changing
  either needs auth behaviour (re-verification, a confirmation email) that
  nothing here implements. "Account information" is a readout, not a form.
- **`webBaseUrl` in `mobile/src/lib/env.ts` is a hardcoded origin.** The
  Privacy Policy and Terms links point at it directly and are deliberately not
  overridable by `EXPO_PUBLIC_API_BASE_URL`, so if the deployed origin changes
  or a custom domain lands, both links 404 silently in release builds with no
  error surfaced anywhere. Changing it is a one-line edit, but nothing detects
  the need for it.
- **Which email format mobile receives depends on three things outside this
  repository.** `otpRedirectSentinel` has to match the `eq .RedirectTo` branch in
  both the Confirm signup and Reset password templates byte for byte — trailing
  slash included — and has to stay on the Redirect URLs allowlist. All three live
  only in the Supabase dashboard, so nothing here versions them, and no
  `typecheck`, `build` or test in this repo can detect drift. Every way of
  breaking it produces the same silent symptom — a user gets the wrong email
  format — whether the cause is an edited template, a removed allowlist entry, or
  a changed deployed origin. Note a custom domain or origin change breaks this
  **and** `webBaseUrl` at once, neither with an error. Verifying it takes a real
  send: the `redirect_to` probe in Environment Variables confirms the allowlist
  half only.
- **`.doc` is not supported.** The picker accepts `.pdf,.doc,.docx` and
  `validateResumeFile` passes `.doc` through, but extraction rejects it with a
  clear message — no reliable pure-JS extractor exists for the legacy binary
  format. Either narrow the picker to `.pdf,.docx` or add conversion.
- **`ui/button.tsx` has no `"use client"`** and imports Radix's `Slot`.
  Rendering it from a Server Component crashes the build with
  `createContext is not a function`. Every consumer currently declares the
  boundary itself. Fixing it at the source means editing a generated file.
- **No history/detail UI.** All five pickers read `resume_analyses` back, and
  the ATS Check, Career Insights, and Interview Prep read their own tables
  back, so the SELECT policies are exercised — but these are selection lists,
  not a browsing or detail view of past analyses, audits, insights, preparation
  sets, or letters. A derived document is re-viewable only by re-selecting its
  analysis in that tool; a cover letter is not re-viewable at all once its
  phase resets, even though `listCoverLetters` (in `cover-letter-action.ts`)
  already exists to support a future list view — it is simply not wired into
  any UI yet.
- **The source of a served result is tracked but never shown.** Every cached
  tool's Server Action returns `source: "stored" | "fresh"`, and no results
  view renders it, so a user cannot tell a cache hit from a fresh generation
  except by how long it took. Surfacing it would be a reasonable improvement,
  but it should land in all three cached tools at once rather than one.
- **The Optimizer, ATS Check, Cover Letter Generator, Career Insights, and
  Interview Prep only see analyses run after `resume_text` shipped.** It is
  nullable and forward-only (migration `0002`); analyses created before that
  migration have no stored resume text and are absent from all five pickers,
  not shown as errors. There is no backfill path — the original text for those
  rows was never retained.
- **The ATS audit and the ATS score can disagree.** They come from separate
  model calls with different inputs — the audit is never shown the score. This
  is a deliberate improvement on two competing _numbers_, but a resume can still
  show a high stored score beside a critical-sounding audit. The provenance
  caption is what keeps that legible; nothing enforces agreement.
- **The audit's "no score" rule is prompt-level, not structural.** `atsAuditSchema`
  has no numeric field, so a score cannot be stored or rendered — but the model
  could still write a number into a prose string like `executiveSummary`. The
  system prompt forbids it explicitly; that is a mitigation, not a guarantee.
- **The cover letter's "no invented facts" rule is prompt-level, not
  structural.** Nothing in `coverLetterSchema` (a single `letter` string) can
  enforce that every claim traces back to the resume text — the prompt's
  three-layer instruction (source-of-truth framing, generalize-don't-invent,
  a closing self-check) is a mitigation, not a guarantee, exactly like the
  Optimizer's fact-preservation instruction.
- **Career Insights' score containment and "no invented facts" rules are
  prompt-level, not structural.** `careerInsightsSchema` has no numeric field,
  so a score cannot be stored or rendered — but the model could still write a
  number, a salary figure, or a market statistic into a prose field like
  `positioning`, or attribute a role fit to a credential the resume doesn't
  show. The system prompt forbids all of this explicitly (see Current
  Features); that is a mitigation, not a guarantee, exactly like the audit's
  no-score rule and the cover letter's/Optimizer's fact-preservation rules.
- **Interview Prep's grounding rule is prompt-level; only its score
  containment is structural.** Withholding the scores at the `select` and
  omitting numeric fields from `interviewPrepSchema` genuinely prevent a stored
  score. Nothing structural, however, stops the model from writing a salary
  figure into prose, naming a hiring company it was never told about, or
  attributing an achievement the résumé does not contain. The system prompt
  forbids each explicitly; that half is a mitigation, not a guarantee. Note
  that derived arithmetic on stated résumé numbers is **permitted** and is not
  a violation of this rule — see Current Features for where the line sits.
- **The test suite is thin and covers no runtime behaviour.** `pnpm test` runs
  Node's built-in runner (`node:test` + `--experimental-strip-types`) over
  `src/**/*.test.ts` — there is still no Vitest, Jest, Playwright or Cypress,
  and adding one remains its own decision. Six files exist:
  `resume-text-extraction.test.ts` (pure string logic plus a migration-matches-
  constant check), `delete-account-action.test.ts` (static assertions over SQL
  and Server Action **source text**), `mobile-routes.test.ts` (static
  assertions over the mobile route sources), `gemini-retry.test.ts` (the retry
  schedule and the model fallback — what falls back, what never does, and the
  call bound — with mocked timers), `auth-errors.test.ts` (rate-limit error
  mapping), and `use-resend-cooldown.test.ts` (countdown arithmetic and keys
  only — the hook's `localStorage`/interval wiring needs a DOM this runner does
  not have). None executes a query, renders a component, or calls Gemini.
  Everything else is still
  `format`/`lint`/`typecheck`/`build`, throwaway per-sprint harnesses, and
  manual click-through.
- **Palette diverges from the Design System PDF.** `globals.css` still carries
  shadcn's neutral tokens rather than the PDF's blue.
- **The Gemini key is on the free tier, which caps `gemini-3.6-flash` at 20
  requests per day per project — shared by every tool, every user, and both
  clients.** Confirmed on 2026-10-03 from the API's own 429:
  `GenerateRequestsPerDayPerProjectPerModel-FreeTier`, limit 20. The "high
  demand" 503s that broke the ATS Check that day are the same tier's load
  shedding. The fallback model has its own, separate quota, which is what
  keeps the five opted-in tools working when the primary is exhausted — but
  the Resume Analyzer has no fallback, so it stops for the rest of the day.
  This is a billing decision, not a code one: on the paid tier the same model
  is $0.75/$3.75 per million input/output tokens until 2026-12-31.
- **The fallback model's quality has been checked on one synthetic résumé, and
  the primary model's output for the same five tools was not observed in that
  sitting** (the primary's daily quota ran out mid-run). It has still not been
  independently verified since the model/fallback change; the production ATS
  test above exercised the fallback, not the primary. On the fallback path
  every tool passed its schema and invariants — ATS: four sections once each,
  no score; Optimizer: every employer, date, degree and metric kept; Career
  Insights: no score or salary, evidence grounded; Interview Prep: 6–9
  questions, `resumeProbe` raised for the seeded gap, every `whyAsked`
  grounded — with two weaker results worth watching: one of two Cover Letter
  runs did not name the company it was given, and the ATS audit reported no
  missing sections or keywords for a résumé with no summary section.
- **The analysis prompt was written for Claude** and carried over to Gemini
  unchanged. Scoring calibration has not been tuned against real Gemini output.
- **`maxDuration = 60`** is set on `dashboard/resume-analyzer/page.tsx`,
  `dashboard/resume-optimizer/page.tsx`, `dashboard/ats-checker/page.tsx`,
  `dashboard/cover-letter/page.tsx`, `dashboard/career-insights/page.tsx`, and
  `dashboard/interview-prep/page.tsx`, but Vercel's Hobby tier caps functions
  at 10s regardless — a slow analysis, optimization, audit, letter, insights,
  or interview-prep generation will time out there. Six routes now depend on a
  timeout that tier does not honor.
- **PKCE links are browser-bound, and origin-bound.** Confirmation and recovery
  links must be opened in the same browser that started the flow, or the code
  exchange fails and the user lands on `/sign-in?notice=link-invalid`. The
  reason is that the PKCE **code verifier is stored in a cookie scoped to the
  origin that began the flow**, so the callback must be reached on that same
  origin — which is a second, independent reason never to start a flow on the
  LAN URL (see Development Rules → Local Development). `dashboard/layout.tsx`
  still redirects to a hardcoded `/sign-in?next=/dashboard`, but the middleware
  answers first and encodes the real path, so deep links keep their destination
  in practice.
- **Supabase Auth email sending is rate limited, and the resend countdown only
  approximates the limit.** This holds regardless of email provider: custom SMTP
  (now configured via Brevo) changes who delivers the email, not whether
  Supabase Auth throttles how many it will send. The built-in provider's limit
  is a couple of sends per hour on a free project; with custom SMTP configured,
  Supabase's own default is higher and adjustable under Authentication → Rate
  Limits in the dashboard — the exact number isn't pinned here since it's a
  dashboard setting, not something this repository controls or verifies. Once
  exhausted, `/signup` and `/recover` return `429` with `error_code:
over_email_send_rate_limit`, and no user row is created for a rejected
  sign-up. Both clients now show that as its own message and lock resend
  controls for 5 minutes (see Current Features → Authentication), but the 60 s
  and 5 min windows are chosen constants: Supabase exposes no retry-after, so a
  countdown can end before Supabase's limit resets and the next attempt is
  refused again. The mobile countdown also resets when the app is killed.
  Testing several auth flows in one sitting can still hit this.
- **A rate-limited password reset may be more legible than a successful one.**
  Supabase is expected to apply its per-address send frequency only to
  registered addresses, so a quick second `/forgot-password` request could fail
  for a real account and succeed for an unknown one. That difference already
  existed (error vs. success panel); the specific message makes it clearer, not
  newly possible. Not observed here.
- **The resend and cooldown work is verified statically only.** It passed
  `format`/`lint`/`typecheck`/`test`/`build`, the mobile `tsc --noEmit`, and a
  production-build check that `/get-started`, `/forgot-password` and `/sign-in`
  render. **No click-through has been done on either client**: no resent email
  has been observed arriving, no live countdown or refresh-resume has been seen,
  and the rate-limit message has never been triggered against Supabase. What
  Supabase returns when resending to an **already-confirmed** account is also
  unobserved — no special message was added, so it shows whatever that response
  maps to.
- **Mobile Google sign-in depends on `nexona://google-auth` being on Supabase's
  Redirect URLs allowlist.** It is now present in Supabase Authentication → URL
  Configuration → Redirect URLs. It was missing when the code was written, and
  a read-only probe showed the consequence: an unlisted URI is replaced with
  the Site URL, so the browser sheet loads the website instead of returning to
  the app. Like the other allowlist entries, it lives only in the dashboard. The
  web callback entries pass too, query strings included, since
  `https://nexona-nine.vercel.app/**` was added and the Site URL corrected.
- **Mobile Google sign-in has been verified on a real iPhone**, using the EAS
  Preview build against the production API, with the Mac's `pnpm dev` and
  Expo/Metro not running: a real Google account signed in, the Supabase session
  worked, the dashboard opened and existing résumé history loaded. Not reported
  from that run: cancellation, session persistence across an app relaunch, and
  how the "G" asset renders. Before the device run it was verified statically:
  the mobile project typechecks, `expo config` resolves with `scheme: "nexona"`,
  `expo-doctor` passes every check but the pre-existing SDK patch drift, a
  production iOS bundle exports and contains the redirect URI, both labels, the
  flow code and the loading copy (UTF-16), and ships the "G" as an `svg` asset.
  The redirect parser's actual source passed a scratch harness (tokens in the
  fragment, errors in query or fragment, look-alike prefixes and other hosts
  rejected).
- **Sign in with Google: verified on mobile with a real Google account; the web
  in production has not yet been reported as manually tested.** On mobile (the
  iPhone run above) Supabase linked the Google identity onto the existing
  account rather than creating a second one — that account now has email,
  Apple and Google identities. On the web, what is verified is
  `format`/`lint`/`typecheck`/`test`/`build`, both pages rendering the button
  and consent line, and over HTTP against `next start` —
  the real Server Action returning a redirect to Supabase's authorize URL with
  the code-verifier cookie set, an unsafe `next` reduced to `/dashboard`,
  Supabase forwarding to Google with the configured client, a cancellation
  simulated at Supabase's callback landing on `notice=oauth-cancelled` with
  `next` kept, and email-link failures still landing on `link-invalid`. Not
  yet observed on the web: a successful sign-in with a real Google account. Not
  yet observed on either client: whether Google's name claim overwrites a
  `full_name` the user typed at sign-up.
- **`src/middleware.ts` does not reliably hot-reload** in `next dev`. After
  editing it, restart the dev server before concluding a change didn't work.
