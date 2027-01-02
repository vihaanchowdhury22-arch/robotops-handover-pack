# Credits

## Fonts

- **Inter** by The Inter Project Authors (Rasmus Andersson), licensed under the SIL Open Font License 1.1.
  Source: https://github.com/rsms/inter
  Licence text: `assets/fonts/Inter-LICENSE.txt`
  Files: `assets/fonts/inter-latin.woff2`, `assets/fonts/inter-latin-ext.woff2` (variable weight).
  Latin subsets from Google Fonts (Fontsource).
  Japanese, Korean and Chinese text uses the device's own system fonts.

## Libraries

- **jsPDF 2.5.1** by James Hall and contributors, licensed under the MIT License.
  Bundled locally at `js/vendor/jspdf.umd.min.js` (the file header keeps the copyright and licence notice). Source: https://github.com/parallax/jsPDF
  It is no longer loaded from a CDN, so PDF export works offline and under a strict `script-src 'self'` policy.

## Product screenshots and cover

`assets/img/screens/*.jpg` (dashboard, diagnostics, checklist, results, issues, signoff) are screenshots of Caranthir itself, captured from the running app with the built-in demo project (which is fictional sample data). They are part of this project and use the same MIT licence.

`assets/img/og-cover.jpg` (1200x630) is composed from the Caranthir mark, Inter type and the real dashboard screenshot.

## Photos

The two Wikimedia photos below are bundled in `assets/img/` from an earlier page design. The current public site uses real product screenshots instead.

- **assets/img/hero-warehouse.jpg** - "Modern warehouse with pallet rack storage system" by Axisadman, licensed CC BY-SA 3.0, via Wikimedia Commons.
  Source: https://commons.wikimedia.org/wiki/File:Modern_warehouse_with_pallet_rack_storage_system.jpg
  Licence: https://creativecommons.org/licenses/by-sa/3.0/
- **assets/img/amr-warehouse.jpg** - "Jungheinrich Autonomous Mobile Robot arculee M 2" by Marc Auledas Noguera (Auledas), licensed CC BY 4.0, via Wikimedia Commons.
  Source: https://commons.wikimedia.org/wiki/File:Jungheinrich_Autonomous_Mobile_Robot_arculee_M_2.jpg
  Licence: https://creativecommons.org/licenses/by/4.0/

## Other fonts

Oswald and IBM Plex Sans (SIL Open Font License 1.1) are still bundled in `assets/fonts/` for the logo contact sheet in `design/logos/index.html`. The live site does not load them.
