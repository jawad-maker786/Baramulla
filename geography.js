// Town zoning, landmark labels, north-up minimap and a geography report, all computed from map.json
import { xz, segDist } from './world.js';

const inRing = (x, z, r) => r.reduce((hit, a, i) => { const b = r[(i + 1) % r.length]; return a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !hit : hit; }, false);
const points = f => (f.lat !== undefined ? [[f.lat, f.lon]] : (f.geometry || (f.members || []).flatMap(m => m.geometry || [])).filter(Boolean)).map(xz);
const centre = p => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
const crosses = (a, b, c, d) => { const s = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return s(a, b, c) !== s(a, b, d) && s(c, d, a) !== s(c, d, b); };

export function createGeography(data, world) {
  const b = data.boundary, [minX, minZ] = xz([b.north, b.west]), [maxX, maxZ] = xz([b.south, b.east]);
  const inBox = p => p[0] > minX - 500 && p[0] < maxX + 500 && p[1] > minZ - 500 && p[1] < maxZ + 500;

  // River centre lines. OpenStreetMap draws waterways in the direction of flow
  let lines = data.layers.waterways.filter(f => f.tags.waterway === 'river' && f.geometry);
  const jhelum = lines.filter(f => /jhelum|vyeth|veth/i.test(`${f.tags.name} ${f.tags['name:en']}`));
  if (jhelum.length) lines = jhelum;
  const river = lines.flatMap(f => { const p = points(f); return p.slice(1).map((q, i) => [p[i], q]).filter(s => inBox(s[0]) || inBox(s[1])); });
  // The Jhelum flows westward through Baramulla; correct for a line drawn the other way
  if (river.reduce((s, [a, c]) => s + c[0] - a[0], 0) > 0) river.forEach(s => s.reverse());

  // 'old' = right (north) bank, 'new' = left (south) bank
  function side(x, z) {
    if (world.islands.some(r => inRing(x, z, r))) return 'island';
    let best = 2500, result = null;
    for (const [a, c] of river) {
      const d = segDist(x, z, a, c)[0];
      if (d < best) { best = d; result = (c[0] - a[0]) * (z - a[1]) - (c[1] - a[1]) * (x - a[0]) > 0 ? 'old' : 'new'; }
    }
    return result;
  }
  const NAMES = { old: 'Old town side (right bank)', new: 'New town side (left bank)', island: 'River island' };

  // Neighbourhoods and landmarks: only names that exist in the map data
  const seen = new Set(), places = [], landmarks = [];
  for (const [layer, list] of Object.entries(data.layers)) for (const f of list) {
    const name = f.tags['name:en'] || f.tags.name, p = points(f);
    if (!name || !p.length || layer === 'roads' || layer === 'waterways' || seen.has(name)) continue;
    const c = centre(p); if (!inBox(c)) continue;
    seen.add(name);
    (f.tags.place ? places : landmarks).push({ name, x: c[0], z: c[1], kind: f.tags.place || f.tags.amenity || f.tags.tourism || f.tags.historic || f.tags.leisure || layer });
  }

  // Buildings by side, with density over 100 m squares that contain buildings
  const stats = { old: { n: 0, cells: new Set(), xs: [], zs: [] }, new: { n: 0, cells: new Set(), xs: [], zs: [] } }, houses = [];
  for (const f of data.layers.buildings) {
    const p = points(f); if (!p.length) continue;
    const [x, z] = centre(p), s = side(x, z); houses.push({ p, s });
    const t = stats[s]; if (!t) continue;
    t.n++; t.cells.add(Math.floor(x / 100) + ',' + Math.floor(z / 100)); t.xs.push(x); t.zs.push(z);
  }

  // Road bridges that cross the river line, grouping pieces closer than 60 m
  const bridges = [];
  for (const f of data.layers.roads) {
    if (!f.tags.bridge || f.tags.bridge === 'no' || !f.geometry) continue;
    const p = points(f), c = centre(p);
    if (p.some((q, i) => i && river.some(s => crosses(p[i - 1], q, s[0], s[1]))) && !bridges.some(k => Math.hypot(k.x - c[0], k.z - c[1]) < 60))
      bridges.push({ x: c[0], z: c[1], name: f.tags.name || 'unnamed bridge' });
  }

  const density = t => t.cells.size ? (t.n / t.cells.size).toFixed(1) : '0';
  const list = a => a.length ? a.map(q => `${q.name} (${q.kind}, ${NAMES[side(q.x, q.z)] || 'side unknown'})`).join('\n  ') : 'none in map.json';
  const report = [
    `Coverage: south ${b.south}, west ${b.west}, north ${b.north}, east ${b.east}`,
    `Features: ${Object.entries(data.layers).map(([k, v]) => `${k} ${v.length}`).join(', ')}`,
    river.length ? `River line: ${jhelum.length ? 'Jhelum' : 'unnamed river line'} found` : 'River line: NOT FOUND, so no town sides',
    `River bridges found: ${bridges.length} (district website says five)\n  ${bridges.map(k => k.name).join('\n  ')}`,
    `Islands in water areas: ${world.islands.length}`,
    `Old town side: ${stats.old.n} buildings, ${density(stats.old)} per built hectare`,
    `New town side: ${stats.new.n} buildings, ${density(stats.new)} per built hectare`,
    `Neighbourhoods:\n  ${list(places)}`,
    `Named landmarks:\n  ${list(landmarks)}`
  ].join('\n');

  // Map image, north up
  const SCALE = 0.5, base = document.createElement('canvas');
  base.width = (maxX - minX) * SCALE; base.height = (maxZ - minZ) * SCALE;
  const g = base.getContext('2d');
  const trace = p => { g.beginPath(); p.forEach((q, i) => g[i ? 'lineTo' : 'moveTo']((q[0] - minX) * SCALE, (q[1] - minZ) * SCALE)); };
  const fill = (rings, colour) => { g.fillStyle = colour; for (const r of rings) { trace(r); g.fill(); } };
  g.fillStyle = '#e4e6da'; g.fillRect(0, 0, base.width, base.height);
  fill(world.water, '#74a9cf'); fill(world.islands, '#b9d3a0');
  g.strokeStyle = '#2f7fb5'; g.lineWidth = 4; for (const s of river) { trace(s); g.stroke(); }
  for (const [s, colour] of [['old', '#a8553c'], ['new', '#6d5f8d'], ['island', '#5d7a48'], [null, '#999']]) fill(houses.filter(h => h.s === s).map(h => h.p), colour);
  for (const f of data.layers.roads) {
    const main = /trunk|primary/.test(f.tags.highway);
    g.strokeStyle = f.tags.bridge ? '#d11' : main ? '#d98c1f' : '#555'; g.lineWidth = f.tags.bridge ? 6 : main ? 5 : 2;
    trace(points(f)); g.stroke();
  }

  const mini = document.createElement('canvas'), panel = document.createElement('div');
  mini.style.cssText = 'position:fixed;border:2px solid #fff;border-radius:8px;z-index:2;touch-action:none';
  panel.style.cssText = 'position:fixed;left:8px;top:8px;bottom:8px;width:36%;overflow:auto;z-index:3;background:#000d;padding:8px;border-radius:8px;white-space:pre-wrap;font-size:11px;touch-action:pan-y;user-select:text;display:none';
  document.body.append(panel, mini);
  panel.textContent = report;
  const link = document.createElement('a'); link.target = '_blank'; link.textContent = 'Compare on OpenStreetMap'; link.style.cssText = 'display:block;color:#8cf;margin-bottom:6px';
  panel.prepend(link);
  let big = false;
  function size() {
    const s = big ? Math.min(innerHeight - 16, innerWidth * 0.6) : 130;
    mini.width = mini.height = s; mini.style.width = mini.style.height = s + 'px';
    Object.assign(mini.style, big ? { right: '8px', top: '8px' } : { right: '10px', top: '60px' });
    panel.style.display = big ? 'block' : 'none';
    mini.style.zIndex = panel.style.zIndex = big ? 8 : 2; // full map sits above the finder buttons
  }
  mini.onpointerdown = () => { big = !big; size(); };
  addEventListener('resize', size); size();

  function draw(px, pz, facing) {
    const c = mini.getContext('2d'), s = mini.width;
    const span = big ? Math.max(base.width, base.height) : 500 * SCALE, k = s / span;
    const x = (px - minX) * SCALE, y = (pz - minZ) * SCALE;
    const ox = big ? (base.width - span) / 2 : x - span / 2, oy = big ? (base.height - span) / 2 : y - span / 2;
    const at = (wx, wz) => [((wx - minX) * SCALE - ox) * k, ((wz - minZ) * SCALE - oy) * k];
    c.fillStyle = '#333'; c.fillRect(0, 0, s, s);
    c.drawImage(base, -ox * k, -oy * k, base.width * k, base.height * k);
    // Labels, skipping any that would overlap one already drawn
    const used = [];
    const label = (text, wx, wz, font, colour) => {
      const [lx, ly] = at(wx, wz); c.font = font; const w = c.measureText(text).width, r = [lx - w / 2, ly - 11, lx + w / 2, ly + 3];
      if (r[0] < 0 || r[2] > s || r[1] < 0 || r[3] > s || used.some(u => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) return;
      used.push(r); c.lineWidth = 3; c.strokeStyle = '#fff'; c.strokeText(text, r[0], ly); c.fillStyle = colour; c.fillText(text, r[0], ly);
    };
    if (big) for (const [key, text] of [['old', 'OLD TOWN SIDE'], ['new', 'NEW TOWN SIDE']]) {
      const t = stats[key], mid = a => [...a].sort((m, n) => m - n)[a.length >> 1];
      if (t.n) label(text, mid(t.xs), mid(t.zs), 'bold 13px sans-serif', '#7a1f0c');
    }
    for (const q of places) label(q.name, q.x, q.z, 'bold 11px sans-serif', '#222');
    for (const q of landmarks) { const [lx, ly] = at(q.x, q.z); c.fillStyle = '#0a7d4f'; c.fillRect(lx - 2, ly - 2, 5, 5); label(q.name, q.x, q.z - 6 / (k * SCALE), '10px sans-serif', '#064'); }
    const [mx, my] = at(px, pz);
    c.save(); c.translate(mx, my); c.rotate((180 - facing) * Math.PI / 180);
    c.fillStyle = '#0a5cff'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(-6, 7); c.fill(); c.restore();
    c.font = 'bold 14px sans-serif'; c.fillStyle = '#000'; c.fillText('N ↑', 6, 16);
  }

  let last = 0, marks = [], goal = null;
  // Markers for the landmark finder, drawn over the map
  function drawPlaces(px, pz) {
    const c = mini.getContext('2d'), s = mini.width;
    const span = big ? Math.max(base.width, base.height) : 500 * SCALE, k = s / span;
    const ox = big ? (base.width - span) / 2 : (px - minX) * SCALE - span / 2, oy = big ? (base.height - span) / 2 : (pz - minZ) * SCALE - span / 2;
    const at = p => [((p[0] - minX) * SCALE - ox) * k, ((p[1] - minZ) * SCALE - oy) * k];
    if (goal) { c.strokeStyle = '#e03131'; c.lineWidth = 2; c.beginPath(); c.moveTo(...at([px, pz])); c.lineTo(...at(goal.pos)); c.stroke(); }
    const used = [];
    for (const m of [...marks].sort(q => q.name === goal?.name ? -1 : 0)) {
      const [x, y] = at(m.pos);
      c.fillStyle = m.colour; c.strokeStyle = m.name === goal?.name ? '#e03131' : '#000'; c.lineWidth = m.name === goal?.name ? 3 : 1;
      c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); c.stroke();
      if (!big && m.name !== goal?.name) continue;
      c.font = 'bold 10px sans-serif';
      const text = m.name.slice(0, 24) + (m.level === 'map' ? '' : ' ?'), w = c.measureText(text).width;
      if (used.some(u => x < u[0] + u[2] && x + w > u[0] && Math.abs(y - u[1]) < 11)) continue;
      used.push([x, y, w]); c.strokeStyle = '#fff'; c.lineWidth = 3; c.strokeText(text, x + 6, y + 3); c.fillStyle = '#111'; c.fillText(text, x + 6, y + 3);
    }
  }
  return {
    report,
    setPlaces(list) { marks = list; },
    setTarget(p) { goal = p; },
    side,
    // Redraws the map a few times a second and returns the area description
    update(px, pz, facing) {
      const now = performance.now();
      if (now - last > 150) {
        last = now; draw(px, pz, facing); drawPlaces(px, pz);
        const lat = ((b.south + b.north) / 2 - pz / 110574).toFixed(5);
        const lon = ((b.west + b.east) / 2 + px / (111320 * Math.cos((b.south + b.north) / 2 * Math.PI / 180))).toFixed(5);
        link.href = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
      }
      const near = places.map(q => [Math.hypot(q.x - px, q.z - pz), q.name]).sort((m, n) => m[0] - n[0])[0];
      return (NAMES[side(px, pz)] || 'Away from the river') + (near && near[0] < 350 ? ' · near ' + near[1] : '');
    }
  };
}
