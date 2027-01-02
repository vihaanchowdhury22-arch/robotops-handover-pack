# Caranthir — project audit (2 January 2027)

Historical baseline audit. Sections 1–6 describe the earlier snapshot before the commercial build and are not a statement of the current production state.

## Current status (2 January 2027)

- The public canonical site is https://caranthir.vercel.app/. The former `caranthir-handover-pack.vercel.app` alias redirects through Vercel's share/SSO layer and is not the preferred canonical URL.
- The Vercel production project `caranthir-handover-pack` is Git-connected to `main`; the current deployment is READY and the public alias is `https://caranthir.vercel.app/`. The secondary Railway service `caranthir` is live at `https://caranthir.up.railway.app/`, but its API currently uses file storage, has no persistent volume and has no admin token configured; it must not be used for reliable lead capture or admin operations.
- Lead capture, analytics, the private admin inbox, SEO metadata, sitemap, robots file, security headers and private Blob storage are implemented on Vercel; the historical gaps below have since been addressed. Email notifications are not configured, so new leads appear in `/admin` but do not trigger email.
- Automated GitHub Actions quality checks now run on pushes and pull requests. The latest successful run passed 11 rule checks, 18 acceptance audits, 8 browser fixes, 72 end-to-end checks, 10 lead API checks and 13 growth/browser checks. The dependency audit reported zero vulnerabilities.
- The product still stores commissioning projects locally in each browser. The user must export JSON backups to move records between devices; no multi-user cloud workspace or role-based access system is currently implemented.

## 1. Framework and architecture

- **No framework, no build step.** The product is a static single-page app: `index.html` + `styles.css` + `diagnostics.css` + `marketing.css` + plain JavaScript in `js/`.
- **Modules:** `js/core.js` (checklist, settings, helpers), `js/store.js` (data model, save, audit chain, sign-off, demo data), `js/rules.js` + `rules.json` (readable rule engine), `js/sim.js` (built-in simulator), `js/pdf.js` (PDF layout), `js/app.js` (routes, screens, actions, rendering), `js/i18n.js` + six language packs (`en, de, es, zh, ja, ko`).
- **Routing:** hash routes (`#/projects`, `#/p/<id>/<tab>`). `#/projects` renders the public page and, below it, the dark workspace dashboard. A project opens ten tabs: checklist, runs, results, diagnostics, simulator, issues, settings, activity, sign-off, export.
- **Data:** all project data is kept in this browser's `localStorage` under `robotops.handover.v1` (key kept for old records). JSON backup files are the portable copy. Internal API name `window.RobotIQ` is kept for the same reason.
- **Offline:** `sw.js` service worker pre-caches the app shell and jsPDF; jsPDF 2.5.1 comes from cdnjs on first online load.
- **Tests:** `tests/rules.test.cjs` (Node, rule engine and brand checks), `tests/fixes-e2e.cjs` (Playwright), `.local-tests/e2e.cjs` (72-step Playwright regression), `qa/` Node/Python audit scripts. `server.cjs` is a small static server for local use and Railway.

## 2. Features that work

- Projects (create, edit, duplicate, delete, search, sort, backup-due flag).
- 40-point commissioning checklist in 7 groups with pass/fail/N/A, notes, photos, safety-standard tags (ISO 3691-4, ANSI R15.08), filters, search and next-unchecked jump.
- Measured mission runs: stopwatch, +1 intervention counter, targets (cycle time, success rate, interventions per hour, minimum runs), PASS / FAIL / NOT READY results with exact decimal comparison and a 95% Wilson small-sample gate.
- Issues log linked to failed checks, severity, owner, target date, overdue pill, resolve/reopen/delete with undo.
- Settings record with change history (who, when, why).
- Diagnostics: snapshot form, one readable rule per snapshot, allowlist and range checks without clamping, approve/reject, hash-chained audit trail with chain verification.
- Robot simulator (canvas, faults, demo scenario, SIMULATED APPLY) — simulator only, no robot connection.
- Customer sign-off with drawn signature, accepted open issues (critical issues blocked), freeze on sign-off, SHA-256 record hash, record ID, earlier sign-offs.
- Exports: multi-page PDF, JSON backup (single and all projects), checklist CSV, summary text, signed digest and verification, backup verification.
- Offline cache, demo project, six-language marketing copy, old-record compatibility.

