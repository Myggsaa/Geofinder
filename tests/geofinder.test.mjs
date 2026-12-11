// Regression tests for index.html. Run from the Geofinder folder:
//   node --test tests/geofinder.test.mjs
// Uses only Node built-ins: the game script is pulled out of index.html and run in a
// sandbox with a fake globe, DOM, clock, fetch and localStorage. No network needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scriptStart = html.indexOf('  <script>\n', html.indexOf('<div id="globeViz">')) + '  <script>\n'.length;
const gameScript = html.slice(scriptStart, html.indexOf('  </script>\n</body>'));
const EXPORTS = `
;globalThis.__g = {
  state, COLORS, el, capColor, altitude, isDimmed, handleCountryClick, revealTarget,
  norwegianName, distanceKm, directionWord, recordKey, effectiveLength,
  get world() { return world; }, get countries() { return countries; }
};`;

// ---------- Fixture: a tiny stand-in for the Natural Earth GeoJSON ----------
function feature(NAME, ISO_A2_EH, CONTINENT, lat, lng, ISO_A2 = ISO_A2_EH) {
  return {
    type: 'Feature',
    properties: { NAME, ADMIN: NAME, ISO_A2, ISO_A2_EH, CONTINENT, LABEL_Y: lat, LABEL_X: lng },
    geometry: { type: 'Polygon', coordinates: [[[lng, lat], [lng + 1, lat], [lng, lat + 1], [lng, lat]]] }
  };
}
const FIXTURE = {
  type: 'FeatureCollection',
  features: [
    feature('Norway', 'NO', 'Europe', 61, 9, '-99'),        // ISO_A2 is -99 in the real data
    feature('France', 'FR', 'Europe', 46.7, 2.5, '-99'),
    feature('Sweden', 'SE', 'Europe', 62, 15),
    feature('Italy', 'IT', 'Europe', 42.8, 12.6),
    feature('Germany', 'DE', 'Europe', 51, 10),
    feature('Dem. Rep. Congo', 'CD', 'Africa', -2.9, 23.5),
    feature('Congo', 'CG', 'Africa', -0.8, 15.2),
    feature('Somaliland', '-99', 'Africa', 9.8, 46.3, '-99'),
    feature('N. Cyprus', '-99', 'Asia', 35.3, 33.6, '-99'),
    feature('Japan', 'JP', 'Asia', 36.5, 138.5),
    feature('Australia', 'AU', 'Oceania', -25, 134),
    feature('New Zealand', 'NZ', 'Oceania', -41.8, 172.8),
    feature('Fiji', 'FJ', 'Oceania', -17.8, 178),
    feature('Antarctica', 'AQ', 'Antarctica', -80, 0)
  ]
};

// ---------- Fake browser ----------
function makeClassList(initial) {
  const set = new Set(initial.split(/\s+/).filter(Boolean));
  return {
    add: c => set.add(c), remove: c => set.delete(c), contains: c => set.has(c),
    toggle: (c, force) => { const on = force === undefined ? !set.has(c) : force; on ? set.add(c) : set.delete(c); return on; }
  };
}

function makeElement(tag, attrs = '') {
  const listeners = {};
  let text = '';
  const element = {
    tagName: tag.toUpperCase(),
    className: '',
    style: {},
    disabled: /\sdisabled(\s|$|=)/.test(' ' + attrs),
    classList: makeClassList((attrs.match(/class="([^"]*)"/) || [])[1] || ''),
    children: [],
    options: [],
    value: '',
    get textContent() { return text || this.children.map(c => c.textContent).join(''); },
    set textContent(v) { text = String(v); this.children = []; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    click() { (listeners.click || []).forEach(fn => fn()); },
    dispatch(type) { (listeners[type] || []).forEach(fn => fn()); },
    prepend(child) { this.children.unshift(child); },
    append(...kids) { this.children.push(...kids); }
  };
  return element;
}

function makeDocument() {
  const byId = {};
  const tagRe = /<(\w+)([^>]*?)\sid="([^"]+)"([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(html))) {
    const [, tag, before, id, after] = m;
    byId[id] = makeElement(tag, before + ' ' + after);
  }
  // Fill <select> options and initial value from the markup
  for (const id of ['region-select', 'rounds-select']) {
    const block = html.slice(html.indexOf(`id="${id}"`), html.indexOf('</select>', html.indexOf(`id="${id}"`)));
    const opts = [...block.matchAll(/<option value="([^"]+)"( selected)?>([^<]*)</g)];
    byId[id].options = opts.map(o => ({ value: o[1], textContent: o[3] }));
    byId[id].value = (opts.find(o => o[2]) || opts[0])[1];
  }
  return {
    byId,
    getElementById: id => byId[id] || null,
    createElement: tag => makeElement(tag),
    body: { style: {} }
  };
}

