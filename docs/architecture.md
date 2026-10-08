# Nexona — Architecture

> Split out of `CLAUDE.md` to keep the always-loaded file small. Sibling docs:
> `docs/features.md` (Current Features, Authentication Flow),
> `docs/architecture.md` (Project Structure, AI Architecture, Database,
> Environment Variables), `docs/verification.md` (Feature Status, verification
> routines), `docs/known-limitations.md`. Keep these accurate in the same pass as
> any change that makes a statement here false.

## Project Structure

```
supabase/migrations/           SQL, applied manually via Supabase SQL Editor

next.config.ts                 Security headers (headers() → every route).
                               NOT the middleware: its matcher excludes the
                               public pages that most need them

src/middleware.ts              Thin call site → lib/supabase/middleware, plus
                               the matcher. MUST live under src/ — this project
                               keeps its app there, so a root middleware.ts is
                               never registered (see Authentication Flow)

src/app/
  page.tsx                     Public landing page
  (auth)/                      sign-in, get-started, forgot-password,
                               reset-password + shared auth layout
  (legal)/                     terms, privacy + shared layout that reuses the
                               landing Navbar/Footer. Placeholder content
  auth/callback/route.ts       Code exchange for emailed links and Google
  api/mobile/                  Bearer-authenticated endpoints for the Expo app
                               (all six exist; the app ships all six)
    resume-analyzer/route.ts   POST multipart — mirrors analyzeResume
    ats-checker/route.ts       POST JSON — mirrors auditResume
    resume-optimizer/route.ts  POST JSON — mirrors optimizeResume
    cover-letter/route.ts      POST JSON — mirrors generateCoverLetter
    career-insights/route.ts   POST JSON — mirrors generateCareerInsights
    interview-prep/route.ts    POST JSON — mirrors generateInterviewPrep
    mobile-routes.test.ts      Static assertions over all six route sources
  dashboard/                   Protected app shell
    layout.tsx                 getUser() guard + sidebar shell
    page.tsx                   Overview (greeting + entry point)
    resume-analyzer/page.tsx   Resume Analyzer (maxDuration lives here)
    resume-optimizer/page.tsx  Resume Optimizer (maxDuration lives here)
    ats-checker/page.tsx       ATS Compatibility Check (maxDuration lives here)
    cover-letter/page.tsx      Cover Letter Generator (maxDuration lives here)
    career-insights/page.tsx   Career Insights (maxDuration lives here)
    interview-prep/page.tsx    Interview Preparation (maxDuration lives here)
    settings/page.tsx          Account Settings (no maxDuration — no AI call)

src/components/
  ui/                          shadcn-generated primitives — DO NOT EDIT
                               (present: accordion, button, checkbox, input,
                               label, separator, sheet, sidebar, skeleton,
                               textarea, tooltip)
  auth/                        Forms, shared auth UI, auth-actions.ts,
                               google-sign-in-button, auth-divider
  dashboard/                   dashboard-sidebar, dashboard-nav-items, overview,
                               resume-analyzer, resume-dropzone,
                               analysis-results, resume-analyze-action.ts,
                               resume-optimizer, resume-picker,
                               resume-optimization-results,
                               resume-optimize-action.ts,
                               ats-checker, ats-audit-results,
                               ats-audit-action.ts,
                               cover-letter-generator, cover-letter-job-form,
                               cover-letter-results, cover-letter-action.ts,
                               career-insights-generator,
                               career-insights-results,
                               career-insights-action.ts,
                               interview-prep-generator,
                               interview-prep-results,
                               interview-prep-action.ts,
                               settings-link, settings-section,
                               password-reset-card, delete-account-card,
                               delete-account-action.ts,
                               delete-account-action.test.ts,
                               dashboard-panel, list-panel
  hero/ features/ pricing/     Landing page sections
  faq/ footer/ navbar/ how-it-works/
  score-ring.tsx               Shared 0–100 ring (landing + analyzer + ATS)
  decorative-backdrop.tsx      Shared backdrop (landing + auth + dashboard)

src/hooks/use-mobile.ts        Generated with the sidebar block — DO NOT EDIT
src/hooks/use-resend-cooldown.ts  Resend countdown, persisted in localStorage

src/lib/
  supabase/                    client.ts (browser), server.ts (RSC/actions),
                               middleware.ts (session refresh + guards),
                               route-handler.ts (bearer client for api/mobile)
  api/mobile-route.ts          bearerToken, jsonError, rateLimitStatus —
                               transport helpers shared by every mobile route
  ai/gemini.ts                 Shared Gemini client, MODEL, requestStructuredJson
  ai/gemini-retry.ts           withModelFallback — retry + fallback-model policy
  ai/rate-limit.ts             reserveAiUsage / resolveAiUsage — thin wrapper
                               over migration 0007's Postgres functions
  ai/resume-analysis.ts        Prompt + schemas, requestResumeAnalysis
  ai/resume-optimization.ts    Prompt + schemas, requestResumeOptimization
  ai/ats-audit.ts              Prompt + schemas, requestAtsAudit
  ai/cover-letter.ts           Prompt + Gemini call, requestCoverLetter
  ai/cover-letter-schema.ts    Client-safe Zod schema — imports neither
                               ./gemini nor ./cover-letter (see AI Architecture)
  ai/career-insights.ts        Prompt + schemas, requestCareerInsights
  ai/interview-prep.ts         Prompt + schemas, requestInterviewPrep
  resume-file.ts               Extension + size validation (shared client/server)
  resume-text-extraction.ts    PDF (unpdf) + DOCX (mammoth) → text
  auth-redirect.ts             safeRedirectPath, DEFAULT_AUTHENTICATED_PATH
  auth-errors.ts               mapAuthEmailError, rate-limit copy + cooldown
  env.ts                       Required env vars, validated at module load so a
                               missing one fails `next build`. No Zod: the
                               middleware imports it and runs on Edge
  utils.ts                     cn()

src/types/mammoth.d.ts         Local ambient types (mammoth ships none)
```

