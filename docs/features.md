# Nexona — Features

> Split out of `CLAUDE.md` to keep the always-loaded file small. Sibling docs:
> `docs/features.md` (Current Features, Authentication Flow),
> `docs/architecture.md` (Project Structure, AI Architecture, Database,
> Environment Variables), `docs/verification.md` (Feature Status, verification
> routines), `docs/known-limitations.md`. Keep these accurate in the same pass as
> any change that makes a statement here false.

## Project Overview

Nexona is an AI-powered résumé analysis SaaS. A user uploads a résumé and gets
back a structured, specific read of it — how it lands with a recruiter and how
it survives automated applicant tracking screening — instead of generic career
advice.

**Product vision.** Start with analysis (shipped), then grow into a toolkit
that acts on the findings: optimizing the résumé, checking ATS compatibility
in depth, generating a matching cover letter, surfacing career insights, and
preparing for the interview the résumé invites.

**Target users.** Students, recent graduates, working professionals, and
career changers — anyone who is applying and not hearing back.

### Why some stack choices

Why some of these: `unpdf` over `pdf-parse`/raw pdfjs because it inlines the
PDF.js worker — a separate `pdf.worker.mjs` cannot resolve inside a Vercel
serverless bundle. Gemini over Anthropic to avoid API cost during development;
the integration is isolated so the provider can be swapped again cheaply.

## Current Features

Everything below is implemented and working. See Feature Status for exactly
what "verified" covers and what it does not.

**Landing page** — Navbar (responsive, mobile menu), Hero with static product
preview, Features, How It Works, Pricing (billing toggle), FAQ, Footer.

**Public legal pages** — `/terms` and `/privacy`, in the `(legal)` route group.
They reuse the landing page's own `Navbar` and `Footer` rather than the auth
screens' minimal shell, because these are public, linkable pages a visitor may
land on directly rather than a focused single-task flow. Both are **placeholder
content pending legal review**, and each says so in an italic notice at the top
— they are structurally real routes, not legally reviewed documents. The
footer's Company links (`/about`, `/contact`) are still unbuilt and will 404.

**Authentication** (Supabase, cookie sessions) — sign up with required email
confirmation, resend of the confirmation email, sign in, sign out, forgot
password, reset password, auth callback for emailed links, route protection,
session refresh, and Sign in with Google (web only — see below).

