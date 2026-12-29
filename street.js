// Street level: shop signs, entrances, poles, wires, lights, footpaths, drains, stalls, walls
import { Batch, material, speckle, xz, segDist } from './world.js';

// Shop categories only: no real business names are claimed. [English, Urdu/Kashmiri, board, ink]
const SIGNS = [
  ['KANDUR · BAKERY', 'کاندُر', '#7a2e1d', '#ffe9b0'], ['MEDICAL STORE', 'میڈیکل اسٹور', '#f4f4ee', '#0b6b35'],
  ['GROCERY', 'کریانہ اسٹور', '#1d5c3a', '#ffffff'], ['CLOTH HOUSE', 'کپڑا گھر', '#4b2364', '#ffd9f0'],
  ['RESTAURANT', 'ریستوران', '#a3231f', '#fff3c4'], ['ELECTRONICS', 'الیکٹرانکس', '#12355e', '#8fe3ff'],
  ['BOOK DEPOT', 'کتاب گھر', '#efe3c2', '#59330f'], ['TAILORS', 'درزی خانہ', '#222a33', '#f2c14e'],
  ['HARDWARE', 'ہارڈویئر', '#d8891c', '#1c1c1c'], ['SWEETS', 'مٹھائی', '#f6c9d3', '#8a1238'],
  ['FOOTWEAR', 'جوتوں کی دکان', '#3b3b3b', '#ffffff'], ['MOBILE POINT', 'موبائل', '#0f7c8c', '#ffffff'],
  ['DRY FRUITS', 'خشک میوہ', '#6b4a1f', '#ffefc9'], ['SHAWL EMPORIUM', 'شال', '#5c1020', '#e8c98a'],
  ['TEA STALL', 'چائے', '#2f6b2a', '#fff7d6'], ['GENERAL STORE', 'جنرل اسٹور', '#1b3f8f', '#ffe14d']
];
const atlas = (g, s) => SIGNS.forEach(([en, ur, bg, ink], i) => {
  const w = s / 2, h = s / 8, x = (i % 2) * w, y = (i >> 1) * h;
  g.fillStyle = bg; g.fillRect(x, y, w, h); g.strokeStyle = ink; g.lineWidth = 9; g.strokeRect(x + 12, y + 12, w - 24, h - 24);
  g.fillStyle = ink; g.textAlign = 'center';
  g.font = `bold 100px ${i % 3 ? 'sans-serif' : 'serif'}`; g.direction = 'rtl'; g.fillText(ur, x + w / 2, y + 120, w - 60);
  g.direction = 'ltr'; g.font = `bold 78px ${i % 2 ? 'serif' : 'sans-serif'}`; g.fillText(en, x + w / 2, y + 218, w - 60);
});
const hash = n => { const x = Math.sin(n * 78.233) * 43758.5453; return x - Math.floor(x); };