function makeClock() {
  let t = 0;
  let nextId = 1;
  const timers = new Map();
  const add = (fn, ms, repeat) => { const id = nextId++; timers.set(id, { fn, at: t + ms, ms, repeat }); return id; };
  return {
    now: () => t,
    setTimeout: (fn, ms = 0) => add(fn, ms, false),
    setInterval: (fn, ms) => add(fn, ms, true),
    clear: id => timers.delete(id),
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let due = null;
        for (const [id, timer] of timers) if (timer.at <= end && (!due || timer.at < due[1].at)) due = [id, timer];
        if (!due) break;
        const [id, timer] = due;
        t = timer.at;
        if (timer.repeat) timer.at += timer.ms; else timers.delete(id);
        timer.fn();
      }
      t = end;
    }
  };
}

function makeGlobe() {
  const calls = {};
  const handlers = {};
  const controls = { autoRotate: false, autoRotateSpeed: 0, addEventListener() {} };
  const api = new Proxy({}, {
    get(_, name) {
      if (name === 'controls') return () => controls;
      return (...args) => {
        calls[name] = args;
        if (name === 'onPolygonHover' || name === 'onPolygonClick') handlers[name] = args[0];
        return api;
      };
    }
  });
  const Globe = () => () => api;
  return { Globe, calls, handlers, controls };
}

function makeStorage({ blocked = false } = {}) {
  const map = new Map();
  return {
    map,
    getItem: k => { if (blocked) throw new Error('blocked'); return map.has(k) ? map.get(k) : null; },
    setItem: (k, v) => { if (blocked) throw new Error('blocked'); map.set(k, String(v)); }
  };
}

const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };

async function setup({ fetchFails = false, globe = true, intl = Intl, storageBlocked = false } = {}) {
  const document = makeDocument();
  const clock = makeClock();
  const fake = makeGlobe();
  const storage = makeStorage({ blocked: storageBlocked });
  const net = { fail: fetchFails };
  const location = { reloaded: false, reload() { this.reloaded = true; } };
  const sandbox = {
    document, location, localStorage: storage, Intl: intl,
    window: { addEventListener() {}, innerWidth: 1280, innerHeight: 800 },
    performance: { now: clock.now },
    setTimeout: clock.setTimeout, setInterval: clock.setInterval,
    clearTimeout: clock.clear, clearInterval: clock.clear,
    console: { error() {}, log: console.log },
    fetch: () => net.fail
      ? Promise.reject(new Error('offline'))
      : Promise.resolve({ ok: true, json: () => Promise.resolve(structuredClone(FIXTURE)) })
  };
  if (globe) sandbox.Globe = fake.Globe;
  vm.createContext(sandbox);
  vm.runInContext(gameScript + EXPORTS, sandbox);
  await flush();
  const g = sandbox.__g;
  const byName = name => g.countries.find(f => f.properties.NAME === name);
  const inRegionOtherThanTarget = () => g.countries.find(f => !g.isDimmed(f) && f !== g.state.target);
  return { g, dom: document.byId, clock, fake, storage, net, location, byName, inRegionOtherThanTarget };
}

function startGame(t, { region = 'europe', rounds = 'all', mode = 'free' } = {}) {
  t.dom['region-select'].value = region;
  t.dom['rounds-select'].value = rounds;
  t.dom[mode === 'time' ? 'btn-time' : 'btn-free'].click();
}