**Sign in with Google (web).** `/sign-in` and `/get-started` each show a
"Sign in with Google" / "Sign up with Google" button under an "or" divider
below the email form, with an inline "By continuing, you agree to…" consent
line — Google creates the account on return, so the sign-up checkbox is never
reached. The `signInWithGoogle` Server Action calls `signInWithOAuth`, which
under the `@supabase/ssr` server client runs PKCE and writes the code-verifier
cookie, then redirects to Google; the existing `/auth/callback` exchanges the
code exactly as it does for emailed links. `next` survives the round trip,
sanitized by `safeRedirectPath` on the way out and again in the callback. The
button calls the action from `onClick`, never a form `action`, because a native
form post redirecting off-origin can be refused by the CSP's `form-action
'self'` — so the CSP is unchanged. Either path in flight disables the other.

The callback tells a Google return from an emailed link by a
`provider=google` marker (`OAUTH_PROVIDER_PARAM`) that the action adds to its
redirect URL — not by the error, because an expired email link also arrives as
`error=access_denied`. Marked failures go to `/sign-in?notice=oauth-cancelled`
(for `access_denied`) or `oauth-failed`, keeping `next`; unmarked ones keep
`link-invalid`. The marker only selects a message, so forging it grants
nothing. No custom account linking was added: Supabase's own automatic linking
by verified email applies.

**Sign in with Google (mobile, iOS only).** "Sign in with Google" / "Sign up
with Google" sits between the "or" divider and the Apple button on both
signed-out screens, so Apple's existing consent line covers both and
`apple-sign-in-button.tsx` and `apple-auth.ts` are untouched. Each screen
tracks `googlePending` beside `applePending`, and any one path in flight
disables the other two.

It is **Supabase OAuth in an in-app browser, not a native Google SDK**, and the
reason is the nonce. `@react-native-google-signin/google-signin` 16.1.5 (the
free "Original" API) cannot pass one on iOS — `SignInParams` is `{ loginHint? }`
only, and its native call is the nonce-less `signInWithPresentingViewController:
hint:additionalScopes:completion:` — while, per Supabase's and Google's
documentation, Google's iOS SDK puts its own nonce in the ID token, so the
native route works only with Supabase's "Skip nonce checks" enabled. That was
deliberately not done, and the package is not a dependency.

`lib/google-auth.ts` calls `signInWithOAuth({ provider: 'google', options: {
redirectTo: googleAuthRedirectUri, skipBrowserRedirect: true } })` and opens the
URL with `expo-web-browser`'s `openAuthSessionAsync` — `ASWebAuthenticationSession`
on iOS, which hands the callback URL back to that call alone rather than
opening it as a system deep link. Supabase does the code exchange with Google
server-side, with the Web client and its secret held only in the dashboard; the
app contains no Google client ID or secret.

Three things about it are deliberate:

- **The session is read from the redirect fragment and stored with
  `setSession`**, as Supabase's Expo deep-linking guide does, because the mobile
  client keeps the SDK's default implicit flow. Switching it to PKCE would also
  change `signUp` and `resetPasswordForEmail`, which the OTP email flows depend
  on. `setSession` checks the access token with the Auth server before saving
  it, then emits `SIGNED_IN`, so `Stack.Protected` moves the user exactly as it
  does for Apple — the helper never navigates.
- **No `Linking` listener and no route for the callback**, and
  `detectSessionInUrl` stays `false` (it only reads a web `window.location`).
  The URL never reaches the router, so a `nexona://` link opened from anywhere
  else can never sign anyone in. This is also why the button is iOS-only: on
  Android the same URL would arrive as a deep link with no screen to handle it.
- **The app's URL scheme is `nexona`**, changed from the template's generic
  `mobile`, because the redirect carries a session and its scheme is
  allowlisted project-wide. `googleAuthRedirectUri` (`nexona://google-auth`) is
  pinned in `lib/env.ts` rather than built with `Linking.createURL`, which yields
  `exp://` under Expo Go and could never match a fixed allowlist entry.

Closing the sheet, or declining Google's consent (`error=access_denied`),
resolves as `{ cancelled: true }` and shows nothing, matching Apple. Any other
error, a URL not on `nexona://google-auth`, or a missing token shows one generic
message.

**Confirmation-email resend (web).** The sign-up "check your email" panel has a
**Resend confirmation email** button, backed by `resendSignUp` in
`auth-actions.ts` — the web counterpart of mobile's method of the same name,
using the same `/auth/callback?next=/dashboard` redirect as `signUp`. It only
ever resends to the address the form just submitted, never free-typed input, so
it adds no way to probe which addresses exist. `/forgot-password`'s panel has no
resend button; it is unchanged.

**Auth email rate limits and resend cooldowns (both clients).**
`over_email_send_rate_limit` and `over_request_rate_limit` get their own
message — "You're sending requests too quickly. Please wait a few minutes
before trying again." — from `mapAuthEmailError` (`src/lib/auth-errors.ts`) on
the web and its mirror in `mobile/src/lib/auth-context.tsx`. That covers every
action that sends an auth email: `signUp`, `resendSignUp`, and
`requestPasswordReset`. Every other code keeps the generic copy, and sign-in's
deliberately identical error is untouched.

