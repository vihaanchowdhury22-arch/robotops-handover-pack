# Caranthir

**Sign off with evidence.**

Caranthir is an offline browser tool. An integrator runs acceptance tests on a mobile robot install, records the evidence, and exports a signed handover report the customer can trust. Diagnostics only recommends fixes. A person approves every change. Caranthir never sends robot commands or changes settings. The simulator stays the only test rig.

**Live app:** https://vihaanchowdhury22-arch.github.io/robotops-handover-pack/ (GitHub Pages, served from `main`; see [Deploy](#deploy))

No account, no server, no database and no API keys. Everything runs as static files in the browser. Projects are stored in this browser's `localStorage`, and the JSON backup is the portable copy.

## What it does

- **Projects** - one record per site deployment: customer, site, robot model, serial number, commissioning date and engineer.
- **Commissioning checklist** - 40 checks in 7 groups: Site survey, Network and Wi-Fi, Map and zones, Safety, Docking and charging, Mission tests, Handover training. Each check gets Pass / Fail / N/A, a note and an optional photo from the camera or file picker. Use the **All / To do / Failed** filter in the checklist summary to show only the checks that still need a result or only the failed ones. The search box under the filter finds checks by code, title or note text, and works together with the filter. The **Next unchecked check** button jumps to the first check that still has no result, clears any active filter or search, and shows the next code (for example S1.2) until every check has a result.
- **Issues log** - add an issue (title, severity, owner, status, optional target date, description, resolution note, photo). An open issue past its target date gets an **Overdue** pill, and the issues summary shows how many issues are overdue. The PDF issues log and the CSV export also show the target date. Marking a check as Fail opens a linked issue with the check's note and photo. Marking that check Pass or N/A resolves the linked issue. Failing it again reopens the same issue. Use the **All / Open / Resolved** filter, the **severity chips** and the search box to find issues by title, owner, reference or note. Mark resolved, Reopen and Delete each show an **Undo** button in the message, so a wrong tap can be reversed.
- **Settings record** - max speed, three safety field sizes, map version, firmware version, Wi-Fi SSID and channel. Every record or change stores who changed it, the date, the reason and a change history.
- **Safety standard mapping** - safety-related checks are tagged with **ISO 3691-4** or **ANSI R15.08** (or both). The tag is shown next to the check in the checklist, in the issues log link, and in the PDF.
- **Acceptance targets and measured test runs** - set per-project acceptance targets before tests: target cycle time in seconds per mission, minimum success rate (%), maximum human interventions per hour, and minimum number of mission runs. The **Run tests** tab has a large timer (start, stop, reset), manual entry in seconds, a thumb-friendly **+1** intervention counter, pass/fail run result, a note and an optional photo. Each run stores the mission name, target seconds, actual seconds, result, intervention count and a saved timestamp. Runs can be edited or deleted until sign-off. Actual time must be more than 0 seconds and at most 86,400 seconds; runs with missing, zero, negative or out-of-range time are rejected on entry and dropped by imports. A project holds up to 500 test runs; an import with more than 500 run entries is refused instead of being silently cut.
- **Results** - the **Results** tab computes the number of runs, mean and median actual cycle time against the target, success rate, interventions per hour (interventions divided by total run time), and a large overall **PASS**, **FAIL** or **NOT READY** badge. It shows PASS, FAIL or NOT READY for each acceptance target and clear error states when a target is missing. The same numbers are in the PDF and the CSV export. PASS/FAIL decisions compare measured values with exact decimal arithmetic before rounding for display. If there are fewer runs than the minimum, the overall result is **NOT READY**, not FAIL. When the overall result is PASS on the point estimate but the success rate's 95% Wilson lower confidence bound is below the target, the Results tab, Sign-off tab and PDF show a small-sample caution, and sign-off with PASS is blocked until more runs raise the lower bound to the target. A FAIL or NOT READY result can still be signed with the confirmation checkbox.
- **Diagnostics and rule engine** - the **Diagnostics** tab has a snapshot form (mission, map zone, speed setting, obstacle buffer, Wi-Fi handoff threshold, handoffs in the last 10 minutes, battery, charger state, error codes, engineer note, optional photo and linked test run) and a snapshot JSON import. Every snapshot is matched by one readable rules file, `rules.json`, to exactly one proposed fix from the allowlist: `raise_wifi_handoff` (-80 to -60 dBm), `lower_zone_speed` (50 to 98% of current), `widen_obstacle_buffer` (5 to 50 cm), `trim_map_zone` (zone name), `pause_and_resume_mission`, `rollback_to_last_verified_build`, or `escalate_to_vendor` as the fallback. Each rule stores its condition, fix, proposed value, confidence (low, medium, high) and a one-sentence reason. If a proposed value is outside its range, or no rule matches, the result is **escalate_to_vendor** with the reason. The app never clamps a value. Each snapshot card shows the cause, proposed fix, current value, proposed value and reason, with **Approve** and **Reject** buttons. Approval records the approver name and the time. The app is recommendation only: it never sends a command to a robot and has no network code for robots.
- **Audit trail** - every snapshot, approval, rejection and simulated apply adds an audit entry with the time, actor, action and a SHA-256 hash chained to the previous entry. A changed or removed entry breaks the chain, and the Diagnostics tab shows **CHAIN BROKEN** with the entry number. **Verify audit chain** rechecks it on demand.
- **Robot simulator** - the **Simulator** tab draws a top-down warehouse on a canvas (4 aisles, 2 charging docks, 1 drop zone) with a simulated robot that has a position, zone, speed, battery, Wi-Fi strength, Wi-Fi handoff threshold, obstacle buffer and state (idle, moving, waiting, charging, faulted). A 10 fps tick loop with a 1x to 20x speed multiplier emits the mission events (mission_started, zone_entered, wifi_handoff, low_wifi, obstacle_detected, intervention_needed, intervention_logged, docked, battery_low, mission_completed, mission_failed). Fault buttons inject `wifi_dead_zone`, `blocked_aisle`, `slow_zone`, `stuck_charging`, `map_mismatch` and `low_battery`. Each simulated mission is saved as a measured test run against the target cycle time, with a **Log intervention** button; **Reset** clears the simulator state and keeps the recorded runs. When a fault stalls the robot, the simulator creates a diagnostic snapshot and the rule engine proposes a fix. **Approve** a snapshot, then press the black-and-yellow **SIMULATED APPLY** button that appears only inside the Simulator. It changes the simulator parameter, writes an audit entry that says simulated, and the mission resumes or fails accordingly. No robot is contacted.
- **Demo scenario** - **Run demo scenario** in the Simulator plays the full story in order with a visible caption: a clean run passes, the Wi-Fi dead zone stalls the next run and the rule proposes raising the handoff threshold to -62 dBm (inside the -80 to -60 dBm range), a boundary snapshot proposes -52 dBm and is refused and escalated to vendor without clamping, the Wi-Fi fix is approved, **SIMULATED APPLY** changes the simulator threshold, and a rerun with the dead zone still injected passes. Set the acceptance targets first: the demo needs a target cycle time.
- **Customer sign-off** - customer name, typed name, drawn signature on a canvas, date, a note and a list of open issues the customer accepts. Critical open issues cannot be accepted: they must be resolved first. If the measured result is FAIL or NOT READY, sign-off also needs an explicit confirmation checkbox, and the signed card, project list, top status chip, PDF and record store keep that outcome (for example, card heading Signed with targets not met or top chip Signed - results not ready). On sign-off the record is frozen: test runs, targets, diagnostic snapshots and the simulator are locked, and the app computes a **SHA-256** hash over the canonical JSON of the full record (including snapshots and the audit trail) and assigns a **record ID**. Both are shown on the Sign-off tab and on the PDF cover and sign-off page. Any later edit marks the signature and hash out of date until it is signed again. Each earlier sign-off that was replaced or cleared is kept in an **Earlier sign-offs** history on the Sign-off tab and in the PDF, with the name, date, signature image and accepted issues from that time.
- **Verify backup file** - **Verify backup file** on the Export tab reads a JSON backup and recomputes the SHA-256 hash of each signed project in the file. It shows **VALID** when the record matches the signed hash and **CHANGED** when the record was changed after sign-off. It also checks each audit chain link by link and shows **AUDIT CHAIN: VALID** or the broken entry.
- **Export** - a multi-page A4 PDF with a cover page (customer, site, robot model, serial number, engineer, date, record ID and hash), checklist results with standard tags, measured results with the targets and run table, diagnostics with snapshots and approved fixes (including refused values and SIMULATED APPLY status), the hash-chained audit trail with a CHAIN VALID or CHAIN BROKEN badge and the hash of each entry, issues, settings with change history, and the signature with accepted issues and the record hash. Also JSON backup export and import for the whole project (including acceptance targets and measured runs). The Export tab shows the date of the last JSON backup for that project, and says when the project changed after that backup. A **Browser storage** card on the Export tab shows how much of the roughly 5 MB local store is used and how much this project takes. The Export tab also has **Download signed digest** and **Verify signed digest**. A signed digest is a small JSON file with the record ID, SHA-256 hash and a short verification code (the first 16 hex digits of the hash, shown as four groups of four). The same code is shown on the signed card and on the PDF cover and sign-off page. The Export tab, verify dialog, signed card and PDF state that the code checks consistency with the record hash, not who created or signed the record. Verification compares every digest field and its verification code with the signed project on this device, and reports a match, a code that does not match the hash (with the code in the file shown beside the code from the hash), an altered digest, a changed record, a different record or a missing record. The digest is not a backup and not a cryptographic signature: anyone can recompute the code from the hash, so it proves consistency, not origin.
- **Back up all projects** - **Back up all** on the Projects screen downloads one JSON file with every project on this device. A project card shows a **Backup due** pill when the project has data or changes that are not in any JSON backup yet. Import that file on another device to restore all projects in one step. If a project in the file already exists on the device, the app asks before replacing it. For a single-project file, the app also offers **Import as a copy**, which adds the project under a new ID and leaves the existing project unchanged. You can still export or import one project at a time.
- **Duplicate project** - **Duplicate** on a project copies it (with a fresh ID) so a similar site can be started from an existing record. The copy keeps the checklist and settings but starts unsigned and unbacked up.
- **Search and sort projects** - a search box on the Projects screen filters project cards by customer, site, robot model, serial number or engineer. A sort control orders projects by newest first, by name or by status.
- **Export checklist CSV** - **Export checklist CSV** on the Export tab downloads the checklist, issues and settings as a CSV file for use in a spreadsheet.
- **Copy summary text** - **Copy summary text** on the Export tab copies a short plain-text status summary to the clipboard: project details, checklist counts, open issues (with target dates), settings count and sign-off state. Paste it into an email, chat or ticket. If the browser blocks the clipboard, the app shows the text in a box so you can copy it by hand.
- **Activity timeline** - the **Activity** tab shows a reverse-chronological record of changes to the project: checks marked, issues opened, resolved or updated, settings changed, sign-offs recorded or cleared, and JSON backups. Events are grouped by day and built from the saved data, so no extra storage is needed.