// ---------- Names and geography ----------
test('E8 / names: every fixture country gets the right Norwegian name; Antarctica is excluded', async () => {
  const t = await setup();
  assert.equal(t.byName('Norway').__name, 'Norge');            // ISO_A2 is -99, ISO_A2_EH is NO
  assert.equal(t.byName('France').__name, 'Frankrike');
  assert.equal(t.byName('Dem. Rep. Congo').__name, 'Den demokratiske republikken Kongo');
  assert.equal(t.byName('Congo').__name, 'Republikken Kongo');
  assert.equal(t.byName('N. Cyprus').__name, 'Nord-Kypros');
  assert.equal(t.byName('Somaliland').__name, 'Somaliland');
  assert.equal(t.byName('Antarctica'), undefined);
  // The code must come from ISO_A2_EH even when the English name is not in the fallback table
  assert.equal(t.g.norwegianName({ NAME: 'Unlisted', ISO_A2: '-99', ISO_A2_EH: 'NO' }), 'Norge');
});

test('names fall back to the built-in Norwegian table when Intl.DisplayNames is missing', async () => {
  const t = await setup({ intl: {} });
  assert.equal(t.byName('Norway').__name, 'Norge');
  assert.equal(t.byName('Germany').__name, 'Tyskland');
});

test('E3 / distance and direction are correct', async () => {
  const { g } = await setup();
  const oslo = { lat: 59.9, lng: 10.7 }, rome = { lat: 41.9, lng: 12.5 };
  const km = g.distanceKm(oslo, rome);
  assert.ok(Math.abs(km - 2010) < 40, `Oslo–Rome ${km} km`);
  assert.equal(g.directionWord(oslo, rome), 'sør');
  assert.equal(g.directionWord(rome, oslo), 'nord');
  assert.equal(g.directionWord({ lat: 0, lng: 0 }, { lat: 0, lng: 10 }), 'øst');
});

// ---------- Loading ----------
test('E1 + E2: buttons stay disabled while data fails; retry loads it and enables them', async () => {
  const t = await setup({ fetchFails: true });
  assert.ok(t.dom['btn-free'].disabled && t.dom['btn-time'].disabled);
  assert.ok(t.dom['load-status'].classList.contains('error'));
  assert.match(t.dom['load-status'].textContent, /Klarte ikke å laste kartet/);
  assert.ok(!t.dom['btn-retry'].classList.contains('hidden'));
  t.net.fail = false;
  t.dom['btn-retry'].click();
  await flush();
  assert.ok(!t.dom['btn-free'].disabled && !t.dom['btn-time'].disabled);
  assert.equal(t.dom['load-status'].textContent, '');
});

test('globe library blocked: clear message and a retry that reloads the page', async () => {
  const t = await setup({ globe: false });
  assert.match(t.dom['load-status'].textContent, /Klarte ikke å laste globusen/);
  assert.ok(!t.dom['btn-retry'].classList.contains('hidden'));
  assert.ok(t.dom['btn-free'].disabled);
  t.dom['btn-retry'].click();
  assert.ok(t.location.reloaded);
});