Every control that sends an auth email is locked with a visible countdown after
**every** attempt, failed ones included: **60 seconds** by default
(`DEFAULT_RESEND_COOLDOWN_SECONDS`), **5 minutes** when Supabase confirms a rate
limit (`RATE_LIMITED_COOLDOWN_SECONDS`, returned by the action as
`retryAfterSeconds`). On the web that is the new resend button,
`/forgot-password`'s submit, and Settings' "Send password reset link"; on mobile,
`/verify`'s "Send a new code", `/forgot-password`'s submit, and both sends in
`ChangePasswordCard`. Countdowns are keyed by flow and address (`signup:` /
`recovery:`), so the forgot-password page and the Settings card share one for
the same address. Both windows are chosen constants, not server values —
Supabase's `AuthError` carries a `code` and `status` but no retry-after — and the
countdown is a UX guard; Supabase's own throttle remains the enforcement.

The web hook (`src/hooks/use-resend-cooldown.ts`) persists the deadline in
`localStorage`, so a page refresh resumes the countdown, and falls back to
in-memory when storage is unavailable. The mobile hook
(`mobile/src/hooks/use-resend-cooldown.ts`) keeps deadlines in a module-level
map: shared across screens, so `/verify` picks up the countdown
`/forgot-password` started, but lost when the app is killed.

**Dashboard shell** — a guarded sidebar layout at `/dashboard` with persistent
navigation, collapse state that survives reload, and a mobile drawer. Overview
lives at `/dashboard`; each tool gets its own route beneath it.

**Resume Analyzer** — drag-and-drop or click-to-browse upload, client and
server validation, text extraction, Gemini analysis, persistence, results UI.
Supported formats: **PDF** and **DOCX** (`.doc` is not — see Known
Limitations). Max upload 4 MB (`MAX_RESUME_SIZE_BYTES`) — Vercel caps request
bodies at about 4.5 MB, and `next.config.ts` raises the Server Action limit
(1 MB by default) to match.

**Analysis output** — Overall Score (0–100), ATS Score (0–100), a one-sentence
summary, and lists of Strengths, Weaknesses, and Suggestions.

**Resume Optimizer** — pick a previously analyzed resume, Gemini rewrites it
using the stored analysis (scores, summary, strengths, weaknesses,
suggestions) alongside the resume's own stored text, preserving every factual
detail (employers, titles, dates, degrees) while improving wording and
structure. Result is displayed, not persisted. Deliberately minimal by design —
**no** export, download, version history, side-by-side comparison, editing,
chat, or multiple optimization modes. Only analyses that have a stored
`resume_text` are selectable — see Persistence.

**This is the third tool available on mobile**, after the Resume Analyzer and
the ATS Compatibility Check — see AI Architecture's "The mobile surface". It is
the first mobile tool with no stored result behind it, so unlike the ATS Check
there is no free re-open: every run is a fresh generation and spends a
rate-limit slot.

**ATS Compatibility Check** — pick a previously analyzed resume and Gemini
produces a detailed, **qualitative** ATS audit of it: an executive summary,
four status-graded sections (formatting, section structure, keywords,
readability), present/missing keywords, missing sections, ATS blockers ranked
by severity, and priority-ranked recommendations. Persisted to `ats_audits`.

**It deliberately does not produce a score.** The ATS Score already stored on
the analysis is the single source of truth and is displayed here labelled with
its provenance ("from your resume analysis"); Gemini is never shown that number
and never asked for one. Two independent scores for the same resume would
legitimately disagree between calls, so the audit explains the existing score
rather than competing with it. Re-opening an audited resume serves the stored
audit with no model call; "Run a fresh audit" appends a new one.

**This is the second tool available on mobile**, after the Resume Analyzer —
see AI Architecture's "The mobile surface". It is also the first mobile screen
that opens on a list rather than a file picker, since it acts on an analysis
the user already has.