**The dashboard shell.** `dashboard/layout.tsx` is the guarded app shell: it
runs `getUser()`, then renders `SidebarProvider` → `DashboardSidebar` →
`SidebarInset`. Each tool is its own route underneath, so adding one means
adding a route plus an entry in `dashboard-nav-items.ts`.

`DashboardSidebar` is a client component because the active item is derived from
`usePathname()`. Overview matches its href exactly; tool routes match by prefix,
so nested pages still mark their parent active.

`DashboardNavItem` (`dashboard-nav-items.ts`) is a discriminated union on
`status`. `available` items are real routes — an entry with that status is a
promise the route works, rendered as a `Link`. `comingSoon` items have no
`href`/`match` field at all, so a dead link is a compile error rather than a
convention to remember; they render as non-navigable, `aria-disabled` buttons
in their own "Coming Soon" `SidebarGroup` below the shipped tools. Shipping a
planned tool means flipping its `status` to `"available"` and adding
`href`/`match` — no component code changes.

Collapse behaviour is the block's `offcanvas` default, not `icon`. Icon mode
requires a `tooltip` on every menu button, and the generated `ui/tooltip.tsx`
exports `TooltipProvider` separately rather than wrapping itself — using a
tooltip without a provider ancestor throws at runtime. `SidebarProvider` writes
a `sidebar_state` cookie, which the layout reads server-side so the sidebar does
not render open and then snap shut.

## AI Architecture

```
Upload → Validate → Extract → Analyze → Validate → Persist → Render
```

1. **Upload** — `ResumeDropzone` (client) holds the `File` in local state.
   `validateResumeFile` checks extension and size immediately.
2. **Submit** — `ResumeAnalyzer` owns the phase machine
   (`select → analyzing → results`) and posts a `FormData` to the
   `analyzeResume` Server Action.
3. **Server guard** — the action re-runs `getUser()` and re-runs
   `validateResumeFile`. Client validation is a convenience, not a trust
   boundary; the action is directly callable.
4. **Extract** — `extractResumeText` branches on extension: `unpdf` for PDF,
   `mammoth` for DOCX, explicit error for `.doc`. Output under 100 characters
   is treated as a failure (likely a scan with no text layer).
5. **Analyze** — `requestResumeAnalysis` calls Gemini with
   `responseMimeType: "application/json"` and a typed `responseSchema`, so the
   model is constrained to the six-field shape rather than prompted for JSON.
6. **Validate** — the response is parsed and checked against
   `resumeAnalysisSchema` (Zod) before being trusted. A malformed response
   surfaces as a user-facing error, never a stored row.
7. **Persist** — one insert into `resume_analyses`, including the extracted
   `resume_text` (added for the Optimizer below). RLS enforces ownership.
8. **Render** — `AnalysisResults` displays two `ScoreRing`s plus the three
   lists, with "Analyze another resume" to reset.

**Resume Optimizer pipeline:**

```
Select → Fetch → Optimize → Render
```

1. **Select** — `ResumePicker` lists the caller's own analyses that have a
   stored `resume_text` (fetched server-side in
   `dashboard/resume-optimizer/page.tsx`); analyses from before that column
   existed are absent, with an empty-state pointing at Resume Analyzer if none
   qualify.
2. **Submit** — `ResumeOptimizer` owns the phase machine
   (`select → optimizing → results`) and calls the `optimizeResume` Server
   Action with the chosen analysis's id.
3. **Server guard** — the action re-runs `getUser()`, validates the id is a
   UUID, and re-fetches the full row itself rather than trusting anything the
   client sent — RLS scopes the fetch to the caller's own rows, so a foreign
   or nonexistent id resolves to the same generic "not found" error either way.
4. **Optimize** — `requestResumeOptimization` sends Gemini both the stored
   `resume_text` and the stored analysis (scores, summary, strengths,
   weaknesses, suggestions), instructed to preserve every factual detail
   exactly and improve only wording, structure, and framing — a prompt-level
   mitigation, not a guarantee, against the model altering facts it was given.
5. **Validate** — the response is parsed and checked against
   `resumeOptimizationSchema` (Zod) before being trusted.
6. **Render** — `ResumeOptimizationResults` displays the rewritten resume as
   preformatted text, with "Try another resume" to reset. Nothing is written
   back to the database — the result is not persisted.

**ATS Compatibility Check pipeline:**

```
Select → Fetch → (stored audit? serve it) → Audit → Validate → Persist → Render
```

1. **Select** — the same `ResumePicker` under the same eligibility rule as the
   Optimizer. `dashboard/ats-checker/page.tsx` additionally queries
   `ats_audits` for the caller's `analysis_id`s and marks already-audited rows
   with an "Audited" annotation.
2. **Submit** — `AtsChecker` owns the phase machine
   (`select → auditing → results`) and calls the `auditResume` Server Action
   with the chosen id and a `refresh` flag.
3. **Server guard** — identical to the Optimizer's: re-runs `getUser()`,
   validates the id is a UUID, re-fetches the row itself under RLS.
4. **Serve stored** — unless `refresh`, the newest `ats_audits` row for that
   analysis is read and re-validated with `atsAuditSchema`. A valid one is
   returned with no model call. **Stored jsonb is re-validated on read, not
   trusted because it was valid on write** — the audit shape will evolve, so a
   row that no longer parses falls through to a fresh audit rather than
   erroring.
