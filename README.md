# Caranthir

**Sign off with evidence.**

Caranthir is an offline-first robotics commissioning, acceptance-testing and deployment-evidence platform. A robotics integrator creates a site record, sets acceptance targets, runs 40 field checks, records measured mission runs, tracks issues and configuration changes, captures the customer signature and exports a signed handover report. Caranthir is not a robot controller or a robot operating system: diagnostics only proposes fixes, a person approves every change, and the simulator is the only place a proposed fix can be applied.

**Production site:** https://caranthir.vercel.app/

The public marketing site and the product workspace live on the same page (`#/projects` is the landing page with the live dashboard embedded in the product-demo section). The browser application itself needs no account and stores projects in this browser's `localStorage`; the JSON backup is the portable copy. Only the public site's demo-request form and first-party analytics use the backend.

## What the product does

- **Projects** - one record per site deployment: customer, site, robot model, serial number, commissioning date and engineer.
- **Commissioning checklist** - 40 checks in 7 groups (Site survey, Network and Wi-Fi, Map and zones, Safety, Docking and charging, Mission tests, Handover training). Pass / Fail / N/A with a note and optional photo. Filters All / To do / Failed, search by code, title or note, and **Next unchecked check**.
- **Acceptance targets and measured test runs** - set target cycle time, minimum success rate, maximum interventions per hour and minimum runs before testing. The **Run tests** tab records every mission (stopwatch or manual seconds, +1 intervention counter, pass/fail, note, photo).
- **Results** - runs, mean and median cycle time, success rate, interventions per hour and PASS / FAIL / NOT READY per target with exact decimal comparisons. Small samples show a caution and block a PASS sign-off until the success-rate confidence lower bound reaches the target.
- **Diagnostics and rule engine** - snapshots are matched by `rules.json` to one proposed fix from an allowlist (`raise_wifi_handoff`, `lower_zone_speed`, `widen_obstacle_buffer`, `trim_map_zone`, `pause_and_resume_mission`, `rollback_to_last_verified_build`, `escalate_to_vendor` fallback). Values outside a range are refused and escalated, never clamped. Every approve or reject is recorded.
- **Audit trail** - snapshot, approval, rejection and simulated-apply entries are chained with SHA-256 hashes. A changed entry shows **CHAIN BROKEN**.
- **Robot simulator** - a canvas warehouse with a simulated robot, injected faults and a full demo scenario. **SIMULATED APPLY** changes only the simulator value and is recorded as simulated. No robot is contacted.
- **Issues log** - failed checks open linked issues with owner, severity, target date, overdue flag, resolution notes and photos. Resolving a check or moving it to pass resolves the linked issue. Undo is offered for resolve, reopen and delete.
- **Settings record and safety mapping** - speed, safety field sizes, map, firmware and Wi-Fi with who / when / why history. Safety checks are tagged ISO 3691-4 and/or ANSI R15.08.
- **Customer sign-off** - customer name, typed name, drawn signature, date, note and accepted open issues. Critical open issues must be resolved first. Sign-off freezes tests, targets, snapshots and settings, assigns a record ID and computes a SHA-256 hash of the full record. Earlier sign-offs are kept in history.
- **Export and verification** - multi-page A4 PDF handover report, checklist and issues CSV, JSON project backup, signed digest download and verification (VALID / CHANGED), and **Back up all**. PDF, CSV and JSON export work offline from the bundled jsPDF 2.5.1 library.
- **Workspace extras** - activity timeline, duplicate project, search and sort, copy summary text, backup-due reminders, storage usage card and old-record compatibility (`robotops.handover.v1` storage key and `robotops-handover-*` backup formats stay unchanged).
- **Built-in demo** - "Load demo project" fills a realistic signed example (Northwind Furniture, Despatch Hall B, Leeds).
- **Offline** - a service worker caches the app shell, the bundled PDF library and the screenshots. It never caches `/api/` responses, `/admin`, or Vercel analytics calls.

## Public site

The landing page (`index.html`, rendered by `js/app.js`) uses a deep navy, charcoal and white palette with amber accents and self-hosted Inter. Structure:

1. Hero with the headline "Robotics Deployment. Tested. Documented. Signed Off.", supporting line, **Request a Demonstration** and **Explore the Platform** CTAs, JSON-backup import and a real dashboard screenshot.
2. The problem with fragmented robotics commissioning.
3. How Caranthir works (5 steps).
4. Product demonstration: the live dashboard embedded in the page, with clearly marked sample data and four things to try.
5. Acceptance testing workflow.
6. Performance and intervention tracking.
7. Issue and configuration history.
8. Evidence and customer handover (with a Pilot Kit download).
9. Who Caranthir is designed for, what it is not, and the name story.
10. FAQ.
11. Request a demonstration form.
12. Footer.