- **Offline and updates** - the app shows an **Offline** badge when there is no network, and a banner when a new version is ready to reload.
- **Built-in demo** - "Load demo project" fills in a realistic, signed example (Northwind Furniture, Despatch Hall B, Leeds) so the full flow can be shown in about 30 seconds.
- **Offline** - a service worker caches the app shell and the PDF library after the first load, so the app opens without a network connection.

The only external library is jsPDF 2.5.1, loaded from cdnjs.

## 30-second demo

1. Open the live app and tap **Load demo project**. The checklist opens at 100%: 38 pass, 1 fail, 1 N/A.
2. Tap the red **Safety** chip to jump to the failed check (S5.3). It has a note and a photo; the issue it raised is linked from the **Issues** tab (2).
3. Open **Issues**. The charging dock misalignment is accepted at sign-off; the resolved tape issue is kept for the record. Open the dock issue to show the fields.
4. Open **Settings** and expand **Change history** on Max speed to show 1.0 m/s to 1.2 m/s, with who changed it and why.
5. Open **Run tests** and **Results** to show the three measured demo runs, the 55.17 s mean cycle time and the PASS badge against the demo targets.
6. Open **Sign-off** to show the drawn signature, the record ID and SHA-256 hash, Daniel Whitmore's acceptance and the two accepted open issues. Then open **Export** and tap **Export Handover Report PDF**. The multi-page pack downloads.

