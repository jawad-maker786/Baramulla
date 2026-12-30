// Verified landmarks (landmarks.json) and the building ID tool
import * as pc from 'playcanvas';
import { Batch, material, speckle, xz, segDist } from './world.js';

const ringOf = f => { const r = (f.geometry || (f.members || []).filter(m => m.role === 'outer').flatMap(m => m.geometry || [])).filter(Boolean).map(xz); if (r.length > 2 && String(r[0]) === String(r[r.length - 1])) r.pop(); return r; };
const inRing = (x, z, r) => r.reduce((hit, a, i) => { const b = r[(i + 1) % r.length]; return a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !hit : hit; }, false);

const STYLE = { school: ['#d9c9a3', '#8c3b32', 2, 'hip'], college: ['#a5563c', '#3f6b57', 3, 'hip'], hospital: ['#e6e4dc', '#8f989c', 3, 'flat'], clinic: ['#d5dde0', '#8f989c', 2, 'flat'],
  mosque: ['#e8e2d0', '#3f6b57', 2, 'hip'], government: ['#c98b62', '#8c3b32', 3, 'hip'], bank: ['#cfd6dd', '#54606a', 2, 'flat'], park: null, market: null };
const PINS = 'baramulla-pins';
const readPins = () => { try { return JSON.parse(localStorage.getItem(PINS)) || []; } catch { return []; } };

