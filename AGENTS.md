<!-- bmad:context -->
<!-- Verified 2026-12-11 against 0209f9528606287d72173820bfec17f8130da5c3. Managed by bmad-project-context; edits inside this block are replaced on refresh. Keep anything you want preserved outside the markers. -->

## Geofinder

Interactive 3D globe game for learning where countries are: the player clicks the country named on screen. Each version is one self-contained HTML file using globe.gl (which bundles three.js) from unpkg; there is no build step or package manager; regression tests are in `tests/`. BMad planning output lives outside this repo, in `../_bmad-output/`.

## Policy

- Keep the app one HTML file that runs by opening it straight from disk (`file://`); never add a build step, npm, a bundler, or a need for a local server. Inline CSS and JS; load libraries and data from version-pinned https URLs.
- Never `fetch()` or `import` a local file, since browsers block it under `file://`. Embed the data inline, or load it from an https URL.

## Where things are

- Current version: `index.html`. New work goes here.
- `V.1.2.HTML`, `Geofind.html` (v1) and `gemini-code-1787296417959.html` (a copy of `V.1.2.HTML`) are reference only: reuse good code from them, but never develop in them.

## Running and verifying

- Run `node --test tests/geofinder.test.mjs` after changing game logic: it runs the inline script from `index.html` against a fake globe, DOM and clock, with no network.
- Keep the game code in the single inline `<script>` right after `<div id="globeViz">`, ending at `</script></body>`; the tests extract it from exactly there.
- Then verify by opening `index.html` in a browser with internet access: the library, globe textures and country shapes (Natural Earth GeoJSON on GitHub) all load at runtime. Per-browser steps: `README.md`.

## Known pitfalls

- When changing the globe.gl version, recompute the script's `integrity` hash (`curl -sL <url> | openssl dgst -sha384 -binary | base64`); a stale hash makes the browser block the library and the game shows "Klarte ikke å laste globusen".
- Use `ISO_A2_EH` for country codes, never `ISO_A2`: it is `-99` for Norway and France in the Natural Earth data.

<!-- /bmad:context -->