To show the diagnostics and simulator story, create a new project, set the acceptance targets (for example 60 s, 90%, 8 per hour and 3 runs), open **Simulator**, choose 20x and tap **Run demo scenario**. The caption follows the six steps. At the end, open **Diagnostics** to show the two snapshots, the refused and escalated -52 dBm value and the valid audit chain, then **Export** the PDF to see the diagnostics and audit trail sections.

To show the guard rails, edit a check or setting, then return to Sign-off: the signature is now marked out of date and PDF export is locked until it is signed again.

## Real-user pilot kit

The printable kit for a 30-minute session is in `pilot/`:

- [Caranthir-Pilot-Kit-2027-01-04.pdf](pilot/Caranthir-Pilot-Kit-2027-01-04.pdf) - three pages: the five-step script, the one-page observer sheet and the issue log.
- [issue-log.csv](pilot/issue-log.csv) - an editable copy of the issue log.

The kit is for the facilitator and observer. The participant only sees the live app.

## Run it locally

There is no build step and nothing to install.

**Option A - open the file.** Double-click `index.html`, or drag it into a browser window. All screens, demo data, saving, PDF export and JSON backup work from `file://`. Offline caching through the service worker is skipped on `file://` because browsers only allow service workers on `http` or `https`.

**Option B - serve the folder.** From this folder run:

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000 in the browser. This also enables the service worker, so after one online load the app works offline.