**Cover Letter Generator** — pick a previously analyzed resume, enter a job
title, optional company name, and job description, and Gemini writes a cover
letter grounded in that resume's stored text and its analysis (scores,
summary, strengths, weaknesses, suggestions). Every letter is a new row in
`cover_letters` — there is no single "the" letter for an analysis to
overwrite, since one resume can legitimately be applied to many jobs.
"Generate another" returns to the job form with the same resume and the same
job details prefilled; "Choose a different resume" resets fully. No history
view of past letters yet (see Known Limitations), though the query to list
them already exists (`listCoverLetters` in `cover-letter-action.ts`).

**This is the fourth tool available on mobile** — see AI Architecture's "The
mobile surface". It is the only mobile screen with a form: a job has to be
described, not just selected, so its phase machine has four phases where every
other mobile tool has three. Like the Optimizer and unlike the ATS Check it has
no cache, so every generation spends a rate-limit slot.

**The model is instructed never to invent a professional fact.** Every
employer, title, date, credential, skill, project, or achievement referenced
must already appear in the resume text; where the job description asks for
something the resume doesn't show, the prompt instructs generalizing rather
than fabricating a specific instance. This is a prompt-level mitigation, not a
guarantee — see Known Limitations.

**Career Insights** — pick a previously analyzed resume and Gemini assesses
the candidate's professional position: how the profile reads, recurring
strength themes with the resume evidence behind each, roles it already
supports (graded `strong` / `possible` / `stretch`), skill gaps holding it
back, and prioritized next steps. Resume-only by design — there is no
target-role or career-goal input; a future sprint may add one, but this tool
does not attempt to guess intent beyond what the resume itself shows.
Persisted to `career_insights`. Re-opening an already-generated resume serves
the stored insights with no model call; "Generate again" appends a new one —
the same stored-result caching and append-only shape as the ATS Check, not the
Cover Letter Generator's always-a-new-row model, because insights for a resume
converge on one answer rather than varying per job.

**This is the fifth tool available on mobile** — see AI Architecture's "The
mobile surface". It is the second cached mobile tool after the ATS Check, so
re-opening an already-generated resume is free there too, and the picker marks
those rows "Insights ready". Unlike every other mobile tool it renders **no
number at all**: the ATS Check still shows the stored ATS score it explains,
while this one is never sent either score to begin with.

**The stored `overall_score` and `ats_score` are passed to the model as
read-only context, never as this tool's subject.** They inform the model's
reasoning about the resume's history, but the prompt explicitly forbids
reinterpreting them, explaining them, deriving a new score from them, or
letting them dominate its conclusions — conclusions must come primarily from
the resume text itself. This is a prompt-level mitigation, not a guarantee;
`careerInsightsSchema` has no numeric field at all, which is the structural
half of the same containment. The UI never renders either score — no
`ScoreRing`, no number anywhere in this tool's results — since re-displaying
them here would invite exactly the "explain the number" reading the prompt
forbids. Career Insights is also instructed never to invent a professional
fact absent from the resume, same mitigation as the Optimizer and Cover Letter
Generator.

**Interview Preparation** — pick a previously analyzed resume and Gemini
produces the interview that resume implies: an overview of how the candidate
is likely to come across, six to twelve likely questions each carrying the
resume content that prompts it and guidance for answering from the candidate's
own material, talking points worth raising unprompted, and priority-ranked
areas to rehearse. Every question is graded by a closed `category` —
`behavioral`, `technical`, `experience`, or `resumeProbe`. That last one is the
uncomfortable kind (gaps, short tenures, career changes, title regressions),
and the prompt instructs producing them **only where the resume genuinely
invites one** — a continuous, well-explained history should yield few or none,
since manufacturing an awkward question about a clean record would coach the
candidate into over-explaining something no interviewer would raise.
Resume-only by design, same as Career Insights: no target-role, company, or
job-description input. Persisted to `interview_preps`. Re-opening an
already-prepared resume serves the stored document with no model call;
"Generate again" appends a new one.