// ---------- One full game ----------
test('free game in Europe: clicks, misses, reveals, hover and the end summary', async () => {
  const t = await setup();
  const { g, dom, clock, fake } = t;
  startGame(t, { region: 'europe', rounds: 'all' });
  assert.equal(g.state.total, 5);
  assert.equal(dom['round-counter'].textContent, 'Runde 1 av 5');
  assert.equal(g.state.target.properties.CONTINENT, 'Europe');
  assert.equal(dom['target'].textContent, g.state.target.__name);

  // Out-of-region countries are dimmed, ignored on click and do not lift on hover
  const japan = t.byName('Japan');
  assert.equal(g.capColor(japan), g.COLORS.dimmed);
  g.handleCountryClick(japan);
  assert.equal(g.state.attempts, 0);
  assert.equal(g.state.triesLeft, 3);
  fake.handlers.onPolygonHover(japan);
  assert.equal(g.state.hovered, null);
  assert.equal(g.altitude(japan), 0.012);

  // E3: a miss at score 0 costs nothing visible but a try, and logs 0 (not -100)
  const round1Target = g.state.target;
  g.handleCountryClick(t.inRegionOtherThanTarget());
  assert.equal(g.state.score, 0);
  assert.equal(g.state.triesLeft, 2);
  assert.equal(dom['tries'].textContent, '●●○');
  assert.equal(dom['history-list'].children[0].children[1].textContent, '0');
  assert.match(dom['feedback'].textContent, /^Feil! Det var .+ – ca\. [\d\s ]+ km unna\. .+ ligger mot (nord|sør|øst|vest)/);

  // The clock started after the 1 s opening flight, so an instant hit scores full points
  clock.advance(500);
  g.handleCountryClick(g.state.target);
  assert.equal(g.state.score, 1000);
  assert.ok(g.state.transitioning);
  const scoreBefore = g.state.score;
  g.handleCountryClick(t.inRegionOtherThanTarget());
  assert.equal(g.state.score, scoreBefore, 'clicks are ignored between rounds');
  clock.advance(1200);
  assert.equal(g.state.round, 2);

  // AC4: hover still highlights and lifts after answers
  const other = t.inRegionOtherThanTarget();
  fake.handlers.onPolygonHover(other);
  assert.equal(g.capColor(other), g.COLORS.hover);
  assert.equal(g.altitude(other), 0.025);
  fake.handlers.onPolygonHover(null);

  // E4: the third miss reveals the answer, then the game moves on
  const round2Target = g.state.target;
  g.handleCountryClick(t.inRegionOtherThanTarget());
  g.handleCountryClick(t.inRegionOtherThanTarget());
  assert.ok(!g.state.transitioning);
  g.handleCountryClick(t.inRegionOtherThanTarget());
  assert.ok(g.state.transitioning);
  assert.match(dom['feedback'].textContent, /^Her ligger /);
  clock.advance(2700);
  assert.equal(g.state.round, 3);

  // E5: "Vis meg" reveals once, counts as a failed attempt, and a second press is a no-op
  const round3Target = g.state.target;
  const attemptsBefore = g.state.attempts;
  dom['btn-reveal'].click();
  assert.equal(g.state.attempts, attemptsBefore + 1);
  dom['btn-reveal'].click();
  assert.equal(g.state.attempts, attemptsBefore + 1);
  assert.ok(dom['btn-reveal'].disabled);
  clock.advance(2700);
  assert.equal(g.state.round, 4);

  // Finish the last two rounds
  g.handleCountryClick(g.state.target);
  clock.advance(1200);
  g.handleCountryClick(g.state.target);
  clock.advance(1200);

  // AC3: the summary
  assert.ok(!dom['end-menu'].classList.contains('hidden'));
  assert.equal(dom['end-title'].textContent, 'Ferdig!');
  assert.equal(dom['stat-correct'].textContent, '3');
  // 3 correct out of 8 attempts (1 + 1 miss, 3 misses, 1 "Vis meg", 2 hits)
  assert.equal(dom['stat-accuracy'].textContent, '38 %');
  const practice = dom['practice-list'].textContent;
  for (const c of [round1Target, round2Target, round3Target]) assert.ok(practice.includes(c.__name), `${c.__name} in practice list`);
  assert.equal(g.capColor(round1Target), g.COLORS.practice);
  assert.equal(dom['feedback'].className, '', 'no stale toast over the end screen');
  assert.ok(!dom['new-record'].classList.contains('hidden'));
  assert.equal(t.storage.map.get('geofinder.best.free.europe.all'), String(g.state.score));
});

test('E6: asking for more rounds than the region has caps the game, and the record key matches', async () => {
  const t = await setup();
  startGame(t, { region: 'oceania', rounds: '20' });
  assert.equal(t.g.state.total, 3);
  assert.equal(t.dom['round-counter'].textContent, 'Runde 1 av 3');
  assert.equal(t.g.effectiveLength('oceania', '20'), 'all');
  assert.equal(t.g.effectiveLength('europe', '3'), '3');
  assert.equal(t.g.recordKey('free', 'oceania', t.g.state.recordLength), 'geofinder.best.free.oceania.all');
});

test('E7: time mode ends when 60 s run out, counted from after the opening flight', async () => {
  const t = await setup();
  startGame(t, { region: 'world', mode: 'time' });
  assert.equal(t.dom['round-counter'].textContent, 'Runde 1');
  t.clock.advance(1000 + 59000);
  assert.ok(t.g.state.active, 'still running at 59 s');
  t.clock.advance(1200);
  assert.ok(!t.g.state.active);
  assert.equal(t.dom['end-title'].textContent, 'Tiden er ute!');
});

test('E9: the game works with localStorage blocked', async () => {
  const t = await setup({ storageBlocked: true });
  startGame(t, { region: 'oceania' });
  for (let i = 0; i < 3; i++) {
    t.g.handleCountryClick(t.g.state.target);
    t.clock.advance(1200);
  }
  assert.ok(!t.g.state.active);
  assert.ok(!t.dom['end-menu'].classList.contains('hidden'));
});