On first use the browser needs internet access once to fetch jsPDF from cdnjs. After that it is cached by the service worker.

## Tests

The app needs nothing installed to run. The browser tests use Playwright and pdf-parse as dev dependencies only.

```sh
npm install
npx playwright install chromium
python3 -m http.server 8000
```

In a second terminal:

```sh
node tests/rules.test.cjs        # rule engine and name checks
node tests/fixes-e2e.cjs         # browser checks for the fixes and old records
node .local-tests/e2e.cjs        # full 72-step browser regression suite
```

The browser tests read `BASE_URL` (default `http://127.0.0.1:8000/`).

The independent audit and the Hugging Face data loop do not need a browser. They run the real `js/core.js`, `js/rules.js` and `js/store.js` through Node. The loop reads CSV/Parquet with pandas and pyarrow, so use a virtual environment:

```sh
node qa/caranthir_audit.cjs          # measured results, import, sign-off and hash audit
python3 -m venv .qa-venv
.qa-venv/bin/pip install pandas pyarrow
.qa-venv/bin/python qa/fetch_hf.py    # download the five HF datasets (six files) once
.qa-venv/bin/python qa/hf_loop.py --strict
```

## Deploy

### GitHub Pages (current hosting)

The live site is this repository's `main` branch served from the repository root at https://vihaanchowdhury22-arch.github.io/robotops-handover-pack/. GitHub Pages is enabled for `main`, folder `/ (root)`, and every push to `main` updates the site.

To recreate this setup on a fork or a new repository:

1. Push the files to `main` (the `.nojekyll` file at the root tells Pages to serve the files as they are).
2. In the repository, open **Settings -> Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, branch **main**, folder **/ (root)**, then save.
4. Pages publishes at `https://<user>.github.io/robotops-handover-pack/` after a minute or two.

No GitHub Actions workflow is needed. This app has no build step, so Pages serves the committed files directly.

### Netlify (optional free fallback)

Use this if GitHub Pages is blocked on a school network. Do not add a paid plan or enter payment details.

1. Download or clone this repository, or make a zip of the folder that contains `index.html`.
2. Go to https://app.netlify.com/drop and sign in with the free plan.
3. Drag the folder (or unzip it and drag the unzipped folder) onto the drop area. Netlify uploads the static files and gives a public HTTPS address.
4. Optionally open **Site configuration -> Change site name** to get a tidier address.
5. Leave **Build command** empty and set **Publish directory** to `.` if you later connect the repository through **Add new site -> Import an existing project**.

No environment variables are needed. There is nothing to set up on Netlify beyond the upload.

### Railway (optional free fallback)

Railway's static **Websites** are served from its CDN with no container and are free on the Free plan (unmetered static bandwidth and requests). Do not add a database, a dynamic service or a paid plan. Netlify Drop above is simpler if you only need a fallback.