**Interview Preparation is never shown `overall_score` or `ats_score`, and the
containment is structural rather than prompt-level.** This goes further than
Career Insights, which receives both scores as fenced read-only context. The
reason is relevance, not anchoring risk: the scores measure the résumé as a
document, which says nothing about what a hiring manager would ask, and a real
interviewer has no access to them either. The analysis `suggestions` are
withheld for the same reason — they are about improving the document, not the
interview. The Server Action's `select` fetches only `file_name`,
`resume_text`, `summary`, `strengths`, and `weaknesses`, so **the model cannot
be shown what the query never retrieves**; `interviewPrepSchema` additionally
has no numeric field. `weaknesses` earns its place because it maps closely onto
what an interviewer actually probes.

**Derived arithmetic on explicit résumé facts is permitted and is not
fabrication.** If the résumé states a latency went from 45 minutes to under 4
minutes, the model may describe that as "over a 90% improvement." The figure
does not appear verbatim in the source, but it is computed from two numbers
that do, it is checkable, and it is the framing a candidate would actually use
out loud. This is grounded reasoning, and it is deliberately **not** covered by
the "never invent a professional fact" rule the Optimizer, Cover Letter
Generator, and Career Insights carry. What remains forbidden is any figure with
no arithmetic path back to stated résumé content: scores, ratings, percentages
of "fit" or "readiness", salary figures, and market or demand statistics. The
distinction is computability from the source, not the presence of a digit.

**This is the sixth and last tool available on mobile**, bringing the app to
parity with the web toolkit — see AI Architecture's "The mobile surface". It is
the third cached mobile tool, so re-opening a prepared resume is free there too
and the picker marks those rows "Prep ready". It is also the only mobile screen
with a **collapsible**: six to twelve questions each carrying a rationale and
guidance is far more text than any other mobile result, and the app has no
accordion primitive, so `tools/interview-prep.tsx` rebuilds the behaviour
locally with a `Pressable` and React Native's `LayoutAnimation` — no dependency,
and kept local because there is exactly one consumer. Like Career Insights it
renders **no number at all**.

**Account Settings** — `/dashboard/settings`, reached from a link in the
sidebar footer beside Sign Out rather than from `dashboardNavItems`, which
stays a list of Overview plus the six AI tools. Four sections: account
information (email, name, member-since, verification status — all read-only,
since editing either would need new auth behaviour), security, privacy/legal
links to `/privacy` and `/terms`, and a Danger Zone.

The security section's one action is **"Send password reset link"**, which
calls the existing `requestPasswordReset` unchanged — the same action
`/forgot-password` uses. Linking to `/forgot-password` instead would not work:
that path is in the middleware's `AUTH_ONLY_PATHS`, so a signed-in user is
bounced to the dashboard before it renders. The button does not return after a
successful send, because Supabase Auth throttles outgoing mail; after a failed
send it is locked behind the resend countdown (see Authentication above), which
it shares with `/forgot-password` for the same address.

**Delete Account** — in the Danger Zone, gated behind an inline type-`DELETE`-
to-confirm step. Confirmation is inline rather than a modal because there is no
`dialog`/`alert-dialog` primitive in `components/ui/`, and adding one to ask a
single question would introduce a primitive with one consumer. Success clears
the session and redirects to `/sign-in?notice=account-deleted`, a new entry in
the `NOTICES` map that `sign-in-form.tsx` already used for cross-flow handoffs.

Deletion runs entirely through `public.delete_account()` (migration `0009`) —
see Database. **Both clients now have a deletion UI**; the mobile one calls the
same RPC directly (see "Account Settings on mobile" below), which closes the
store-policy gap — both Apple and Google require in-app account deletion for
apps that support account creation.

**Account Settings on mobile** — `mobile/src/app/settings.tsx`, pushed from
Home's account row rather than given a tab, with the same five sections as the
web page: account information, security, privacy and legal, and a Danger Zone.
All four information fields are read-only, same as the web and for the same
reason.

