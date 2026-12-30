// Verified landmarks (landmarks.json) and the building ID tool
import * as pc from 'playcanvas';
import { Batch, material, speckle, xz, segDist } from './world.js';

const ringOf = f => { const r = (f.geometry || (f.members || []).filter(m => m.role === 'outer').flatMap(m => m.geometry || [])).filter(Boolean).map(xz); if (r.length > 2 && String(r[0]) === String(r[r.length - 1])) r.pop(); return r; };
const inRing = (x, z, r) => r.reduce((hit, a, i) => { const b = r[(i + 1) % r.length]; return a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !hit : hit; }, false);

// Only entries that have a buildingId AND a "model" (filled from reference photos) replace a building
export const modelled = list => list.filter(e => e.buildingId && e.model);

export function buildLandmarks(app, data, list, ground) {
  const batch = new Batch(), dev = app.graphicsDevice, cache = new Map();
  const paint = (c, gloss = 0.15) => { if (!cache.has(c)) cache.set(c, material(dev, speckle(c, 700), 128, gloss)); return cache.get(c); };
  for (const e of modelled(list)) {
    const f = data.layers.buildings.find(b => b.id === e.buildingId); if (!f) continue;
    const r = ringOf(f), m = e.model, floors = m.floors || 2, fh = m.floorHeight || 3.2, h = floors * fh;
    const ys = r.map(p => ground(...p)), base = Math.max(...ys), low = Math.min(...ys) - base - 0.3;
    batch.lift = base;
    const area = r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0), out = area > 0 ? 1 : -1;
    const cx = r.reduce((s, p) => s + p[0], 0) / r.length, cz = r.reduce((s, p) => s + p[1], 0) / r.length;
    const front = m.entranceEdge || 0;
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.01, d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [d[1] * out, -d[0] * out];
      const face = (mat, u0, u1, y0, y1, o) => { const P = (u, y) => [a[0] + d[0] * u + n[0] * o, y, a[1] + d[1] * u + n[1] * o]; batch.quad(mat, [P(u0, y0), P(u1, y0), P(u1, y1), P(u0, y1)], [[0, 0], [(u1 - u0) / 3, 0], [(u1 - u0) / 3, (y1 - y0) / 3], [0, (y1 - y0) / 3]], [n[0], 0, n[1]]); };
      face(paint(m.wall || '#b9b4a8'), 0, len, low, h, 0);
      const bays = Math.floor(len / (m.bay || 3));
      for (let k = 0; k < floors; k++) for (let j = 0; j < bays; j++) {
        const u = (j + 0.5) * len / bays, door = i === front && k === 0 && j === bays >> 1;
        face(paint(m.trim || '#e8e4da'), u - 0.75, u + 0.75, k * fh + (door ? 0 : 0.85), k * fh + 2.55, 0.03);
        face(paint('#24333d', 0.7), u - 0.65, u + 0.65, k * fh + (door ? 0 : 0.95), k * fh + 2.45, 0.05);
      }
      const top = h + (m.roofType === 'flat' ? 0 : m.roofRise || 2.5);
      batch.tri(paint(m.roof || '#7d878c', 0.5), [[a[0], h, a[1]], [b[0], h, b[1]], [cx, top, cz]], [[0, 0], [len / 3, 0], [len / 6, 2]], [0, 1, 0]);
    });
  }
  return batch.build(app, true);
}

const LEVEL = { map: ['#12b886', 'mapped in OpenStreetMap, not checked on the ground'], web: ['#f08c00', 'UNVERIFIED: web coordinates only'], area: ['#f08c00', 'UNVERIFIED candidate'], none: ['#868e96', 'no location yet'] };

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
      row.textContent = `${p.name}\n${LEVEL[p.level][1]}${p.pos ? ' · ' + Math.round(dist(p)) + ' m' : ''}`;
      row.style.whiteSpace = 'pre-line'; row.disabled = !p.pos; row.onclick = () => select(p); menu.append(row);
    }
    menu.style.display = 'block'; menu.scrollTop = 0;
  }
  findButton.onpointerdown = () => menu.style.display === 'none' ? openMenu() : menu.style.display = 'none';
  stop.onpointerdown = () => select(null);
  idButton.onpointerdown = () => { on = !on; panel.style.display = on ? 'block' : 'none'; idButton.style.background = on ? '#8a6d00' : ''; if (!on) clearMarks(); };
  copy.onpointerdown = () => navigator.clipboard?.writeText(report).then(() => copy.textContent = 'Copied', () => copy.textContent = 'Press and hold the text to copy');
  geography.setPlaces(places.filter(p => p.pos).map(p => ({ ...p, colour: LEVEL[p.level][0] })));

  return {
    update(x, z, cam) {
      last = [x, z];
      if (target) {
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
