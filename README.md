# Geofinder
Interaktiv nettside hvor du skal lære om geografi og hvor land er plassert

## How to start

The game is a single file, `index.html`. Nothing to install, but you need an internet connection: the 3D globe, its images and the country map load from the web when the page opens.

**Windows:** double-click `index.html` to open it in your default browser. To choose a browser, right-click → **Open with** → Chrome, Edge or Firefox.

**macOS:** double-click the file, or right-click → **Open With** → Safari, Chrome or Firefox.

**Any browser:** drag `index.html` into an open browser window, or press **Ctrl+O** (**Cmd+O** on Mac) and pick the file.

## How to play

Pick a region and a mode, then click the country named at the top of the screen. Countries outside the chosen region are darkened and can't be picked.

- **Frimodus** – a set number of countries; the faster you find each one, the more points.
- **Tidskamp** – find as many as you can in 60 seconds.
- A wrong click costs 100 points and tells you how far away the right country is, and in which direction.
- After 3 misses, or if you press **Vis meg**, the globe shows you the answer. That round gives 0 points, and **Vis meg** counts as a miss in your hit rate.
- At the end you get your stats, your best score, and a list of countries to practise (every country you missed at least once), marked in yellow on the globe.
- Best scores are saved in your browser on this computer. They are kept per mode, region and number of countries, and are lost if you clear the browser's site data.

## If the globe doesn't show

- "Klarte ikke å laste …" or stuck on "Laster kart …": check your internet connection, then press **Prøv igjen** or reload (F5 / Cmd+R).
- An ad blocker or a school/work network may block `unpkg.com` or `raw.githubusercontent.com`. Allow them, or try another network.

## Older versions

`V.1.2.HTML`, `Geofind.html` (v1) and `gemini-code-1787296417959.html` (a copy of V.1.2) are earlier versions, kept for reference.

## For developers

Run the regression tests from this folder with Node (no install needed): `node --test tests/geofinder.test.mjs`