5. **Audit** — `requestAtsAudit` sends Gemini only the stored `resume_text`.
   The stored `ats_score` is deliberately withheld: showing the model a number
   to explain would anchor its narrative to that number, which is re-deriving
   the score by another route. The prompt explicitly forbids emitting any
   score, percentage, grade, or rating.
6. **Validate** — checked against `atsAuditSchema` (Zod) before being trusted.
   Note that `findings`, `blockers`, `missingSections`, and the keyword arrays
   have **no minimum length** — unlike the analysis schema. An empty array is
   the good outcome here, and requiring one entry would pressure the model into
   inventing problems.
7. **Persist** — one insert into `ats_audits` with `schema_version`. A failed
   insert is logged and the audit is still returned with `persisted: false`,
   which the UI surfaces quietly. This diverges from `analyzeResume`, which
   errors outright on a failed insert — there the stored row _is_ the product.
8. **Render** — `AtsAuditResults` shows the **stored** `ats_score` in a
   `ScoreRing` captioned "from your resume analysis", the executive summary,
   four status-badged section panels, keyword chips, severity-sorted blockers,
   missing sections, and priority-sorted recommendations. Severity and priority
   ordering is applied in the component; the model returns its own order.

**Cover Letter Generator pipeline:**

```
Select → Enter job details → Generate → Validate → Persist → Render
```

1. **Select** — the same `ResumePicker` under the same eligibility rule as the
   Optimizer and ATS Check, but with no annotation: a letter is keyed to a job,
   not a resume, so "already has a letter" doesn't collapse to one boolean per
   analysis the way "Audited" does.
2. **Enter job details** — `CoverLetterJobForm` (react-hook-form + Zod,
   resolved against `coverLetterInputSchema`) collects `jobTitle` (required),
   `companyName` (optional), and `jobDescription` (required, 50–10,000
   characters). The only form in the dashboard so far; built inline rather
   than as a shared wrapper since there is no second consumer yet.
3. **Submit** — `CoverLetterGenerator` owns the phase machine
   (`select → details → generating → results`) — one phase more than its
   siblings, because a job has to be described, not just selected — and calls
   the `generateCoverLetter` Server Action with the chosen id and the job
   details.
4. **Server guard** — re-runs `getUser()`, validates the id is a UUID and the
   job details against `coverLetterInputSchema` again server-side, re-fetches
   the row itself under RLS — the same shape as the Optimizer's and ATS
   Check's guards, extended to a second input the client can't be trusted on.
5. **Generate** — `requestCoverLetter` sends Gemini the stored `resume_text`,
   the stored analysis (scores, summary, strengths, weaknesses, suggestions —
   reused exactly as the Optimizer already does), and the job details. The
   prompt carries three enforced layers against fabrication: explicit
   source-of-truth framing (every fact must already appear in the resume text),
   a structural instruction to generalize rather than invent when the job asks
   for something the resume doesn't show, and a closing self-check instructing
   the model to verify its own draft against the resume before finalizing. A
   missing company name is handled explicitly in the prompt — address the
   letter generically, never invent a name or emit a placeholder token like
   `[Company Name]`.
6. **Validate** — checked against `coverLetterSchema` (Zod, a single `letter`
   field) before being trusted.
7. **Persist** — one insert into `cover_letters`, **always a new row** — there
   is no "check for an existing letter" branch the way the ATS Check has one,
   because there is no singular "the" letter for an analysis to converge on. A
   failed insert is logged and the letter is still returned with
   `persisted: false`, same divergence-and-reasoning as the ATS Check.
8. **Render** — `CoverLetterResults` displays the letter as preformatted text
   with the job title/company as a caption. "Generate another" returns to the
   job form with the same resume and job details prefilled; "Choose a
   different resume" resets fully.

**Career Insights pipeline:**

```
Select → Fetch → (stored insights? serve them) → Generate → Validate → Persist → Render
```

1. **Select** — the same `ResumePicker` under the same eligibility rule as the
   other three. `dashboard/career-insights/page.tsx` additionally queries
   `career_insights` for the caller's `analysis_id`s and marks already-generated
   rows with an "Insights ready" annotation. Resume-only, by design: unlike the
   Cover Letter Generator there is no second input phase — no target-role or
   career-goal field — so the phase machine has one fewer phase than that tool.
2. **Submit** — `CareerInsightsGenerator` owns the phase machine
   (`select → generating → results`) and calls the `generateCareerInsights`
   Server Action with the chosen id and a `refresh` flag. Structurally this is
   the ATS Check's shape, not the Cover Letter Generator's: an artifact keyed
   to a resume alone, not to a resume-plus-job, converges on one current
   answer rather than many equally valid ones.