## 3. Gaps found

- **No lead capture of any kind.** No form, no backend, no email notification. Everything was client-side.
- **No analytics.** No page-view, CTA, funnel or campaign tracking. A Vercel project (`caranthir-handover-pack`) already had Web Analytics enabled in its settings, but the page loaded no analytics script.
- **No SEO support files:** no sitemap, no robots.txt, no structured data, no Open Graph or canonical tags. One title and one description only.
- **Public page copy was a competitor-style layout from the earlier brand pass.** No pricing-free lead path, no privacy notice, no commercial sections (problem, workflow, audience, proof-of-product depth).
- **Deployment drift:** the repo's `.vercel/project.json` points at a legacy duplicate project (`attest-handover`, alias `caranthir-handover.vercel.app`), while the Git-connected project `caranthir-handover-pack` (alias `caranthir-handover-pack.vercel.app`) serves `main`. The Railway token is valid but the Railway account has no projects, so Railway is unused. GitHub Pages is described in the README.
- **No security headers.** `server.cjs` sends only `X-Content-Type-Options`. No CSP, frame, referrer or permissions policy.
- **No admin view** for leads or analytics; no storage bucket or database existed on the Vercel account.
- **Smaller issues fixed in this pass:** rules-file hint rendered as scattered flex items; mobile overflow in the guided-demo band; controls under 34 px tall in the footer and dashboard; duplicate `data-action` on the "Back up all" button.
- **Known product limits (by design, not new):** single-device `localStorage` record (about 5 MB), no accounts or roles, hash-based tamper evidence only (not identity), Latin-only built-in PDF fonts, local audit chain not an external log.

## 4. Branding

- Name: **Caranthir**; wordmark CARANTHIR; tagline "Sign off with evidence."
- Logo: three-stone keystone mark (`design/logos/caranthir-*.svg`, `assets/favicon.svg`, inline SVG in the header, footer, sidebar).
- Palette in the working tree at audit time: parchment / deep pine / copper / emerald (Inter font). This build moves to the requested dark navy, charcoal and white industrial palette.
- Old brand strings `RobotIQ` (except the internal `window.RobotIQ` API) and `RobotOps` / `attest` are rejected by `tests/rules.test.cjs` in app files.

## 5. Production setup found

| Item | State at audit |
| --- | --- |
| GitHub repo | `vihaanchowdhury22-arch/robotops-handover-pack` (public), branch `main` |
| Vercel project | `caranthir-handover-pack` (id known to the tooling), Hobby plan, Git-connected to `main`, Web Analytics enabled, no env vars, no storage, aliases `caranthir-handover-pack.vercel.app` + legacy `attest-handover-pack.vercel.app` |
| Duplicate Vercel project | `caranthir` (legacy `attest-handover`), aliases `caranthir-handover.vercel.app`, `attest-handover.vercel.app` |
| Railway | Token valid, account has no projects; `railway.json` / `nixpacks.toml` present but unused |
| GitHub Pages | Live URL described in README; not checked for this build |
| Mail | No usable mail provider credential in the environment; `MAIL` is not an address, URL or key |

## 6. Security, data and reliability limits

- Project data never leaves the browser today. Losing browser data loses projects unless a JSON backup exists.
- Sign-off hash proves the record was not changed after signing; it does not prove who signed.
- The simulator and rule engine never contact a robot.
- No server-side code existed before this pass, so there was no attack surface for leads or analytics and no server-side rate limiting.
- The new lead and analytics endpoints add a serverless API on Vercel with a private Blob store, strict validation, payload size limits, honeypot, timing check, rate limits, an admin token and no PII in logs. Remaining limits are listed in the final report.