Copy exists in six languages (`en`, `zh`, `ja`, `ko`, `de`, `es`) with identical key sets in `js/i18n/*.js`. The same packs translate the workspace chrome: the tab row, project band, status labels, panel headings, main buttons and sign-off/export labels. Checklist item text, rule text, modals, toasts and downloaded files keep English wording. Real screenshots in `assets/img/screens/` and the Open Graph cover `assets/img/og-cover.jpg` are captured from the running app. SEO: title, description, canonical URL, Open Graph and Twitter tags, JSON-LD graph (Organization, WebSite, SoftwareApplication, FAQPage), `robots.txt` and `sitemap.xml`. No customer names, logos, testimonials, certifications or performance figures are invented.

## Lead capture, analytics and admin

All public-site growth code is first-party and cookie-free.

- **Demo-request form** (`#demo-request-form`, handled by `js/growth.js`) collects name, business email, company, job title, company website (optional), number of robotics deployments, types of robotics systems deployed, main commissioning challenge, explicit consent, a hidden honeypot field and a minimum fill time. It validates in the browser, posts JSON to `POST /api/demo-request`, shows field errors or a success panel with a reference such as `CR-AB12CD`, and never fakes success. A lead is never stored in browser storage.
- **Backend** (`api/*.js` on Vercel and in `server.cjs`, shared code in `api/_lib/`, which Vercel does not serve as public files): validates and normalises input, checks same-origin, applies an 8-per-IP-per-day rate limit (hashed IP, daily salt), stores each lead as a private JSON object under `leads/YYYY-MM/` and returns a reference. On Vercel the store is the private Vercel Blob store (`caranthir-leads`, `BLOB_READ_WRITE_TOKEN`); locally it falls back to `CARANTHIR_DATA_DIR` or `.local-data/`.
- **Email notification** (optional): if `RESEND_API_KEY`, `LEAD_NOTIFY_TO` and `LEAD_NOTIFY_FROM` are set, a notification is sent through Resend and the lead records `notify: "sent"` or `"failed"`. These variables are not currently configured in Vercel; leads are stored in Blob and available in the private `/admin` inbox, but no email notification is sent.
- **Analytics** (`js/growth.js` + `POST /api/track`): page views, section engagement (IntersectionObserver, once per section per visit), CTA clicks by location, demo-request clicks and funnel events (open, submit, success, error), interactive-demo launches and workspace tab views, FAQ opens and Pilot Kit clicks. Batches are sent to the same-origin API and stored in the private Blob store under `events/YYYY-MM-DD/`.
- **Attribution**: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `gclid`/`msclkid`/`li_fat_id` and the external referrer classify each visit as `direct`, `organic`, `referral`, `paid`, `campaign`, `email` or `social`. First touch and last touch (30-day window) are kept in `localStorage` under `caranthir.attribution.v1`; the session id lives in `sessionStorage`. No cookies, no cross-site tracking, no fingerprinting.
- **Vercel Web Analytics**: `js/growth.js` adds the same-origin `window.va` bridge and injects the Vercel Web Analytics script on `*.vercel.app` hosts only, so local runs stay free of 404 console errors. The privacy notice discloses this aggregate page-view analytics.
- **Admin inbox** (`/admin`, `admin.html`, `js/admin.js`): token gate (token kept in `sessionStorage` only, sent as `Authorization: Bearer`), leads list with KPIs, filters, search, status and internal note updates (`PATCH /api/leads`), CSV and JSON download (formula-injection guarded), and an analytics tab with 7/30/90-day ranges: totals, funnel, channels, campaigns, referrers, daily, CTA clicks, demo tabs, section engagement and raw event counts. Empty, loading and error states are included. The page is `noindex, nofollow`.

### Environment variables (Vercel project `caranthir-handover-pack`)

| Name | Required | Purpose |
| --- | --- | --- |
| `BLOB_READ_WRITE_TOKEN` | Yes on Vercel | Private Vercel Blob store for leads, analytics events and rate-limit markers. Added automatically when the store is connected. |
| `CARANTHIR_ADMIN_TOKEN` | Yes | Bearer token for `/admin` and the admin APIs. Long random value. Never commit it. |
| `RESEND_API_KEY` | No | Resend API key for new-lead email notifications. |
| `LEAD_NOTIFY_TO` | No | Recipient address for new-lead email. |
| `LEAD_NOTIFY_FROM` | No | Verified sender address for new-lead email. |
| `CARANTHIR_DATA_DIR` | Local only | Folder for the local file store in `server.cjs` (default `.local-data`, git-ignored). |