3. **Server guard** — identical to the other three: re-runs `getUser()`,
   validates the id is a UUID, re-fetches the row itself under RLS — this time
   selecting `overall_score` and `ats_score` alongside the rest, since this
   pipeline (unlike the ATS Check's) passes both scores through as context.
4. **Serve stored** — unless `refresh`, the newest `career_insights` row for
   that analysis is read and re-validated with `careerInsightsSchema`. A valid
   one is returned with no model call. Stored jsonb is re-validated on read,
   not trusted because it was valid on write, same reasoning as the ATS
   Check's cache: the shape will evolve, so a row that no longer parses falls
   through to fresh generation rather than erroring.
5. **Generate** — `requestCareerInsights` sends Gemini the stored `resume_text`
   plus the full stored analysis, including `overall_score` and `ats_score`.
   This is the one deliberate divergence from the ATS Check's pattern: the ATS
   Check withholds `ats_score` outright so the model cannot anchor to a number
   it was asked to explain; here the scores are relevant context for career
   direction, so they are passed through but explicitly fenced — the prompt
   states they are contextual only and forbids reinterpreting, explaining,
   regenerating, or letting them dominate the reasoning, which must come
   primarily from the resume text. The prompt also forbids any score,
   percentage, grade, salary figure, or market/demand statistic in the output,
   and requires every conclusion to trace to specific resume content.
6. **Validate** — checked against `careerInsightsSchema` (Zod) before being
   trusted. The minimums are split deliberately, not copied from the ATS
   audit's blanket rule: `strengthThemes`, `suitableRoles`, and `nextSteps`
   are the deliverable, so each requires at least one entry, while `skillGaps`
   has no minimum — a genuinely well-rounded profile may have none worth
   naming, and requiring one would pressure the model into inventing a
   weakness, the same reasoning as the audit's `blockers`.
7. **Persist** — one insert into `career_insights` with `schema_version`. A
   failed insert is logged and the insights are still returned with
   `persisted: false`, same divergence-and-reasoning as the ATS Check and
   Cover Letter Generator.
8. **Render** — `CareerInsightsResults` shows the positioning summary,
   strength themes with their resume evidence, suitable roles (fit-sorted,
   `strong` first), skill gaps (impact-sorted, with an explicit "no significant
   gaps" state when the array is empty — that emptiness is the good outcome,
   not a blank panel), and next steps (priority-sorted). Sort ordering is
   applied in the component; the model returns its own order, same convention
   as the ATS Check. Deliberately **no `ScoreRing` and no score anywhere** —
   see Current Features for why re-displaying the stored scores here would
   undercut the containment the prompt enforces.

**Interview Preparation pipeline:**

```
Select → Fetch → (stored prep? serve it) → Generate → Validate → Persist → Render
```

1. **Select** — the same `ResumePicker` under the same eligibility rule as the
   other four. `dashboard/interview-prep/page.tsx` additionally queries
   `interview_preps` for the caller's `analysis_id`s and marks already-prepared
   rows with a "Prep ready" annotation. Resume-only, so no second input phase.
2. **Submit** — `InterviewPrepGenerator` owns the phase machine
   (`select → generating → results`) and calls the `generateInterviewPrep`
   Server Action with the chosen id and a `refresh` flag — the ATS Check's and
   Career Insights' shape, not the Cover Letter Generator's.
3. **Server guard** — re-runs `getUser()`, validates the id is a UUID,
   re-fetches the row itself under RLS. **The `select` here is deliberately
   narrower than every sibling's**: `file_name, resume_text, summary,
strengths, weaknesses` and nothing else. No `overall_score`, no `ats_score`,
   no `suggestions`. This is the structural half of the containment described
   in Current Features — the model cannot be shown what the query never
   fetches, so it does not depend on the prompt holding. A future reader
   "fixing" this select to match the other four tools would silently undo it.
4. **Serve stored** — unless `refresh`, the newest `interview_preps` row is
   read and re-validated with `interviewPrepSchema`. A valid one is returned
   with no model call. Stored jsonb is re-validated on read, not trusted
   because it was valid on write, same reasoning as the ATS Check's and Career
   Insights' caches: a row that no longer parses falls through to fresh
   generation rather than erroring.
5. **Generate** — `requestInterviewPrep` sends Gemini the stored `resume_text`
   plus `summary`, `strengths`, and `weaknesses`. The prompt carries four
   layers: role framing that puts the interview (not the document) in scope and
   forbids résumé-editing advice; grounding that requires `whyAsked` to name
   the specific role, project, skill, date range, or transition prompting the
   question; a containment clause forbidding scores, ratings, salary figures,
   and any named hiring company (none was supplied, so inventing one would make
   the preparation wrong rather than merely generic); and calibration requiring
   honest use of all four categories. Derived arithmetic on stated résumé
   numbers is explicitly allowed — see Current Features.
6. **Validate** — checked against `interviewPrepSchema` (Zod). **All three
   arrays require at least one entry**, which is a third answer to the same
   question rather than a copy of either sibling: the audit omits minimums
   because empty findings are the good outcome, Career Insights spares only
   `skillGaps` because it describes a deficiency, and this schema has **no
   deficiency array at all** — the uncomfortable material lives inside
   `questions` as a `resumeProbe` category, so nothing here has an emptiness
   that would be good news. `questions` is deliberately **not** capped in Zod;
   count shaping (`minItems: "6"`, `maxItems: "12"`) lives in the Gemini
   response schema, since a verbose answer is not invalid data and rejecting it
   after the call is paid for would turn a usable result into an error.
7. **Persist** — one insert into `interview_preps` with `schema_version`. A
   failed insert is logged and the preparation is still returned with
   `persisted: false`, same divergence-and-reasoning as the ATS Check, Cover
   Letter Generator, and Career Insights.
8. **Render** — `InterviewPrepResults` shows the overview, then the questions
   in a **shadcn/Radix `Accordion`** (question plus category badge as the
   trigger; `whyAsked` and `answerGuidance` as the content), then talking
   points and rehearsal areas. The accordion rather than a flat list because
   six to twelve questions each carrying a rationale and guidance is far more
   text than any other results view here, and a flat list produces a page
   nobody reads to the bottom of; `type="multiple"` rather than the FAQ's
   `"single"` because someone rehearsing wants to compare answers side by side.
   Questions sort `experience → technical → behavioral → resumeProbe`, with
   `resumeProbe` **last on purpose** — opening a practice set with the
   uncomfortable questions reads as an accusation. Sorting is applied in the
   component; the model returns its own order. Deliberately **no `ScoreRing`
   and no score anywhere**: this tool is never shown the stored scores, so
   there is nothing to display and nothing to explain.

**Shared AI infrastructure.** `lib/ai/gemini.ts` owns the single `GoogleGenAI`
client, the `MODEL` constant, and `requestStructuredJson` — the call /
empty-text guard / `JSON.parse` / Zod-validate sequence every AI module shares.
Each module keeps its own prompt, Gemini `responseSchema`, and Zod schema.
`JSON.parse` runs before `schema.parse` on purpose: a truncated response must
surface as a `SyntaxError` and a wrong-shaped one as a `ZodError`, because the
Server Actions branch on `error instanceof z.ZodError` to pick their message.
Changing the model is now a one-line edit in one file.

**Primary model and fallback.** `MODEL` is `gemini-3.6-flash` and stays the
primary for every tool. `FALLBACK_MODEL` is `gemini-3.5-flash-lite`, used only
by a caller that passes `useFallbackModel: true` to `requestStructuredJson`,
and only when the primary is **still failing with a retryable 503 or 429**:

- Without the flag (default): up to 3 attempts on the primary, 500 ms then
  1000 ms backoff — unchanged from before the fallback existed.
- With the flag: 2 attempts on the primary (one 500 ms backoff), then exactly
  **one** call to the fallback, never retried — at most 3 calls in total, so a
  worst case of two slow-failing primary attempts plus a fallback generation
  stays well inside `maxDuration = 60`. If the fallback fails too, its error is
  thrown unwrapped, so the route's `ZodError`-vs-everything-else message choice
  is unchanged.
- **Never falls back on** a 400 or any other non-retryable status, a network
  exception, an empty response, a `SyntaxError` or a `ZodError`. The
  empty-guard, `JSON.parse` and `schema.parse` run once, after
  `withModelFallback` returns, so a fallback answer is validated by exactly the
  same step as a primary one and malformed output never triggers a fallback.
- Model names appear only in the server log line, never in a user-facing error.

**Opted in:** ATS Check, Resume Optimizer, Cover Letter Generator, Career
Insights, Interview Preparation. **The Resume Analyzer deliberately does not**:
its `overall_score` and `ats_score` are stored as the single source of truth,
and a second model would score on a different calibration — two numbers for
one résumé is the problem the derived tools were designed to avoid. The
mechanics live in `lib/ai/gemini-retry.ts` (`withModelFallback`,
`PRIMARY_ATTEMPTS_BEFORE_FALLBACK`) and are unit-tested there.

**Confirmed in production** on 2026-10-03: with the primary's free-tier daily
quota exhausted, a real-iPhone ATS Check against the production API succeeded
through `gemini-3.5-flash-lite`. See Known Limitations for what the fallback's
output quality has and has not been checked against.

**Client/server import boundary.** `lib/ai/gemini.ts` constructs the
`GoogleGenAI` client at module scope, using `GEMINI_API_KEY` — a server-only
variable. Any client component that imports a _value_ (not just a type) from a
module that itself imports `./gemini`, even transitively, bundles that
construction into the browser and crashes with "API Key must be set when
running in a browser." This bit the Cover Letter Generator once: its job form
needed `coverLetterInputSchema` — a Zod schema, a runtime value, for
`zodResolver` — and that schema originally lived in the same file as
`requestCoverLetter`. The fix is now the standing convention: **any AI
module's input-validation schema that a client component needs as a value
lives in its own dedicated `lib/ai/<tool>-schema.ts` file, importing neither
`./gemini` nor its sibling AI module.** The AI module imports the schema from
there for its own use and must not re-export it as a value — only a
type-only re-export (`export type { ... }`, fully erased at compile time) is
safe to expose from a module that itself imports `./gemini`. `import type` for
a _response_ shape (what the model returns, as opposed to what the client
submits) is always safe regardless of where it's declared, since it carries no
runtime import. See `lib/ai/cover-letter-schema.ts` for the reference shape,
and verify a new one the same way it was verified here: after building,
`grep -rl "GoogleGenAI" .next/static/` must return nothing.

**The mobile surface.** The Expo app in `mobile/` cannot call a Server Action —
it shares no cookie jar with the deployed origin — so each tool it ships needs
an `/api/mobile/*` route. **All six now have one, and the app ships all six**:
Resume Analyzer (POST multipart), ATS Compatibility Check, Resume Optimizer,
Cover Letter Generator, Career Insights, and Interview Preparation (all POST
JSON). No route now exists ahead of its screen, and no tool is web-only.

Cover Letter is the one route whose body carries more than an analysis id — its
`job` object nests so the route can compose `coverLetterInputSchema` as-is. The
mobile client validates the same bounds by hand in
`mobile/src/lib/cover-letter-validation.ts`, because `zod` is deliberately not
a mobile dependency (see `mobile/src/lib/auth-validation.ts` for the same call).
Those bounds must change together with the schema: the route answers anything
it rejects with one generic message, so a looser client bound surfaces as an
unexplained failure rather than as a field error.

Each route **mirrors its Server Action step for step and reuses the same
`lib/ai` functions**, rather than reimplementing anything: same validation,
same RLS-scoped re-fetch, same rate-limit reserve/resolve, same Gemini call,
same persistence, same user-facing error strings. Note this is function-level
reuse with sequence-level duplication — a change to a tool's flow has to be
made in both the action and the route. The route form differs in exactly three
ways: bearer auth instead of cookies (`lib/supabase/route-handler.ts`), an HTTP
status alongside each error (`rateLimitStatus`, plus `Retry-After` — which the
Server Actions discard), and an outer `try/catch` the actions do not have.

Transport helpers common to every mobile route live in
`lib/api/mobile-route.ts`. They started route-local in the analyzer endpoint and
moved when the ATS route became the second consumer.

**The app reads `resume_analyses`, `ats_audits`, and `career_insights` directly
from Supabase** (`mobile/src/lib/analyses.ts`), rather than through a route.
That is deliberate and is the one place the app touches a table. The routes
exist because AI generation needs the server-only `GEMINI_API_KEY`; a plain
read of the caller's own rows needs no secret, and RLS already scopes it — the
same policy the web picker depends on. A proxy route would add a server hop to
re-permit a read the client is already entitled to. Anything needing a secret
still goes through a route.

The two derived-document reads share one table-parameterized helper, since
`ats_audits` and `career_insights` have an identical shape and the only thing
that differs is the name — a picker annotation needs nothing but the set of
`analysis_id`s, and a failed read degrades to an unannotated list rather than
to an error.

**AI rate limiter** (migration `0007`, `lib/ai/rate-limit.ts`). Every AI
Server Action and mobile route calls `reserveAiUsage` immediately before the
Gemini call — after its cache-hit path, so a stored result never spends a slot
— and `resolveAiUsage` after it. Beta limits for every user: 15 per 10 min, 50
per hour, 100 per day, at most 2 in flight. The checks live in the
`reserve_ai_usage()` / `resolve_ai_usage()` Postgres functions, not in Node,
because count-then-insert from concurrent Vercel invocations races; atomicity
comes from an advisory lock, so `ai_usage_events` stays insert-only. That table
has RLS enabled with **zero policies** — clients cannot read or write it at all,
which is what stops a user deleting their own `'started'` rows to reset a quota.
The TypeScript side passes the limits as parameters (`getLimitsForUser`), which
is the seam for a future Free/Pro split.

**Database.** Six tables: the five below plus `public.ai_usage_events` (above).
`public.resume_analyses` — `id`, `user_id` (FK to
`auth.users`, `on delete cascade`), `file_name`, `overall_score`, `ats_score`
(both `check between 0 and 100`), `summary`, `strengths`/`weaknesses`/
`suggestions` (jsonb), `resume_text` (nullable, forward-only — added by
migration `0002`), `created_at`. RLS enabled with INSERT and SELECT policies
scoped to `authenticated`, plus an index on `(user_id, created_at desc)`. No
UPDATE/DELETE policy — with RLS on, the absence of a policy is the denial.

`public.ats_audits` (migration `0003`) — `id`, `analysis_id` (FK to
`resume_analyses`, `on delete cascade`), `user_id` (FK to `auth.users`,
`on delete cascade`), `audit` (jsonb — the whole validated document, so every
client reads one document and validates it with the same schema),
`schema_version` (smallint, default 1), `created_at`. Indexes on
`(analysis_id, created_at desc)` and `(user_id, created_at desc)`. RLS enabled,
INSERT and SELECT policies, no UPDATE/DELETE.

Two things about that table are deliberate and easy to "simplify" wrongly:

- **No `ats_score` column.** The score lives on `resume_analyses` and is the
  single source of truth; duplicating it here would recreate the two-competing-
  scores problem the feature is designed to avoid.
- **The INSERT policy checks parent ownership**, not just `auth.uid() = user_id`.
  The foreign key proves the analysis exists, not that the caller owns it —
  without the `exists (…)` clause a caller could attach rows carrying their own
  `user_id` to someone else's analysis.
- **No unique constraint on `analysis_id`.** Re-auditing appends; readers take
  the newest. Enforcing one audit per analysis would make re-audit an UPDATE,
  reintroducing the policy problem the separate table exists to avoid.

`public.cover_letters` (migration `0004`) — `id`, `analysis_id` (FK to
`resume_analyses`, `on delete cascade`), `user_id` (FK to `auth.users`,
`on delete cascade`), `job_title`, `company_name` (nullable), `job_description`
(**stored permanently, not transient** — see below), `letter`, `schema_version`
(smallint, default 1), `created_at`. Indexes on `(analysis_id, created_at
desc)` and `(user_id, created_at desc)`. RLS enabled, INSERT (with the same
parent-ownership `exists (…)` clause as `ats_audits`) and SELECT policies, no
UPDATE/DELETE.

Two things about that table are deliberate:

- **`job_description` is persisted, not treated as transient input.** Without
  it, a stored letter has no reconstructable record of what job it was written
  for beyond `job_title`/`company_name`, and "Generate another" would have
  nothing to prefill from. Job postings are public listings the user pasted
  in, not personal data, so none of the sensitivity that argues for discarding
  `resume_text`-adjacent data applies here. Bounded to 10,000 characters by
  `coverLetterInputSchema` (application layer), not by a database check
  constraint — consistent with how `resume_text` and the jsonb columns are
  validated.
- **No unique constraint on `analysis_id`, and no versioning scheme beyond
  "every generation is a new row."** Unlike an ATS audit, where the newest
  supersedes the old one, a cover letter is keyed to a job, not just a resume —
  the same analysis can produce many genuinely different letters for many
  different jobs, all worth keeping at once. A constraint here would let a
  second job's letter overwrite a first, deleting a still-wanted document
  rather than an outdated one.

`public.career_insights` (migration `0005`) — `id`, `analysis_id` (FK to
`resume_analyses`, `on delete cascade`), `user_id` (FK to `auth.users`,
`on delete cascade`), `insights` (jsonb — the whole validated document),
`schema_version` (smallint, default 1), `created_at`. Indexes on
`(analysis_id, created_at desc)` and `(user_id, created_at desc)`. RLS
enabled, INSERT (with the same parent-ownership `exists (…)` clause as
`ats_audits` and `cover_letters`) and SELECT policies, no UPDATE/DELETE.

Two things about that table are deliberate:

- **No numeric column of any kind**, and no copy of `overall_score` or
  `ats_score`. Career Insights is shown both scores as read-only context for
  its reasoning, but is instructed never to reinterpret, explain, or derive a
  new score from them — and `careerInsightsSchema` has no numeric field for
  one to land in, so nothing scorelike can reach the column. That instruction
  is a prompt-level mitigation; the absent column is the structural half.
- **No unique constraint on `analysis_id`** — this follows `ats_audits`, not
  `cover_letters`. Insights for a resume converge on one answer, so the newest
  supersedes the older; there is no second axis (the way a letter is keyed to
  a job) making two concurrent sets legitimately different and both worth
  keeping. Regeneration appends, and readers take the newest.

`public.interview_preps` (migration `0006`) — `id`, `analysis_id` (FK to
`resume_analyses`, `on delete cascade`), `user_id` (FK to `auth.users`,
`on delete cascade`), `prep` (jsonb — the whole validated document),
`schema_version` (smallint, default 1), `created_at`. Indexes on
`(analysis_id, created_at desc)` and `(user_id, created_at desc)`. RLS
enabled, INSERT (with the same parent-ownership `exists (…)` clause as the
other derived tables) and SELECT policies, no UPDATE/DELETE.

Two things about that table are deliberate:

- **No numeric column of any kind**, and no copy of `overall_score` or
  `ats_score`. This goes further than `career_insights`, which is at least
  shown both scores as fenced context: Interview Prep is **not shown them at
  all**. They measure document quality, which says nothing about what a hiring
  manager would ask, and a real interviewer has no access to them either.
  `interviewPrepSchema` has no numeric field, so nothing scorelike can reach
  the column.
- **No unique constraint on `analysis_id`** — follows `ats_audits` and
  `career_insights`. The likely questions for a fixed resume converge on one
  answer; there is no second axis (the way a letter is keyed to a job) making
  two concurrent sets legitimately different. Regeneration appends and readers
  take the newest; "Generate again" exists to give fresh practice material on
  demand rather than to keep a library.

**The derived-document table shape.** `ats_audits`, `career_insights`, and
`interview_preps` share an identical column shape — `analysis_id`, `user_id`,
one jsonb document, `schema_version`, `created_at`, two indexes, and the same
three RLS policies. That is a deliberate convention, and it is **not**
duplication waiting to be collapsed into one table with a `kind`
discriminator. The reason is versioning: `schema_version` describes exactly
one Zod schema, and these documents evolve independently. In a shared table
`schema_version = 2` would be ambiguous about which document it versions, and
that ambiguity worsens with each kind added rather than improving. A fourth
derived document should copy migration `0006` rather than merge into it.

Note this is a different argument from the one that keeps `cover_letters`
separate. That table is separate because a letter's two real inputs and one
output are naturally their own columns, so a shared table would leave half its
columns null. Among the three above the shape genuinely is identical, so
versioning is the whole reason.

**Account deletion** (migration `0009`) — `public.delete_account()`, a
`SECURITY DEFINER` function owned by `postgres`. It adds **no table, no column,
and no policy**.

Five things about it are deliberate and must not be "simplified":

- **It takes no parameters.** Identity comes only from `auth.uid()`, so there
  is no argument for a caller to point at another account. Deleting someone
  else's data is impossible by construction, not by policy. Do not add a
  `p_user_id`.
- **`set search_path = ''`**, not `public` as in `0007`. This function runs
  with BYPASSRLS against `auth.users`, so a shadowing object in an
  earlier-resolving schema would be shadowing identifiers inside the most
  privileged function in the database. Every identifier in it is
  schema-qualified.
- **No service-role key.** `auth.users` is owned by `supabase_auth_admin` and
  grants DELETE to only three roles, `postgres` among them, and `postgres`
  carries BYPASSRLS — so a definer function owned by `postgres` can delete the
  row without introducing a key that bypasses RLS on every table for every
  user. The repo still contains no service-role key anywhere.
- **No DELETE policies were added.** Every user-owned table already cascades
  from `auth.users`, so one row removal takes all six with it. Granting
  row-level DELETE instead would take six policies, would not remove the
  `auth.users` row anyway, and would break the AI rate limiter, whose whole
  guarantee is that a user cannot delete their own `'started'` rows to reset a
  quota. The function **bypasses** RLS rather than relaxing it, so the "no
  UPDATE or DELETE policy on any table" property survives intact.
- **It must be applied as `postgres`** — which the SQL Editor uses. Applied as
  any other role it would be created successfully and then fail at call time.

One honest consequence: deleting an account drops that user's
`ai_usage_events` rows too, so an AI quota can be reset by deleting the account
and signing up again. That is not a regression the function introduces —
signing up with a second address always did the same — and the price is the
irreversible loss of every stored document.

**`resume_text` length limit** (migration `0008`) — a check constraint caps it
at 50,000 characters. The application already rejects longer extractions
(`MAX_EXTRACTED_CHARACTERS` in `resume-text-extraction.ts`), but that only
covers the upload pipeline: the `resume_analyses` INSERT policy lets any
signed-in client write a row straight to PostgREST with an arbitrary
`resume_text`, which every derived tool would then send to Gemini in full. The
constraint is what closes that path. **The two numbers must stay equal** —
`resume-text-extraction.test.ts` parses the migration and fails if they drift.

Migrations are applied **manually** in the Supabase SQL Editor; there is no
Supabase CLI project in this repo. Every migration must be safe to re-run.

## Environment Variables

Copy `.env.example` to `.env.local`. All three are required. The two Supabase
values are read by the middleware and by every route that touches auth or data —
which is the whole dashboard, every Server Action, and the auth screens — so the
app is unusable without them. `GEMINI_API_KEY` is needed by every AI tool.

| Variable                        | Scope      | Source                                        |
| ------------------------------- | ---------- | --------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Public     | Supabase → Project Settings → API             |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public     | Supabase → Project Settings → API             |
| `GEMINI_API_KEY`                | **Server** | Google AI Studio (aistudio.google.com/apikey) |

The two Supabase values are safe in the browser — the anon key is designed to
be public and RLS protects the data. `GEMINI_API_KEY` must never get a
`NEXT_PUBLIC_` prefix.

**Supabase project settings** that the code assumes: email confirmations
enabled; password minimum length 8 (matching the Zod schema); Site URL and
Redirect URLs allowlisting the app origin and `/auth/callback`; email OTP length
6 (the Supabase default, and what `OTP_LENGTH` in
`mobile/src/lib/auth-validation.ts` expects).

Three more the mobile app added, all dashboard-only: the Redirect URLs list
must also allow `https://nexona-nine.vercel.app/auth/app` and
`nexona://google-auth` (Google sign-in's return, see Current Features), and the
**Confirm signup** and **Reset password** templates must each carry the
`eq .RedirectTo` branch described in Current Features. None is expressed
anywhere in this repository.

Google sign-in itself needs the **Google** provider enabled with the Web
application client's ID and secret, Google's redirect URI set to
`https://<ref>.supabase.co/auth/v1/callback`, and "Skip nonce checks" left
**off** — no flow in this repo needs it.

**The allowlist contract, because getting it wrong fails silently.** The web's
`signUp`, `resendSignUp` and `requestPasswordReset` build their `emailRedirectTo` / `redirectTo`
from the request's own `Origin` (the `origin()` helper in `auth-actions.ts`) —
the mobile methods of the same name do something different, below. That is
correct for production — the deployed origin must be used, so hardcoding one
would break Vercel. Supabase then checks that URL against **Redirect URLs**, and
if it does not match it **discards the value and substitutes the Site URL**, with
no error to the caller. The emailed link therefore appears to work but delivers
the user to the Site URL's root instead of `/auth/callback`, and the flow dies
with no server-side trace, because the app is never reached.

**Mobile is bound by the same contract for a different reason.** It does not
derive a URL from an origin — it sends the fixed `otpRedirectSentinel`, which
never has to resolve because nothing navigates to it. But Supabase applies the
allowlist check before it applies anything else, so a de-allowlisted sentinel is
discarded and replaced with the Site URL exactly as above. The symptom differs:
not a link to the wrong place, but the **wrong format entirely** — the template's
`eq` no longer matches, so the web's PKCE link is emailed to a user sitting on a
code-entry screen. Same silent substitution, same absence of any error, and it
looks like a broken app rather than a missing allowlist entry.

Currently allowlisted for local work: `http://localhost:3000` and
`http://127.0.0.1:3000`. The machine's LAN address is **not**, which is why
Local Development requires `localhost`. Adding `http://192.168.x.x:3000/**`
would enable LAN testing (from a phone, say) but is brittle — DHCP reassigns
that address.

Resolution can be checked without waiting for an email: request
`/auth/v1/verify?token=<anything>&type=recovery&redirect_to=<candidate>` against
the project and read the `Location` header. Supabase resolves `redirect_to`
before it validates the token, so an allowlisted URL is echoed back while a
rejected one is replaced by the Site URL. This works unchanged for the sentinel:
pass it as the candidate and check it comes back verbatim. That confirms the
allowlist half without spending a rate-limited email — though it says nothing
about whether the templates still carry the matching branch.

## Adding a Tool

The most useful thing to understand structurally: **the app shell exists, and
so does the AI tool pattern.** `/dashboard` is a guarded sidebar layout with
Overview at its root and each tool on its own route beneath it. Resume
Analyzer, Resume Optimizer, ATS Compatibility Check, Cover Letter Generator,
Career Insights, and Interview Preparation are all shipped. Shipping the next
one means adding a route under `dashboard/` and adding its
`dashboard-nav-items.ts` entry with `status: "available"` from the start —
nothing structural left to invent.

The shared surfaces to build on before writing anything new: `lib/ai/gemini.ts`
(client, model, structured-JSON call), `ResumePicker` (any tool that operates on
an existing analysis), `DashboardPanel` + `ListPanel` (the card surfaces),
`ScoreRing`, and `ui/accordion.tsx` (for output too dense to read as a flat
list — it carries its own `"use client"`, unlike `ui/button.tsx`). A seventh
tool should be adding a prompt, a schema, an action, and a route — not new
infrastructure, unless it genuinely needs a new input shape the way Cover
Letter Generator needed a job-details form (in which case build it inline
first, the way `CoverLetterJobForm` was, rather than generalizing before a
second consumer exists). If the new tool's client component needs to import any
value from its `lib/ai/` module for form validation, put that value in its own
`<tool>-schema.ts` file first — see AI Architecture's "Client/server import
boundary." Note that the sidebar's "Coming Soon" `SidebarGroup` in
`dashboard-sidebar.tsx` is conditionally rendered on
`comingSoonItems.length > 0`, precisely because shipping Career Insights
emptied it; adding a new `comingSoon` placeholder before it ships will bring
that group back.