It is a **root-level route registered inside the existing `Stack.Protected`** in
`app/_layout.tsx`, not a route under `(tabs)`. `AppTabs` is `NativeTabs`, which
expects a trigger per route in its group, so a file under `(tabs)` would mean a
third tab or a hidden trigger; at the root it pushes over the tab bar with a
native header and back button, exactly like a tool screen. Both guard
_conditions_ are unchanged — only a `Stack.Screen` was added inside the block
that already existed. Home and Tools remain the only tabs and `app-tabs.tsx` was
not touched.

**The password flow diverges from the web's, and has to.** The web emails a
_link_; mobile completes both email flows with an OTP _code_, and its `(auth)`
group is guarded by `!session || isRecoverySession` — the second half holds the
group open for a password reset that has been verified but not yet completed —
so a normally signed-in user cannot navigate to `/forgot-password`, `/verify` or
`/reset-password` at all. This is the mobile analogue of the web's
`AUTH_ONLY_PATHS` problem, and Settings solves it the same way the web card
does — by calling the actions directly rather than linking to the page.
`ChangePasswordCard` runs the whole thing in place across three phases
(`idle → code → password`), calling the same `requestPasswordReset`,
`verifyPasswordReset` and `updatePassword` the `(auth)` screens call, so the two
paths cannot drift. There is deliberately **no success screen**: `updatePassword`
signs out, which flips the root guard and unmounts Settings with the rest of the
signed-in area, so the user simply arrives at sign-in — hence the warning line
shown _before_ they submit, and no `router` call anywhere in that file.

**Which format an auth email takes is decided by a redirect sentinel the app
sends.** One Supabase project serves both clients and there is one template per
email type, so the template itself has to choose between the web's PKCE link and
mobile's code — and the only thing it can choose from is what the client passed.
`otpRedirectSentinel` in `mobile/src/lib/env.ts` is that discriminator. Both the
Confirm signup and Reset password templates branch on an exact match:

```
{{ if eq .RedirectTo "https://nexona-nine.vercel.app/auth/app" }} code {{ else }} link {{ end }}
```

Three things about it are load-bearing, and the first was learned the hard way:

- **It must be sent, not omitted.** An earlier attempt branched on
  `{{ if .RedirectTo }}`, expecting the variable to be empty because the app
  passed no redirect. It is not — GoTrue substitutes the Site URL when a client
  sends nothing, so the link branch always ran and mobile users received a link
  they could not use. Testing for absence cannot work.
- **Every path that triggers an auth email must carry it.** That is all three of
  `signUp`, `resendSignUp` and `requestPasswordReset` in `lib/auth-context.tsx`.
  Missing one silently reverts that path to a link while the user sits on a code
  screen. `resendSignUp` is new here, wrapping
  `supabase.auth.resend({ type: 'signup' })` — it needs only the address, not the
  password, which is what makes a resend possible from `/verify` at all.
- **It must match the template byte for byte**, trailing slash included, because
  the template compares with `eq`.

Pinned rather than derived from `apiBaseUrl`, for the same reason `webBaseUrl` is:
`apiBaseUrl` points at a LAN dev server during development, and a value that
varies per environment could never match a fixed string in a template. Nothing
ever navigates to it — the mobile branch renders no link at all — so it is a
discriminator, not a destination. See the doc block in `env.ts` for the mechanics
and Known Limitations for the drift risk.

**Deletion lives in `mobile/src/lib/account.ts`, not in `AuthContext`.** Every
method on that context maps to `supabase.auth.*`; this is a Postgres RPC, and
`lib/analyses.ts` is the established home for talking to the database directly.
The web made the same call — its deletion is in `delete-account-action.ts`, not
`auth-actions.ts`. `supabase.rpc('delete_account')` is called **with no
arguments**, mirroring the web action step for step and reusing its error copy
verbatim; **no new API route was added and no RLS policy was changed**, because
the function is granted to `authenticated` and needs no secret. Confirmation is
the same inline type-`DELETE` gate as the web's, rather than a native `Alert`.