API summary:

| Route | Auth | Notes |
| --- | --- | --- |
| `POST /api/demo-request` | Public, same-origin, rate limited | Body: `name`, `email`, `company`, `jobTitle`, `website`, `deployments` (`0`, `1-5`, `6-20`, `21-100`, `100+`), `robotTypes` (`amr`, `agv`, `arm`, `asrs`, `mobile_manipulation`, `other`), `challenge` (10-2000), `consent: true`, `companyFax` (must be empty), `elapsedMs` (800-86400000), `attribution`, `page`. Returns 201 `{ok, id, reference, receivedAt}`. |
| `POST /api/track` | Public, same-origin, rate limited | Body: `{sid, path, attribution, events:[{n, p, ts}]}` (max 25 events, known event names only). Returns 202. |
| `GET /api/leads` | Bearer token | Optional `?status=new|contacted|qualified|archived`. Returns all leads. |
| `PATCH /api/leads` | Bearer token | Body: `{id, status, note?}`. Appends to `history`. |
| `GET /api/analytics?days=7|30|90` | Bearer token | Aggregated totals, funnel, channels, campaigns, referrers, daily, events, CTA and sections. |
| `GET /api/health` | Public | `{ok, service, storage: "blob"|"file", email: "configured"|"not_configured"}`. |

## Run it locally

There is no build step for the site.

```sh
npm install                       # @vercel/blob for the functions, dev tools for the tests
CARANTHIR_ADMIN_TOKEN="$(cat /tmp/caranthir-admin-token)" CARANTHIR_DATA_DIR=.local-data node server.cjs
```

Open `http://localhost:3000/`. The public site works without a server too (double-click `index.html` or use `python3 -m http.server 8000`); without a backend the demo-request form shows a network error and no lead is stored.

`server.cjs` serves static files with security headers (CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), blocks private paths (`/lib`, `/api` is routed, `/.local-data`, `/vercel.json`, `/tests`, `README.md`, `AUDIT.md`, …), maps `/admin` to `admin.html`, and routes `/api/*` to `api/_lib/handlers.js`.

## Tests

GitHub Actions runs the full quality suite on pushes and pull requests to `main` (`.github/workflows/quality.yml`). The latest successful run completed all syntax checks and test suites: 11 rule checks, 18 acceptance audits, 8 browser fixes, 72 end-to-end checks, 10 lead API checks and 13 growth/browser checks. `npm audit --audit-level=moderate` reported zero vulnerabilities in the latest audit.

```sh
node tests/rules.test.cjs        # 11 checks: rule engine, names, i18n key parity (879 keys x 6 languages)
node tests/leads-e2e.cjs         # 10 checks: lead/track/analytics API, validation, rate limit, headers (server on port 3100)
BASE_URL=http://127.0.0.1:3000/ node tests/fixes-e2e.cjs   # 8 browser checks: names, tabs, PDF, backups, old records
BASE_URL=http://127.0.0.1:3000/ node .local-tests/e2e.cjs  # 72-step browser regression suite
node tests/growth-e2e.cjs        # 13 browser checks: SEO, attribution, lead capture, admin and analytics
node qa/caranthir_audit.cjs      # 18 checks: measured results, sign-off, digest and import audit
npm audit --audit-level=moderate  # dependency vulnerability audit (0 reported in the latest check)
```

The browser tests need Playwright and Chromium (`npx playwright install chromium`) and read `BASE_URL` (default `http://127.0.0.1:8000/`). Start `server.cjs` first for `test:fixes` and `test:e2e`; the lead and growth tests start isolated servers themselves. The lead and growth tests generate an ephemeral admin token per run (or accept `CARANTHIR_TEST_ADMIN_TOKEN`) and start their own server with a temporary data folder and file storage.

## Deploy

The public canonical URL is **https://caranthir.vercel.app/**. The older `caranthir-handover-pack.vercel.app` alias redirects through Vercel's share/SSO layer and should not be used for canonical links or search indexing.

- **Vercel (production):** project `caranthir-handover-pack`, Git-linked to `main` of this repository, framework preset Other, no build command, `api/*.js` deployed as Node functions, install command limited to production dependencies (`vercel.json`). `.vercelignore` keeps tests, local data, `server.cjs`, docs and dev files out of the deployment. `vercel.json` adds the security headers and `no-store` on `/api/*`. CLI deploy: `npx vercel deploy --prod` with a local `.vercel/project.json` that points at `caranthir-handover-pack` (never commit tokens).
- **Railway:** a secondary service named `caranthir` is live at `caranthir.up.railway.app` and runs `server.cjs`. It currently reports `storage=file`, has no persistent volume and has no `CARANTHIR_ADMIN_TOKEN` configured, so it is **not** a reliable lead-capture/admin backend. Use the Vercel canonical site for public demo requests and lead management; Vercel reports `storage=blob` and protects `/api/leads` with authentication.
- **GitHub Pages:** an older static fallback remains configured in the repository; it does not provide the `/api` functions and is not the primary production host.
- **Vercel Blob:** the private store `caranthir-leads` is connected to the project (`BLOB_READ_WRITE_TOKEN`). The store is private, not public: files are read through the SDK only.