1. Sign in at https://railway.com/new and choose **Website** (or **Deploy from GitHub repo** and pick the repository). If asked for a website type, choose **Static site**; if asked for an output or publish directory, use `.` (the repository root).
2. If you prefer the CLI, run `railway up --website` from this folder and answer the prompts. No build command is needed.
3. In the service, open **Settings -> Networking -> Generate Domain** to get a public `*.up.railway.app` address with HTTPS.
4. Every push to the connected branch publishes a new build at the same address.

If Railway asks for payment details for anything other than a static Website, stop: the static site does not need them.

## Data, backup and privacy

- Projects are saved automatically in the browser under the `localStorage` key `robotops.handover.v1`. The `robotops` prefix stays so that records saved by earlier versions still load.
- The JSON backup is the real backup. Clearing browser data, using a different browser or a different device loses projects that were not exported as JSON.
- JSON backups include checklist notes and photos, issue photos, settings history and the signature image, so they can be a few hundred kilobytes to a few megabytes.
- A single-project backup uses the format `robotops-handover-project`. **Back up all** uses `robotops-handover-backup` with a `projects` list. These format names stay unchanged so old backup files still import. Import accepts both formats from any **Import JSON backup** button.
- Each project stores the date of its last JSON backup (`lastBackupAt`), shown on the Export tab. A backup made with **Back up all** counts for every project in the file.
- Import a backup from **Export -> Import JSON backup**, or from the Projects screen when it is empty or has no projects yet. If a project with the same ID already exists, the app asks before replacing it.
- Photos are scaled down in the browser to a maximum edge of 640 px and stored as JPEG. A photo that cannot be saved (for example because browser storage is full) is rolled back and an error is shown; the rest of the record stays as it was.
- If the browser blocks storage, the app shows a banner and keeps working in memory for that tab. On reload, that project is lost, so export a JSON backup before closing the tab.
- Nothing is uploaded to a server. The only network requests are for the app files and the jsPDF library from cdnjs.

## Browser support

Works in current Chrome, Edge, Firefox and Safari on phones, tablets, Chromebooks and desktops. JavaScript and `localStorage` must be enabled. If storage is blocked, the banner explains the reduced mode.

## Limitations compared with a full product

- **Single-device record.** There are no user accounts, roles, sync or multi-device merging. Two engineers editing the same project on different devices will not see each other's changes.
- **Local audit trail, no external server.** The audit trail is a local hash chain kept in the project record. It makes a changed or removed entry visible, but it is not an external log and it does not stop someone from editing the device record. Anyone who can edit the file and run the app code can recompute the SHA-256 record hash and the audit chain, so this is evidence against accidental edits, not a defense against a motivated forger. Use an external timestamp or a separately held signed copy when forgery matters. Names in "changed by", approvals and the sign-off are typed by the user, not verified identities.
- **Small-sample gate.** Success-rate PASS/FAIL uses the observed run flags against the target. When the 95% Wilson lower bound does not reach the success target, the Results tab, Sign-off tab and PDF show a small-sample caution, and sign-off with PASS is blocked until more runs raise the lower bound to the target. For example, 3 of 3 passes give a 43.8% lower bound, and 35 of 35 passes are needed for a 90% target. The built-in demo has three passing runs and a 40% success target so it can be signed. A project with fewer runs can still be signed only as FAIL or NOT READY, with the signer's confirmation.
- **Recommendation only.** Diagnostic snapshots and rules only propose a fix. The app never sends a command to a robot and never changes a robot setting by itself. **SIMULATED APPLY** exists only inside the simulator: it changes a simulator value and writes an audit entry that says simulated. No robot network code is included.
- **Signature is a drawn image.** It is saved inside the project and checked against a record fingerprint and a SHA-256 record hash to detect later edits, but it is not a certificate-based e-signature. The SHA-256 hash gives tamper evidence only; it does not prove who signed. The short verification code is only the first 16 hex digits of the record hash; a match checks consistency with the record hash, not who created or signed the record. Use the full hash and the JSON backup for a real check.
- **No PDF/A or certificate.** The exported PDF is a normal PDF with an embedded signature image.
- **Latin text only in the PDF.** The built-in PDF fonts cover basic Latin characters; other scripts are replaced with `?`. The on-screen app accepts them, but the PDF will not show them correctly.
- **Browser storage limits.** `localStorage` is typically about 5 MB per site. A few photos can fill it; the app warns and rolls back failed photo saves. Keep JSON backups.
- **Offline needs one online load.** The service worker and the cached jsPDF copy are installed during the first online visit. Clearing site data removes them.
- **Cache updates need a version bump.** When any cached file changes, increase `VERSION` in `sw.js` so installed copies pick up the new files.
- **Demo data is illustrative.** The demo project, its photos and its signature are made up for demonstration. Replace them with real site records before using the app on a job.
- **Single-page app with hash routes.** Links look like `#/p/<id>/checklist`; there is no server-side routing.