**The legal links use a new pinned `webBaseUrl` in `mobile/src/lib/env.ts`,
deliberately not `apiBaseUrl`.** `apiBaseUrl` is pointed at a LAN `next dev`
server during development, and the Privacy Policy and Terms a user — or an App
Review reviewer — opens must be the published pages in every build. They render
through the existing `ExternalLink`, so no URL scheme or deep-link handling was
added.

**Persistence** — every completed analysis is written to `resume_analyses`,
scoped to its owner by Row Level Security. The uploaded file itself is never
stored. Its extracted text **is** now retained (`resume_text`, added for the
Resume Optimizer) — a deliberate reversal of this table's original design,
which discarded it after analysis. The column is nullable and forward-only:
analyses created before this shipped have no `resume_text` and are simply
absent from the Optimizer's, ATS Check's, Cover Letter Generator's, Career
Insights', and Interview Prep's pickers, not treated as broken.

ATS audits, cover letters, career insights, and interview preparation are each
written to their own separate table (`ats_audits`, `cover_letters`,
`career_insights`, `interview_preps`) rather than onto the analysis row. That
is a security choice, not a modelling one: updating the analysis row would
require an UPDATE policy on `resume_analyses`, and RLS policies are per-row,
not per-column — granting it would let a client rewrite scores, summary, and
`resume_text` too. All five tables stay insert-and-read only. None of the four
are merged into one table either, despite `ats_audits`, `career_insights`, and
`interview_preps` sharing an identical column shape: each of those is one jsonb
document every client reads the same way, but a cover letter's two real inputs
(job title, job description) and one output (the letter) are naturally their
own columns, and a shared table would leave half its columns null depending on
which kind a row was. The three identically-shaped tables stay separate from
each other too — see Database's "derived-document table shape" for why
(versioning, not columns).

## Authentication Flow

Exactly as it behaves today.

**Routes.** `/` (public landing) · `/sign-in` · `/get-started` (sign up) ·
`/forgot-password` · `/reset-password` · `/auth/callback` · `/dashboard`.

**Middleware** (`src/middleware.ts` → `src/lib/supabase/middleware.ts`) is
registered and executes. It runs on a **deliberately narrow matcher** rather
than on every non-static request:

```
/dashboard/:path*  ·  /sign-in  ·  /get-started  ·  /forgot-password  ·  /reset-password
```

`/`, `/terms` and `/privacy` are excluded because they are statically
prerendered and render nothing user-specific — an authenticated visitor to `/`
sees the same landing page as anyone else, so the session is never consulted
there, and paying for a `getUser()` round-trip on the highest-traffic public
route buys nothing. `/auth/callback` is excluded because it performs its own
PKCE code exchange with its own Supabase client; a `getUser()` ahead of that
exchange does no useful work on a request that has no session yet.

On every matched request it calls `supabase.auth.getUser()` — which revalidates
the token against the Auth server and writes rotated cookies onto the response
— then applies two rules:

- `PROTECTED_PREFIXES = ["/dashboard"]` — no session → redirect to
  `/sign-in?next=<path>`.
- `AUTH_ONLY_PATHS = ["/sign-in", "/get-started", "/forgot-password"]` —
  has session → redirect to `/dashboard`.

`/` is deliberately **not** in either list: it is always the public landing
page regardless of session state. An authenticated user visiting `/` sees the
landing page, not a redirect. This was tried and explicitly reverted.

`/reset-password` **is** matched by the matcher but is deliberately **not** in
`AUTH_ONLY_PATHS`: a user arriving from a recovery email _is_ signed in, so
listing it would make the reset flow impossible to complete. It stays matched so
the recovery session's cookies keep rotating while the user types a new
password. That page guards itself instead — it calls `getUser()` and redirects
to `/forgot-password` when there is no session.