## Data, privacy and security limits

- Projects live in the browser under `robotops.handover.v1` (the old key stays so existing records load). JSON backups include notes, photos and signatures. Clearing site data loses projects that were not exported.
- Lead and analytics data are stored server-side in the private Blob store and are reachable only with the admin token or the Vercel dashboard. Lead submissions are rate limited per hashed IP per day; analytics batches per hashed IP per hour. Request bodies are capped (32 KB) and must be `application/json`; cross-origin browser writes are refused.
- The admin token is a shared bearer secret. It is stored in `sessionStorage` for the tab, not in cookies or `localStorage`. Anyone with the token has full read and update access to leads; rotate it if it leaks.
- A public lead form can receive spam. Measures in place: honeypot field, minimum fill time, validation, size limits, same-origin check, rate limit. A CAPTCHA or email verification would need an external service and is not implemented.
- Analytics are first-party estimates: unique visitors are distinct session identifiers (cleared when the tab closes), not people. No bot filtering beyond classifying requests in debug data is applied to the event totals.
- Vercel Web Analytics is enabled on the Vercel project; `js/growth.js` injects the script from `/_vercel/insights/script.js` on `*.vercel.app` hosts only. If Vercel changes that path, custom `window.va` events would still queue through the stub, but the page-view script would need the new path.
- The record hash and audit chain are tamper-evident for accidental edits only. Anyone who controls the device and the code can recompute them. The drawn signature and typed names are not verified identities. The exported PDF is a normal PDF, not a certificate-based e-signature.
- `localStorage` is about 5 MB; the app rolls back failed photo saves and warns. The PDF covers Latin text only.
- The public dashboard embedded in the landing page is the same local workspace as the app: its data stays in the visitor's browser and is never sent to the server.

## Files

```
index.html              app shell, SEO head, JSON-LD, top bar, footer, script tags
marketing.css           public site, dashboard and workspace palette
styles.css              base field-workspace styles
diagnostics.css         diagnostics, simulator and audit styles
admin.html, admin.css, js/admin.js   private lead inbox and analytics page
privacy.html            privacy notice for the demo-request form and analytics
js/app.js               routing, public site rendering, workspace panels, actions
js/growth.js            first-party attribution, event tracking, demo-request form
js/core.js              checklist, settings definitions, helpers, local jsPDF path (canonical window.Caranthir API with window.RobotIQ compatibility alias)
js/rules.js, rules.json rule engine and readable rule file
js/store.js             data model, saving, snapshots, audit chain, sign-off, demo project
js/pdf.js               PDF layout and export
js/sim.js               built-in robot simulator model (no hardware, no network)
js/demo-assets.js       embedded demo photos
js/vendor/jspdf.umd.min.js   jsPDF 2.5.1, bundled locally (MIT)
js/i18n.js, js/i18n/*.js     translation layer and six language packs (879 keys each)
api/                    Vercel functions: demo-request, leads, track, analytics, health
api/_lib/               shared server modules: http, auth, validate, store (Vercel Blob or file), notify, handlers
server.cjs              local/Node static + API server with security headers
vercel.json             Vercel config: functions, headers, no-store on /api
sw.js                   offline cache (caranthir-shell-v35)
manifest.webmanifest    installable app metadata
robots.txt, sitemap.xml SEO files for https://caranthir.vercel.app/
assets/                 icons, fonts, real screenshots, og-cover.jpg
pilot/                  pilot kit PDF and issue log CSV
tests/                  rules, leads API, growth browser tests, fixes browser tests
.local-tests/           full 72-step regression suite, production check and screenshot script
qa/                     independent audit and data-loop scripts
AUDIT.md                audit of the existing project before the transformation
CREDITS.md              fonts, photos, screenshots and library licences
```

## License

MIT. See [LICENSE](LICENSE). Inter is licensed under the SIL Open Font License (`assets/fonts/Inter-LICENSE.txt`); jsPDF is MIT (`js/vendor/jspdf.umd.min.js` header). Photos and screenshots are credited in [CREDITS.md](CREDITS.md).