// Adds your own pins, and officially published points, to the landmark lists before the town is built
export function applyPins(data, landmarks, places) {
  const roads = data.layers.roads.flatMap(f => { const p = (f.geometry || []).filter(Boolean).map(xz); return p.slice(1).map((q, i) => [p[i], q]); });
  const buildings = data.layers.buildings.map(f => ({ id: f.id, r: ringOf(f) })).filter(b => b.r.length > 2);
  const b0 = data.boundary, spots = [];
  const official = places.filter(p => p.official).map(p => ({ name: p.name, kind: p.official, lat: p.lat, lon: p.lon, sign: p.sign, signUrdu: p.signUrdu, official: true }));
  for (const pin of [...official, ...readPins()]) {
    if (pin.lat < b0.south || pin.lat > b0.north || pin.lon < b0.west || pin.lon > b0.east) continue;
    const at = xz([pin.lat, pin.lon]);
    const b = pin.buildingId ? buildings.find(q => q.id === pin.buildingId) : pin.official ? buildings.find(q => inRing(...at, q.r)) : null;
    if (b && STYLE[pin.kind]) {
      const [wall, roof, floors, roofType] = STYLE[pin.kind];
      let best = 1e9, entranceEdge = 0;
      b.r.forEach((a, i) => { const c = b.r[(i + 1) % b.r.length], len = Math.hypot(c[0] - a[0], c[1] - a[1]), d = Math.min(...roads.map(s => segDist((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, ...s)[0])) - Math.min(len, 20) * 1.5; if (d < best) { best = d; entranceEdge = i; } });
      const old = landmarks.findIndex(e => e.buildingId === b.id); if (old >= 0) landmarks.splice(old, 1);
      landmarks.push({ name: pin.name, buildingId: b.id, sign: pin.sign || pin.name, signUrdu: pin.signUrdu, model: { wall, roof, floors, roofType, entranceEdge, portico: true } });
    } else spots.push({ ...pin, at });
    const known = places.find(p => p.name === pin.name), entry = { lat: pin.lat, lon: pin.lon, level: pin.official ? 'web' : 'pin', built: b ? '3D building (' + (pin.official ? 'footprint at the published point' : 'you chose it') + ')' : 'signpost only' };
    if (known) Object.assign(known, entry); else places.push({ name: pin.name, ...entry });
  }
  return spots;
}

// Only entries that have a buildingId AND a "model" (filled from reference photos) replace a building
export const modelled = list => list.filter(e => e.buildingId && e.model);

// Sign texture: top of the canvas is at v = 0
function signMaterial(dev, en, ur) {
  return material(dev, (g, s) => {
    g.fillStyle = '#123a63'; g.fillRect(0, 0, s, s); g.strokeStyle = '#fff'; g.lineWidth = 14; g.strokeRect(14, 14, s - 28, s - 28);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.direction = 'rtl'; g.font = 'bold 170px serif'; if (ur) g.fillText(ur, s / 2, s * 0.3, s - 90);
    g.direction = 'ltr'; g.font = 'bold 150px sans-serif'; g.fillText(en, s / 2, s * (ur ? 0.72 : 0.5), s - 90);
  }, 1024, 0.1);
}

export function buildLandmarks(app, data, list, ground, grounds = [], spots = []) {
  const batch = new Batch(), dev = app.graphicsDevice, cache = new Map();
  const paint = (c, gloss = 0.15) => { if (!cache.has(c)) cache.set(c, material(dev, speckle(c, 900), 128, gloss)); return cache.get(c); };
  const UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
  // A frame on the wall from a to b; n points outwards
  const frame = (a, b, n) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.01, d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const P = (u, y, o) => [a[0] + d[0] * u + n[0] * o, y, a[1] + d[1] * u + n[1] * o];
    const face = (mat, u0, u1, y0, y1, o) => batch.quad(mat, [P(u0, y0, o), P(u1, y0, o), P(u1, y1, o), P(u0, y1, o)], [[0, 0], [(u1 - u0) / 3, 0], [(u1 - u0) / 3, (y1 - y0) / 3], [0, (y1 - y0) / 3]], [n[0], 0, n[1]]);
    const box = (mat, u0, u1, y0, y1, o0, o1) => {
      face(mat, u0, u1, y0, y1, o1);
      for (const y of [y0, y1]) batch.quad(mat, [P(u0, y, o0), P(u1, y, o0), P(u1, y, o1), P(u0, y, o1)], UV, [0, y === y1 ? 1 : -1, 0]);
      for (const [u, k] of [[u0, -1], [u1, 1]]) batch.quad(mat, [P(u, y0, o0), P(u, y0, o1), P(u, y1, o1), P(u, y1, o0)], UV, [d[0] * k, 0, d[1] * k]);
    };
    // Lettering must read left to right for someone facing the wall
    const sign = (mat, mid, y, w, o) => {
      let u0 = mid - w / 2, u1 = mid + w / 2;
      if (n[1] * d[0] - n[0] * d[1] < 0) [u0, u1] = [u1, u0];
      batch.quad(mat, [P(u0, y, o), P(u1, y, o), P(u1, y + w / 4, o), P(u0, y + w / 4, o)], [[0, 1], [1, 1], [1, 0], [0, 0]], [n[0], 0, n[1]]);
    };
    return { len, d, P, face, box, sign };
  };

  for (const e of modelled(list)) {
    const f = data.layers.buildings.find(b => b.id === e.buildingId); if (!f) continue;
    const r = ringOf(f), m = e.model, fh = 3.3, h = m.floors * fh, ys = r.map(p => ground(...p)), base = Math.max(...ys), low = Math.min(...ys) - base - 0.3;
    batch.lift = base;
    const out = r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) > 0 ? 1 : -1;
    const cx = r.reduce((s, p) => s + p[0], 0) / r.length, cz = r.reduce((s, p) => s + p[1], 0) / r.length;
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.01, n = [(b[1] - a[1]) / l * out, -(b[0] - a[0]) / l * out];
      const w = frame(a, b, n), front = i === m.entranceEdge, mid = l / 2;
      w.face(paint(m.wall), 0, l, low, h, 0);
      const bays = Math.floor(l / 2.8);
      for (let k = 0; k < m.floors; k++) {
        w.box(paint('#f1ede2'), 0, l, (k + 1) * fh - 0.18, (k + 1) * fh, 0, 0.1);
        for (let j = 0; j < bays; j++) {
          const u = (j + 0.5) * l / bays, door = front && k === 0 && Math.abs(u - mid) < 1.6;
          if (door) continue;
          w.face(paint('#f1ede2'), u - 0.8, u + 0.8, k * fh + 0.85, k * fh + 2.65, 0.03);
          w.face(paint('#24333d', 0.75), u - 0.68, u + 0.68, k * fh + 0.97, k * fh + 2.53, 0.05);
          w.face(paint('#f1ede2'), u - 0.04, u + 0.04, k * fh + 0.97, k * fh + 2.53, 0.07);
        }
      }
      const top = h + (m.roofType === 'flat' ? 0 : Math.min(3, l * 0.3 + 1));
      batch.tri(paint(m.roof, 0.5), [[a[0], h, a[1]], [b[0], h, b[1]], [cx, top, cz]], [[0, 0], [l / 3, 0], [l / 6, 2]], [0, 1, 0]);
      if (m.roofType === 'flat') w.box(paint(m.wall), 0, l, h, h + 0.8, -0.2, 0.05);
      if (!front) return;
      w.face(paint('#4a2a14'), mid - Math.min(1.3, mid * 0.8), mid + Math.min(1.3, mid * 0.8), 0, 2.6, 0.06);
      const deep = m.portico && l > 6 ? 1.8 : 0;
      if (deep) { // entrance porch
        for (const u of [mid - 2.3, mid + 2.1]) w.box(paint('#f1ede2'), u, u + 0.22, low, 3, deep - 0.22, deep);
        w.box(paint('#f1ede2'), mid - 2.5, mid + 2.5, 3, 3.25, 0, deep + 0.1);
      }
      if (e.sign) w.sign(signMaterial(dev, e.sign, e.signUrdu), mid, 3.35, Math.min(9, l * 0.9), deep ? deep + 0.13 : 0.16);
    });
  }

  // Campus boundary wall along the mapped area, with a signed gate on the side nearest a road
  batch.lift = 0;
  const roads = data.layers.roads.flatMap(f => { const p = f.geometry.map(xz); return p.slice(1).map((q, i) => [p[i], q]); });
  for (const g of grounds) {
    const f = data.layers.other.find(o => o.id === g.area); if (!f) continue;
    const r = ringOf(f), out = r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) > 0 ? 1 : -1;
    const edges = r.map((a, i) => { const b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return { a, b, l, road: Math.min(...roads.map(s => segDist((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ...s)[0])) }; });
    const gate = edges.filter(e => e.l > 9).sort((x, y) => x.road - y.road)[0];
    for (const e of edges) {
      const n = [(e.b[1] - e.a[1]) / e.l * out, -(e.b[0] - e.a[0]) / e.l * out], steps = Math.ceil(e.l / 3);
      for (let k = 0; k < steps; k++) {
        const t0 = k / steps, t1 = (k + 1) / steps, at = t => [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t];
        const s = at(t0), q = at(t1), w = frame(s, q, n), y = ground((s[0] + q[0]) / 2, (s[1] + q[1]) / 2);
        if (e === gate && Math.abs((t0 + t1) / 2 - 0.5) * e.l < 3.5) continue;
        w.box(paint('#b0674a'), 0, w.len, y - 0.6, y + 1.6, -0.15, 0.15);
        w.box(paint('#d8d2c4'), 0, w.len, y + 1.6, y + 1.75, -0.2, 0.2);
      }
      if (e !== gate) continue;
      const w = frame(e.a, e.b, n), mid = e.l / 2, y = ground((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2);
      for (const u of [mid - 4, mid + 3.4]) w.box(paint('#a5563c'), u, u + 0.6, y - 0.5, y + 5.4, -0.3, 0.3);
      w.box(paint('#123a63'), mid - 3.4, mid + 3.4, y + 3.6, y + 5.4, -0.1, 0.1);
      w.sign(signMaterial(dev, g.sign, g.signUrdu), mid, y + 3.65, 6.8, 0.12);
    }
  }
  // Places without a chosen building: a signpost. A park gets a clock tower and fence sign
  for (const s of spots) {
    const [x, z] = s.at, y = ground(x, z), park = s.kind === 'park';
    const w = frame([x - 4, z], [x + 4, z], [0, 1]);
    for (const n of [1, -1]) {
      const face = frame(n > 0 ? [x - 4, z] : [x + 4, z], n > 0 ? [x + 4, z] : [x - 4, z], [0, n]);
      face.sign(signMaterial(dev, park ? 'I \u2665 BARAMULLA' : s.sign || s.name, s.signUrdu), 4, y + 1.4, 6, 0.1);
    }
    for (const u of [0.9, 6.9]) w.box(paint('#4a4f55'), u, u + 0.2, y - 0.5, y + 2.9, -0.06, 0.06);
    if (!park) continue;
    for (let u = -10; u <= 18; u += 1.2) w.box(paint('#2f4f3f'), u, u + 0.1, y - 0.5, y + 1.1, -0.05, 0.05); // fence
    const t = frame([x + 7, z], [x + 10, z], [0, 1]);
    t.box(paint('#d9c9a3'), 0, 3, y - 0.5, y + 9, -1.5, 1.5); t.box(paint('#8c3b32'), -0.3, 3.3, y + 9, y + 9.6, -1.8, 1.8);
    for (const o of [1.53, -1.53]) { t.face(paint('#ffffff'), 0.6, 2.4, y + 6.6, y + 8.4, o); t.face(paint('#111111'), 1.46, 1.54, y + 7.5, y + 8.2, o * 1.01); t.face(paint('#111111'), 1.5, 2.05, y + 7.46, y + 7.54, o * 1.01); }
  }
  return batch.build(app, true);
}