**A signed-in user landing on an auth-only page keeps their destination.**
`signedInDestination` (`src/lib/supabase/middleware.ts`) reads the `next` the
link was carrying and sends them there rather than always to Overview, so a deep
link followed while already signed in still arrives where it pointed. It runs
`next` through the same `safeRedirectPath` guard the sign-in action uses, so it
cannot become an open redirect, and a `next` pointing back at an auth-only page
falls back to `/dashboard` — routing someone through the sign-in page to reach
the sign-in page is never what they meant.

**Flows.**

- _Sign up_ → `signUp` action → Supabase sends confirmation email → form swaps
  to a "check your email" panel (no redirect — the account is unusable until
  confirmed) → user clicks link → `/auth/callback` exchanges the code for a
  session → `/dashboard`. The panel's "Resend confirmation email" calls
  `resendSignUp` for the same address, gated by the resend countdown.
- _Sign in_ → `signIn` action → `redirect(safeRedirectPath(next))`, which
  defaults to `/dashboard`.
- _Google (sign in or sign up)_ → `signInWithGoogle(next)` → Supabase authorize
  → Google → Supabase → `/auth/callback?next=…&provider=google` →
  `exchangeCodeForSession` → `next`. Cancel → `/sign-in?notice=oauth-cancelled`.
- _Forgot password_ → always shows the same success panel whether or not the
  address exists → emailed link → `/auth/callback` → `/reset-password`.
- _Reset password_ → `updateUser({ password })` → `signOut()` → redirect to
  `/sign-in?notice=reset-success`.
- _Sign out_ → `signOut()` → redirect to `/`.

**Security properties.** `getUser()` is used for every auth decision, never
`getSession()` (which trusts the cookie unverified). Sign-in errors are
deliberately identical for unknown-email and wrong-password to prevent user
enumeration. `safeRedirectPath` (`src/lib/auth-redirect.ts`) rejects
cross-origin and protocol-relative `next` values. Server Actions carry Next's
built-in Origin-header CSRF check. `/dashboard` is guarded **twice** — the
middleware plus a `getUser()` check in `dashboard/layout.tsx` — and both layers
are live. The middleware answers first, so a signed-out deep link is redirected
before the layout renders; the layout check remains as the backstop that holds
even if a route ever falls outside the matcher.

**Security headers** are set in `next.config.ts`'s `headers()` for `/(.*)`, so
they reach every response including redirects and API routes:
`Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`,
`Referrer-Policy`, `Permissions-Policy`. They are deliberately **not** in the
middleware — its matcher excludes `/`, `/terms` and `/privacy`, the pages that
most need clickjacking and referrer protection.

Two things about the CSP are deliberate and easy to "tighten" wrongly:

- **`script-src` carries `'unsafe-inline'`, and removing it breaks the whole
  app.** Next.js streams the RSC payload as inline `self.__next_f.push(...)`
  scripts — 20 on the landing page — so without it every page renders and
  never hydrates. The strict alternative is a per-request nonce, which was
  considered and rejected: nonces are per-request, so `/`, `/terms` and
  `/privacy` would lose static prerendering, and the middleware matcher would
  have to widen to every route. What the policy still buys is that no script
  may load from an external origin, the app cannot be framed, forms cannot
  post off-origin, and `<base>` cannot be hijacked. What it does not buy is
  protection from injected inline script — so the repo-wide absence of
  `dangerouslySetInnerHTML`/`innerHTML` has to stay true for this to hold.
- **`connect-src` is `'self'` only.** The browser never calls Supabase or
  Gemini directly — `src/lib/supabase/client.ts` has no callers at all. Wiring
  that browser client up for a client-side read means adding the Supabase URL
  here, or those calls fail a CSP check.

`'unsafe-eval'` and `ws:` are added **only** when
`process.env.NODE_ENV === "development"`, for Fast Refresh; both are verified
absent from production responses.
