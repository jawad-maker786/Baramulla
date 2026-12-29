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

export function createInspector(app, data, list, ground) {
  const origin = data.boundary, lat0 = (origin.south + origin.north) / 2, lon0 = (origin.west + origin.east) / 2;
  const latLon = (x, z) => `${(lat0 - z / 110574).toFixed(6)}, ${(lon0 + x / (111320 * Math.cos(lat0 * Math.PI / 180))).toFixed(6)}`;
  const all = data.layers.buildings.map(f => ({ id: f.id, tags: f.tags, r: ringOf(f) })).filter(b => b.r.length > 2);
  const names = Object.values(data.layers).flat().filter(f => f.lat !== undefined && f.tags.name).map(f => ({ name: f.tags.name, p: xz([f.lat, f.lon]) }));

  const button = document.createElement('button'), panel = document.createElement('div'), copy = document.createElement('button'), text = document.createElement('div');
  button.textContent = 'ID'; button.style.cssText = 'position:fixed;right:20px;bottom:104px;width:68px;z-index:4;touch-action:none';
  panel.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:22px;max-width:46%;z-index:4;background:#000d;padding:8px;border-radius:8px;font-size:12px;white-space:pre-wrap;user-select:text;display:none';
  copy.textContent = 'Copy';
  panel.append(text, copy); document.body.append(button, panel);
  let on = false, shown = null, outline = null, report = '';
  const yellow = new pc.StandardMaterial(); yellow.diffuse = new pc.Color(0, 0, 0); yellow.emissive = new pc.Color(1, 0.85, 0); yellow.cull = pc.CULLFACE_NONE; yellow.update();
  button.onpointerdown = () => { on = !on; panel.style.display = on ? 'block' : 'none'; button.style.background = on ? '#8a6d00' : ''; if (!on && outline) { outline.destroy(); outline = null; shown = null; } };
  copy.onpointerdown = () => { navigator.clipboard?.writeText(report).then(() => copy.textContent = 'Copied', () => copy.textContent = 'Press and hold the text to copy'); };

  // Yellow bands around the chosen building
  function highlight(b) {
    if (outline) outline.destroy();
    const p = [], base = Math.max(...b.r.map(q => ground(...q)));
    b.r.forEach((a, i) => { const c = b.r[(i + 1) % b.r.length]; for (const y of [base + 1, base + 4]) p.push(a[0], y, a[1], c[0], y, c[1], c[0], y + 0.25, c[1], a[0], y, a[1], c[0], y + 0.25, c[1], a[0], y + 0.25, a[1]); });
    const mesh = new pc.Mesh(app.graphicsDevice); mesh.setPositions(p); mesh.update();
    outline = new pc.Entity(); outline.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, yellow)], castShadows: false }); app.root.addChild(outline);
  }
  return {
    update(x, z) {
      if (!on) return;
      let best = 30, found = null;
      for (const b of all) {
        if (Math.abs(b.r[0][0] - x) > 150 || Math.abs(b.r[0][1] - z) > 150) continue;
        const d = inRing(x, z, b.r) ? 0 : Math.min(...b.r.map((a, i) => segDist(x, z, a, b.r[(i + 1) % b.r.length])[0]));
        if (d < best) { best = d; found = b; }
      }
      if (!found) { report = `No building within 30 m\nYou: ${latLon(x, z)}`; text.textContent = report; return; }
      if (found !== shown) { shown = found; copy.textContent = 'Copy'; highlight(found); }
      const cx = found.r.reduce((s, q) => s + q[0], 0) / found.r.length, cz = found.r.reduce((s, q) => s + q[1], 0) / found.r.length;
      const inside = names.filter(n => inRing(...n.p, found.r)).map(n => n.name);
      const entry = list.filter(e => e.buildingId === found.id).map(e => e.name);
      report = `Building ${found.id}\nCentre: ${latLon(cx, cz)}\nMapped name inside: ${[...new Set([...inside, ...entry])].join('; ') || 'none'}\nYou: ${latLon(x, z)}`;
      text.textContent = report;
    }
  };
}