const LEVEL = { map: ['#12b886', 'mapped in OpenStreetMap, not checked on the ground'], web: ['#f08c00', 'UNVERIFIED: web coordinates only'], area: ['#f08c00', 'UNVERIFIED candidate'], none: ['#868e96', 'no location yet'], pin: ['#4dabf7', 'pinned by you'] };

export function createInspector(app, data, list, ground, geography) {
  const b0 = data.boundary, lat0 = (b0.south + b0.north) / 2, lon0 = (b0.west + b0.east) / 2;
  const latLon = (x, z) => `${(lat0 - z / 110574).toFixed(6)}, ${(lon0 + x / (111320 * Math.cos(lat0 * Math.PI / 180))).toFixed(6)}`;
  const all = data.layers.buildings.map(f => ({ id: f.id, r: ringOf(f) })).filter(b => b.r.length > 2);
  const names = Object.values(data.layers).flat().filter(f => f.lat !== undefined && f.tags.name).map(f => ({ name: f.tags.name, p: xz([f.lat, f.lon]) }));
  const el = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; };
  const flat = (r, g, b) => { const m = new pc.StandardMaterial(); m.diffuse = new pc.Color(0, 0, 0); m.emissive = new pc.Color(r, g, b); m.cull = pc.CULLFACE_NONE; m.useLighting = false; m.update(); return m; };
  const COLOURS = [['yellow', '#ffd400', flat(1, 0.83, 0)], ['blue', '#22d3ee', flat(0.13, 0.83, 0.93)], ['pink', '#f472b6', flat(0.96, 0.45, 0.71)], ['white', '#ffffff', flat(1, 1, 1)]];
  const beamMat = flat(1, 0.2, 0.15);
  function shape(points, mat) {
    const mesh = new pc.Mesh(app.graphicsDevice); mesh.setPositions(points); mesh.update();
    const e = new pc.Entity(); e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, mat)], castShadows: false }); app.root.addChild(e); return e;
  }
  // A vertical strip between a and c, from height y0 to y1
  const strip = (p, a, c, y0, y1) => p.push(a[0], y0, a[1], c[0], y0, c[1], c[0], y1, c[1], a[0], y0, a[1], c[0], y1, c[1], a[0], y1, a[1]);

  const idButton = el('button', 'position:fixed;right:20px;bottom:104px;width:68px;z-index:4;touch-action:none', 'ID');
  const findButton = el('button', 'position:fixed;right:100px;bottom:104px;width:68px;z-index:4;touch-action:none', 'Find');
  const panel = el('div', 'position:fixed;left:50%;transform:translateX(-50%);bottom:22px;max-width:46%;max-height:45%;overflow:auto;z-index:4;background:#000d;padding:8px;border-radius:8px;font-size:12px;display:none');
  const rows = el('div', 'user-select:text'), copy = el('button', '', 'Copy'); panel.append(rows, copy);
  const menu = el('div', 'position:fixed;left:8px;top:8px;bottom:8px;width:56%;overflow:auto;z-index:6;background:#000e;padding:8px;border-radius:8px;display:none;touch-action:pan-y');
  const nav = el('div', 'position:fixed;left:50%;transform:translateX(-50%);top:58px;max-width:44%;z-index:5;background:#000d;padding:6px 10px;border-radius:8px;display:none;align-items:center;gap:8px;font-size:12px');
  const arrow = el('span', 'display:inline-block;font-size:26px', '⬆'), label = el('span', ''), stop = el('button', 'padding:6px 10px', '✕');
  nav.append(arrow, label, stop); document.body.append(idButton, findButton, panel, menu, nav);

  const places = list.map(p => ({ ...p, pos: p.lat ? xz([p.lat, p.lon]) : null }));
  let on = false, key = '', marks = [], report = '', target = null, beam = null, last = [0, 0];
  const clearMarks = () => { marks.forEach(m => m.destroy()); marks = []; key = ''; };

  function select(p) {
    target = p; menu.style.display = 'none';
    if (beam) { beam.destroy(); beam = null; }
    nav.style.display = p ? 'flex' : 'none';
    geography.setTarget(p);
    if (!p) return;
    const [x, z] = p.pos, y = ground(x, z), v = [];
    strip(v, [x - 0.3, z], [x + 0.3, z], y, y + 60); strip(v, [x, z - 0.3], [x, z + 0.3], y, y + 60);
    beam = shape(v, beamMat);
  }
  function openMenu() {
    menu.textContent = '';
    const close = el('button', 'margin-bottom:6px', 'Close'); close.onclick = () => menu.style.display = 'none'; menu.append(close);
    const dist = p => p.pos ? Math.hypot(p.pos[0] - last[0], p.pos[1] - last[1]) : 1e9;
    for (const p of [...places].sort((a, c) => dist(a) - dist(c))) {
      const row = el('button', `display:block;width:100%;text-align:left;margin:4px 0;border-left:8px solid ${LEVEL[p.level][0]};font-weight:400;touch-action:pan-y`);
      row.textContent = `${p.name}\n${p.built || ''}\n${LEVEL[p.level][1]}${p.pos ? ' · ' + Math.round(dist(p)) + ' m' : ''}`;
      row.style.whiteSpace = 'pre-line'; row.disabled = !p.pos; row.onclick = () => select(p); menu.append(row);
    }
    menu.style.display = 'block'; menu.scrollTop = 0;
  }
  findButton.onpointerdown = () => menu.style.display === 'none' ? openMenu() : menu.style.display = 'none';
  stop.onpointerdown = () => select(null);
  idButton.onpointerdown = () => { on = !on; panel.style.display = on ? 'block' : 'none'; idButton.style.background = on ? '#8a6d00' : ''; if (!on) clearMarks(); };
  copy.onpointerdown = () => navigator.clipboard?.writeText(report + '\nMy pins: ' + JSON.stringify(readPins())).then(() => copy.textContent = 'Copied', () => copy.textContent = 'Press and hold the text to copy');
  geography.setPlaces(places.filter(p => p.pos).map(p => ({ ...p, colour: LEVEL[p.level][0] })));

  // Name a highlighted building, or the spot you are standing on
  const nameButton = el('button', 'margin-left:6px', 'Name it'), dialog = el('div', 'position:fixed;left:8px;top:8px;right:8px;z-index:9;background:#000f;padding:10px;border-radius:8px;display:none');
  panel.append(nameButton); document.body.append(dialog);
  nameButton.onclick = () => {
    const make = (label, options) => { const s = el('select', 'display:block;width:100%;margin:4px 0'); options.forEach(([v, t]) => s.add(new Option(t, v))); dialog.append(el('div', 'font-size:12px', label), s); return s; };
    dialog.textContent = ''; dialog.style.display = 'block';
    const found = key ? key.split(',') : [];
    const which = make('Which one?', [...found.map((id, i) => [id, COLOURS[i][0] + ' building']), ['', 'The spot where I stand']]);
    const place = make('Place', [...places.filter(p => !(p.built || '').startsWith('3D')).map(p => [p.name, p.name]), ['', 'Other (type below)']]);
    const other = el('input', 'display:block;width:96%'); other.placeholder = 'Name, if Other'; dialog.append(other);
    const kind = make('Type', Object.keys(STYLE).map(k => [k, k]));
    const save = el('button', '', 'Save and reload'), cancel = el('button', 'margin-left:8px', 'Cancel'), undo = el('button', 'margin-left:8px', 'Remove last pin');
    dialog.append(save, cancel, undo);
    cancel.onclick = () => dialog.style.display = 'none';
    const store = pins => { try { localStorage.setItem(PINS, JSON.stringify(pins)); location.reload(); } catch { save.textContent = 'This browser blocked saving'; } };
    undo.onclick = () => store(readPins().slice(0, -1));
    save.onclick = () => {
      const name = place.value || other.value.trim(); if (!name) { other.focus(); return; }
      const [lat, lon] = latLon(...last).split(', ').map(Number), b = all.find(q => q.id === which.value);
      const at = b ? latLon(b.r.reduce((s, q) => s + q[0], 0) / b.r.length, b.r.reduce((s, q) => s + q[1], 0) / b.r.length).split(', ').map(Number) : [lat, lon];
      store([...readPins().filter(p => p.name !== name), { name, kind: kind.value, buildingId: b?.id, lat: at[0], lon: at[1] }]);
    };
  };
  return {
    update(x, z, cam) {
      last = [x, z];
      if (target) {
        // The beam only guides from a distance; close up, the building itself is the landmark
        if (beam) beam.enabled = !(target.built || '').startsWith('3D') || Math.hypot(target.pos[0] - x, target.pos[1] - z) > 70;
        const dx = target.pos[0] - x, dz = target.pos[1] - z, d = Math.hypot(dx, dz);
        // Bearing to the place, minus the direction the camera is facing
        const turn = Math.atan2(dx, -dz) - Math.atan2(x - cam.x, -(z - cam.z));
        arrow.style.transform = `rotate(${turn * 180 / Math.PI}deg)`;
        label.textContent = `${target.name}: ${d < 25 ? 'you are at the listed point' : Math.round(d) + ' m in a straight line'}${target.level === 'map' ? '' : ' (unverified)'}`;
      }
      if (!on) return;
      const found = [];
      for (const b of all) {
        if (Math.abs(b.r[0][0] - x) > 150 || Math.abs(b.r[0][1] - z) > 150) continue;
        const d = inRing(x, z, b.r) ? 0 : Math.min(...b.r.map((a, i) => segDist(x, z, a, b.r[(i + 1) % b.r.length])[0]));
        if (d < 40) found.push({ b, d });
      }
      found.sort((a, c) => a.d - c.d); found.length = Math.min(found.length, 4);
      const now = found.map(f => f.b.id).join();
      if (now !== key || !rows.childNodes.length) {
        clearMarks(); key = now; rows.textContent = ''; copy.textContent = 'Copy';
        const lines = found.map(({ b, d }, i) => {
          const [word, css, mat] = COLOURS[i], v = [], base = Math.max(...b.r.map(q => ground(...q)));
          b.r.forEach((a, k) => { const c = b.r[(k + 1) % b.r.length]; for (const y of [0.5, 3.5]) strip(v, a, c, base + y, base + y + 0.25); });
          marks.push(shape(v, mat));
          const cx = b.r.reduce((s, q) => s + q[0], 0) / b.r.length, cz = b.r.reduce((s, q) => s + q[1], 0) / b.r.length;
          const inside = [...new Set([...names.filter(n => inRing(...n.p, b.r)).map(n => n.name)])].join('; ');
          const line = `${word}: ${b.id} at ${latLon(cx, cz)}${inside ? ' · map point inside: ' + inside : ''}`;
          rows.append(el('div', `color:${css};margin-bottom:3px`, line));
          return line;
        });
        if (!lines.length) rows.textContent = 'No building within 40 m';
        report = `${lines.join('\n') || 'No building within 40 m'}\nYou: ${latLon(x, z)}`;
      }
    }
  };
}
