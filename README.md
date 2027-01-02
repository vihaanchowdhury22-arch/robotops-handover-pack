# Caranthir

**Sign off with evidence.**

Caranthir is an offline browser tool. An integrator runs acceptance tests on a mobile robot install, records the evidence, and exports a signed handover report the customer can trust. Diagnostics only recommends fixes. A person approves every change. Caranthir never sends robot commands or changes settings. The simulator stays the only test rig.

**Live app:** https://vihaanchowdhury22-arch.github.io/robotops-handover-pack/ (GitHub Pages, served from `main`; see [Deploy](#deploy))

No account, no server, no database and no API keys. Everything runs as static files in the browser. Projects are stored in this browser's `localStorage`, and the JSON backup is the portable copy.

## What it does

- **Projects** - one record per site deployment: customer, site, robot model, serial number, commissioning date and engineer.
- **Commissioning checklist** - 40 checks in 7 groups: Site survey, Network and Wi-Fi, Map and zones, Safety, Docking and charging, Mission tests, Handover training. Each check gets Pass / Fail / N/A, a note and an optional photo from the camera or file picker. Use the **All / To do / Failed** filter in the checklist summary to show only the checks that still need a result or only the failed ones. The search box under the filter finds checks by code, title or note text, and works together with the filter. The **Next unchecked check** button jumps to the first check that still has no result, clears any active filter or searc¶»§q«^