## Files

```
index.html              app shell
styles.css              all styling
diagnostics.css         diagnostics, rules, audit and simulator styles
rules.json              readable rule file: conditions, allowlist, ranges, fallback
js/core.js              checklist, settings definitions and helpers
js/rules.js             rule engine plus an embedded copy of rules.json for file:// use
js/store.js             data model, saving, snapshots, audit chain, sign-off rules, demo project
js/sim.js               built-in robot simulator model (no hardware, no network)
js/pdf.js               PDF layout and export
js/app.js               screens, forms, modals, simulator canvas and actions
js/demo-assets.js       embedded demo photos
tests/rules.test.cjs    focused rule-engine and name checks
tests/fixes-e2e.cjs     browser checks for the fixes, names, tabs, PDF box and old records
.local-tests/e2e.cjs    full 72-step browser regression suite
qa/caranthir_audit.cjs  independent measured-result, sign-off, digest and import audit
qa/engine_runner.cjs    batch runner for js/store.js and js/rules.js
qa/hf_loop.py           fresh Hugging Face data loop with independent expected results
qa/fetch_hf.py          downloads the datasets used by the loop (stdlib only)
package.json            test scripts and dev dependencies (none for the app runtime)
sw.js                   offline cache
manifest.webmanifest    installable app metadata
pilot/                  real-user pilot kit: five-step script, observer sheet, issue log PDF and CSV
server.cjs              small static file server for Railway and local use (no dependencies)
railway.json            Railway deploy settings (Nixpacks, start: node server.cjs)
nixpacks.toml           Railway build phases: skip install and build for the static site
assets/                 icons, fonts and photos
.nojekyll               tells GitHub Pages to serve files as they are
```

## Public site

The home page is the public site: a dark product page with a top nav (dropdowns for Product and Company), a language picker for English, Simplified Chinese, Japanese, Korean, German and Spanish, a hero with a report preview, the story behind the name, and a contact section. The working tool (site projects) sits below it on the same page. The language picker translates the copy in `js/i18n/*.js`: the public site, the tab row, the project band, panel headings, main buttons and sign-off/export labels. It stays visible inside a project. Checklist item text, rule text, modals, toasts and downloaded files (PDF, CSV, JSON) keep English wording.

Scroll reveal uses `IntersectionObserver` and turns off when the browser asks for reduced motion. Photos are from Wikimedia Commons and the type is Oswald and IBM Plex Sans (self-hosted); see [CREDITS.md](CREDITS.md) for sources and licences.

## Deploy

The site is static files. Any static host can serve the repository root with no build step.

- **Railway**: connect the repository (or run `railway up`). `railway.json` and `nixpacks.toml` skip install and build, then start `node server.cjs`, which serves the site on `$PORT` (default 3000). Generate a domain in the service settings. Test files, `package.json`, `README.md` and `server.cjs` are not served.
- **Vercel**: import the repository, framework preset **Other**, no build command, output directory is the root.
- **Local**: `node server.cjs`, then open `http://localhost:3000/`.

## License

MIT. See [LICENSE](LICENSE). Oswald and IBM Plex Sans are licensed separately under the SIL Open Font License (see `assets/fonts/Oswald-LICENSE.txt` and `assets/fonts/IBM-Plex-Sans-LICENSE.txt`). Photos are credited in [CREDITS.md](CREDITS.md).
