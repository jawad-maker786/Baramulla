import { Batch, material, speckle, xz, segDist, rings } from './world.js';

// Kashmiri-inspired facade: one texture tile = one bay (3 m) by one storey (3 m)
const facade = (wall, brick) => (g, s) => {
  speckle(wall, 700)(g, s);
  if (brick) { g.fillStyle = '#d8c3a8aa'; for (let y = 0; y < s; y += 8) { g.fillRect(0, y, s, 1); for (let x = y % 16; x < s; x += 16) g.fillRect(x, y, 1, 8); } }
  g.fillStyle = '#5a3821'; g.fillRect(0, s - 8, s, 8); g.fillRect(0, 0, 5, s); // timber bands (dhajji style)
  g.beginPath(); g.moveTo(34, 104); g.lineTo(34, 50); g.quadraticCurveTo(64, 18, 94, 50); g.lineTo(94, 104); g.fill();
  g.fillStyle = '#27343c'; g.fillRect(41, 52, 46, 45);
  g.strokeStyle = '#a77c50'; g.lineWidth = 2;
  for (let x = 41; x <= 87; x += 11.5) { g.beginPath(); g.moveTo(x, 52); g.lineTo(x, 97); g.stroke(); }
  g.strokeRect(41, 70, 46, 1);
};
const tin = colour => (g, s) => { speckle(colour, 500)(g, s); for (let x = 0; x < s; x += 16) { g.fillStyle = '#0005'; g.fillRect(x, 0, 3, s); g.fillStyle = '#fff5'; g.fillRect(x + 3, 0, 2, s); } };

export function buildBuildings(app, data) {
  const dev = app.graphicsDevice, batch = new Batch(), grid = new Map(), done = new Set();
  const walls = [facade('#9a4f38', true), facade('#d9cdb4'), facade('#b9a17c'), facade('#8d5a43', true)].map(p => material(dev, p));
  const roofs = ['#8c3b32', '#3f6b57', '#7d878c'].map(c => material(dev, tin(c), 128, 0.55));

  for (const f of data.layers.buildings) {
    // Multipolygon buildings: each outer part that is already a closed ring
    for (const g of rings(f)) {
      const r = g.filter(Boolean).map(xz);
      if (r.length < 4 || String(r[0]) !== String(r[r.length - 1])) continue;
      r.pop();
      done.add(f.id);
      const id = +f.id.split('/')[1];
      // Heights: from OSM tags where present, otherwise an estimate of 2 or 3 storeys
      const h = parseFloat(f.tags.height) || (parseFloat(f.tags['building:levels']) || 2 + id % 2) * 3;
      let area = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length]; area += p[0] * q[1] - q[0] * p[1]; });
      const out = area > 0 ? 1 : -1, wall = walls[id % walls.length], roof = roofs[id % roofs.length];
      // Ridge follows the longest wall
      let best = 0, ux = 1, uz = 0;
      r.forEach((a, i) => { const b = r[(i + 1) % r.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; ux = (b[0] - a[0]) / l; uz = (b[1] - a[1]) / l; } });
      const cx = r.reduce((s, p) => s + p[0], 0) / r.length, cz = r.reduce((s, p) => s + p[1], 0) / r.length;
      const along = r.map(p => (p[0] - cx) * ux + (p[1] - cz) * uz), across = r.map(p => Math.abs((p[1] - cz) * ux - (p[0] - cx) * uz));
      const half = Math.max(...across), lo = Math.min(...along) + half * 0.6, hi = Math.max(...along) - half * 0.6;
      const rise = Math.min(3.2, half * 0.7);
      const ridge = i => { const t = lo < hi ? Math.max(lo, Math.min(hi, along[i])) : (lo + hi) / 2; return [cx + ux * t, h + rise, cz + uz * t]; };
      const eave = p => { const dx = p[0] - cx, dz = p[1] - cz, l = Math.hypot(dx, dz) || 1; return [p[0] + dx / l * 0.45, h - 0.15, p[1] + dz / l * 0.45]; };
      r.forEach((a, i) => {
        const j = (i + 1) % r.length, b = r[j], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
        if (!len) return;
        const bays = Math.max(1, Math.round(len / 3)), floors = h / 3;
        batch.quad(wall, [[a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], h, b[1]], [a[0], h, a[1]]], [[0, 0], [bays, 0], [bays, floors], [0, floors]], [dz * out, 0, -dx * out]);
        const A = eave(a), B = eave(b), RA = ridge(i), RB = ridge(j), u = len / 2;
        batch.tri(roof, [A, B, RB], [[0, 0], [u, 0], [u, 2]], [0, 1, 0]);
        batch.tri(roof, [A, RB, RA], [[0, 0], [u, 2], [0, 2]], [0, 1, 0]);
        // Register the wall for collision in every 10 m cell it touches
        const seg = [a, b];
        for (let x = Math.floor(Math.min(a[0], b[0]) / 10) - 1; x <= Math.floor(Math.max(a[0], b[0]) / 10) + 1; x++)
          for (let z = Math.floor(Math.min(a[1], b[1]) / 10) - 1; z <= Math.floor(Math.max(a[1], b[1]) / 10) + 1; z++) {
            const k = x + ',' + z; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(seg);
          }
      });
    }
  }
  // Push a circle out of any nearby wall
  function collide(x, z, radius) {
    for (const [a, b] of grid.get(Math.floor(x / 10) + ',' + Math.floor(z / 10)) || []) {
      const [d, t] = segDist(x, z, a, b);
      if (d < radius && d > 1e-4) {
        const px = a[0] + (b[0] - a[0]) * t, pz = a[1] + (b[1] - a[1]) * t;
        x = px + (x - px) / d * radius; z = pz + (z - pz) / d * radius;
      }
    }
    return [x, z];
  }
  return { batch, collide, drawn: done.size };
}