export function buildStreet(app, data, world, houses) {
  const dev = app.graphicsDevice, batch = new Batch(150);
  const M = (c, n, gloss) => material(dev, speckle(c, n || 700), 128, gloss);
  const concrete = M('#a9a59b', 1400), dark = M('#2c2f31', 500, 0.4), wood = M('#74502e', 900), brick = M('#9c5a42', 1200);
  const red = M('#a53a30'), blue = M('#2d5f95'), yellow = M('#d59a26'), green = M('#4f7f35'), lamp = M('#fff2b8', 100, 0.7);
  const sign = material(dev, atlas, 2048, 0.1), goods = [red, yellow, green, wood];
  const UV = [[0, 0], [1, 0], [1, 1], [0, 1]];

  // A box from a local frame: origin o, direction d along it, normal n away from it
  function box(m, o, d, n, u0, u1, y0, y1, v0, v1) {
    const P = (u, y, v) => [o[0] + d[0] * u + n[0] * v, y, o[1] + d[1] * u + n[1] * v];
    batch.quad(m, [P(u0, y1, v0), P(u1, y1, v0), P(u1, y1, v1), P(u0, y1, v1)], UV, [0, 1, 0]);
    for (const [v, s] of [[v0, -1], [v1, 1]]) batch.quad(m, [P(u0, y0, v), P(u1, y0, v), P(u1, y1, v), P(u0, y1, v)], UV, [n[0] * s, 0, n[1] * s]);
    for (const [u, s] of [[u0, -1], [u1, 1]]) batch.quad(m, [P(u, y0, v0), P(u, y0, v1), P(u, y1, v1), P(u, y1, v0)], UV, [d[0] * s, 0, d[1] * s]);
  }
  // Text must read left to right for someone facing the wall
  function board(i, o, d, n, u0, u1, y0, y1, v) {
    const P = (u, y) => [o[0] + d[0] * u + n[0] * v, y, o[1] + d[1] * u + n[1] * v];
    if (n[1] * d[0] - n[0] * d[1] < 0) [u0, u1] = [u1, u0];
    const x = (i % 2) / 2, top = (i >> 1) / 8, bottom = top + 0.125;
    batch.quad(sign, [P(u0, y0), P(u1, y0), P(u1, y1), P(u0, y1)], [[x, bottom], [x + 0.5, bottom], [x + 0.5, top], [x, top]], [n[0], 0, n[1]]);
  }

  const chai = Object.values(data.layers).flat().filter(f => /noon ?chai|chai gali/i.test(f.tags.name || ''))
    .flatMap(f => (f.lat !== undefined ? [[f.lat, f.lon]] : (f.geometry || []).filter(Boolean)).map(xz));

  // Shops: one unit about every 3 m, each with its own sign and display
  for (const s of houses.shops) {
    const units = s.units, w = s.len / units, y = s.y, top = y + s.fh * 0.8;
    for (let k = 0; k < units; k++) {
      const u = k * w, r = hash(s.seed + k * 7), kind = chai.some(c => Math.hypot(c[0] - s.a[0], c[1] - s.a[1]) < 70) ? (k % 2 ? 14 : 0) : Math.floor(r * SIGNS.length);
      box(dark, s.a, s.d, s.n, u + 0.12, u + w - 0.12, top + 0.33, top + 0.99, 0.11, 0.15);
      board(kind, s.a, s.d, s.n, u + 0.18, u + w - 0.18, top + 0.37, top + 0.95, 0.17);
      box(concrete, s.a, s.d, s.n, u + 0.2, u + w - 0.2, y - 0.3, y + 0.12, 0, 0.55); // step
      box(concrete, s.a, s.d, s.n, u - 0.08, u + 0.08, y, top + 0.3, 0, 0.14); // pilaster
      if (r < 0.65) for (let c = 0; c < 3; c++) { // crates and produce outside
        const cu = u + 0.3 + c * (w - 0.9) / 2, cm = goods[Math.floor(hash(s.seed + k + c) * 4)];
        box(wood, s.a, s.d, s.n, cu, cu + 0.38, y + 0.1, y + 0.42, 0.55, 0.92);
        box(cm, s.a, s.d, s.n, cu + 0.05, cu + 0.33, y + 0.42, y + 0.55, 0.6, 0.87);
      }
    }
  }

  // Road lookup so nothing stands on a carriageway
  const width = f => ({ trunk: 11, primary: 10, secondary: 9, tertiary: 7.5, residential: 5.5, unclassified: 5.5, service: 3.5 }[f.tags.highway] || 2);
  const cells = new Map(), roads = data.layers.roads.filter(f => f.geometry).map(f => ({ f, w: width(f), p: f.geometry.filter(Boolean).map(xz) }));
  for (const r of roads) for (let i = 1; i < r.p.length; i++) {
    const a = r.p[i - 1], b = r.p[i];
    for (let x = Math.floor(Math.min(a[0], b[0]) / 40) - 1; x <= Math.floor(Math.max(a[0], b[0]) / 40) + 1; x++)
      for (let z = Math.floor(Math.min(a[1], b[1]) / 40) - 1; z <= Math.floor(Math.max(a[1], b[1]) / 40) + 1; z++) {
        const k = x + ',' + z; if (!cells.has(k)) cells.set(k, []); cells.get(k).push([a, b, r.w / 2, r]);
      }
  }
  const clear = (x, z, gap, own) => !(cells.get(Math.floor(x / 40) + ',' + Math.floor(z / 40)) || []).some(([a, b, h, r]) => r !== own && segDist(x, z, a, b)[0] < h + gap)
    && !world.wet(x, z) && world.bridgeAt(x, z) === null && Math.hypot(...houses.collide(x, z, gap).map((v, i) => v - [x, z][i])) < 0.01;

  let count = 0;
  for (const r of roads) {
    if (r.w < 3.5 || (r.f.tags.bridge && r.f.tags.bridge !== 'no')) continue;
    const main = r.w >= 7.5;
    let along = 0, last = null, next = 8;
    for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1], b = r.p[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!len) continue;
      const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-d[1], d[0]];
      // Footpath and drain on both sides of the main roads
      if (main) for (let u = 0; u < len; u += 4) for (const side of [1, -1]) {
        const mid = [a[0] + d[0] * (u + 2) + n[0] * side * (r.w / 2 + 1), a[1] + d[1] * (u + 2) + n[1] * side * (r.w / 2 + 1)];
        if (!clear(...mid, 0.4, r)) continue;
        const o = [a[0], a[1]], m = [n[0] * side, n[1] * side], end = Math.min(len, u + 4);
        const Q = (s, v, lift) => { const x = o[0] + d[0] * s + m[0] * v, z = o[1] + d[1] * s + m[1] * v; return [x, world.h(x, z) + lift, z]; };
        for (const [mat, v0, v1, lift] of [[dark, r.w / 2, r.w / 2 + 0.3, 0.29], [concrete, r.w / 2 + 0.3, r.w / 2 + 1.6, 0.42]])
          batch.quad(mat, [Q(u, v0, lift), Q(end, v0, lift), Q(end, v1, lift), Q(u, v1, lift)], [[0, 0], [1, 0], [1, 0.4], [0, 0.4]], [0, 1, 0]);
      }
      for (; next < along + len; next += 28) {
        const u = next - along, off = r.w / 2 + (main ? 1.9 : 0.8);
        const o = [a[0] + d[0] * u + n[0] * off, a[1] + d[1] * u + n[1] * off];
        if (!clear(...o, 0.25, r)) { last = null; continue; }
        const y = world.h(...o), top = [o[0], y + 7, o[1]];
        box(concrete, o, d, n, -0.11, 0.11, y - 0.3, y + 7.2, -0.11, 0.11);
        box(dark, o, d, n, -0.05, 0.05, y + 6.8, y + 6.9, -0.6, 0.6);
        if (main) { box(dark, o, d, n, -0.04, 0.04, y + 6, y + 6.08, -1.5, 0); box(lamp, o, d, n, -0.18, 0.18, y + 5.86, y + 6.02, -1.75, -1.35); }
        if (last && Math.hypot(top[0] - last[0], top[2] - last[2]) < 40) for (const v of [-0.5, 0.5]) { // sagging wires
          const A = [last[0] + n[0] * v, last[1] - 0.15, last[2] + n[1] * v], B = [top[0] + n[0] * v, top[1] - 0.15, top[2] + n[1] * v];
          const C = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2 - 0.45, (A[2] + B[2]) / 2];
          for (const [p, q] of [[A, C], [C, B]]) for (const face of [n, [-n[0], -n[1]]])
            batch.quad(dark, [p, q, [q[0], q[1] + 0.035, q[2]], [p[0], p[1] + 0.035, p[2]]], UV, [face[0], 0, face[1]]);
        }
        last = top; count++;
        // Vendor stall beside some stretches of main road
        const s = [o[0] + n[0] * 1.6 + d[0] * 4, o[1] + n[1] * 1.6 + d[1] * 4];
        if (main && hash(count) < 0.3 && houses.shops.some(h => Math.hypot(h.a[0] - s[0], h.a[1] - s[1]) < 14) && clear(...s, 1.3, null)) {
          const sy = world.h(...s), tarp = [red, blue, yellow, green][count % 4];
          box(wood, s, d, n, -1, 1, sy + 0.55, sy + 0.85, -0.5, 0.5);
          for (const pu of [-0.95, 0.95]) for (const pv of [-0.45, 0.45]) box(dark, s, d, n, pu - 0.03, pu + 0.03, sy, sy + 2.1, pv - 0.03, pv + 0.03);
          box(tarp, s, d, n, -1.2, 1.2, sy + 2.1, sy + 2.18, -0.75, 0.75);
          for (let c = 0; c < 6; c++) box(goods[(count + c) % 4], s, d, n, -0.9 + c * 0.3, -0.66 + c * 0.3, sy + 0.85, sy + 1.02, -0.3, 0.3);
        }
      }
      along += len;
    }
  }

  // Front boundary walls with a gate, only where there is free ground
  for (const h of houses.yards) {
    if (h.len < 6 || hash(h.seed) > 0.6) continue;
    for (let u = 0; u < h.len - 0.1; u += 2) {
      const end = Math.min(h.len, u + 2), x = h.a[0] + h.d[0] * (u + 1) + h.n[0] * 2.6, z = h.a[1] + h.d[1] * (u + 1) + h.n[1] * 2.6;
      if (!clear(x, z, 0.6, null)) continue;
      const y = world.h(x, z), gate = Math.abs(u + 1 - h.len / 2) <= 1;
      if (gate) for (let g = u; g < end; g += 0.22) box(dark, h.a, h.d, h.n, g, g + 0.05, y, y + 1.6, 2.57, 2.63);
      else { box(h.seed % 2 ? brick : concrete, h.a, h.d, h.n, u, end, y - 0.3, y + 1.2, 2.5, 2.7); box(concrete, h.a, h.d, h.n, u, end, y + 1.2, y + 1.3, 2.45, 2.75); }
    }
  }

  // Highway number boards, using the reference mapped on the road
  for (const r of roads) {
    if (!r.f.tags.ref || r.p.length < 2) continue;
    const [a, b] = r.p, len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-d[1], d[0]];
    const o = [a[0] + n[0] * (r.w / 2 + 2.2), a[1] + n[1] * (r.w / 2 + 2.2)];
    if (!clear(...o, 0.3, r)) continue;
    const y = world.h(...o);
    box(dark, o, n, d, -0.04, 0.04, y, y + 2.6, -0.04, 0.04);
    box(green, o, n, d, -0.7, 0.7, y + 1.9, y + 2.6, -0.06, 0.06);
  }
  return { tiles: batch.build(app, false), poles: count };
}
