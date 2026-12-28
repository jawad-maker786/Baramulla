import * as pc from 'playcanvas';

export let lat0 = 34.202, lon0 = 74.348;
export const setOrigin = b => { lat0 = (b.south + b.north) / 2; lon0 = (b.west + b.east) / 2; };
export const xz = ([lat, lon]) => [(lon - lon0) * 111320 * Math.cos(lat0 * Math.PI / 180), (lat0 - lat) * 110574];

// Procedural texture painted on a canvas
export function material(device, paint, size = 128, gloss = 0.15) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  paint(c.getContext('2d'), size);
  const t = new pc.Texture(device, { width: size, height: size, format: pc.PIXELFORMAT_SRGBA8, mipmaps: true, anisotropy: 4 });
  t.addressU = t.addressV = pc.ADDRESS_REPEAT; t.setSource(c);
  const m = new pc.StandardMaterial();
  m.diffuseMap = t; m.useMetalness = true; m.metalness = 0; m.gloss = gloss; m.update();
  return m;
}
export const speckle = (base, n = 900) => (g, s) => {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? '#0002' : '#fff2'; g.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
};

// Collects triangles into 200 m tiles so distant tiles can be hidden
export class Batch {
  constructor(size = 200) { this.tiles = new Map(); this.size = size; this.lift = 0; }
  tri(mat, p, uv, hint, normals) {
    if (this.lift) p = p.map(q => [q[0], q[1] + this.lift, q[2]]);
    const [a, b, c] = p, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n); if (len < 1e-6) return;
    n = n.map(k => k / len);
    let order = [0, 1, 2];
    if (n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0) { order = [0, 2, 1]; n = n.map(k => -k); }
    const S = this.size, o = this.at || [p[0][0], p[0][2]], tx = Math.floor(o[0] / S), tz = Math.floor(o[1] / S), key = tx + ',' + tz;
    let t = this.tiles.get(key);
    if (!t) this.tiles.set(key, t = { x: (tx + 0.5) * S, z: (tz + 0.5) * S, mats: new Map() });
    let d = t.mats.get(mat);
    if (!d) t.mats.set(mat, d = { p: [], n: [], u: [] });
    for (const i of order) { d.p.push(...p[i]); d.n.push(...(normals ? normals[i] : n)); d.u.push(...uv[i]); }
  }
  quad(mat, p, uv, hint) {
    this.tri(mat, [p[0], p[1], p[2]], [uv[0], uv[1], uv[2]], hint);
    this.tri(mat, [p[0], p[2], p[3]], [uv[0], uv[2], uv[3]], hint);
  }
  build(app, shadows) {
    return [...this.tiles.values()].map(t => {
      const list = [...t.mats].map(([mat, d]) => {
        const mesh = new pc.Mesh(app.graphicsDevice);
        mesh.setPositions(d.p); mesh.setNormals(d.n); mesh.setUvs(0, d.u); mesh.update();
        return new pc.MeshInstance(mesh, mat);
      });
      const e = new pc.Entity();
      e.addComponent('render', { meshInstances: list, castShadows: shadows });
      app.root.addChild(e);
      return { e, x: t.x, z: t.z };
    });
  }
}

function inside(x, z, r) {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[i], [bx, bz] = r[j];
    if (az > z !== bz > z && x < (bx - ax) * (z - az) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}
export function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return [Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t), t];
}
// Join relation member ways into closed rings
export function rings(f) {
  if (f.geometry) return [f.geometry];
  const parts = (f.members || []).filter(m => m.geometry && m.role !== 'inner').map(m => m.geometry.filter(Boolean));
  const out = [];
  while (parts.length) {
    const r = parts.shift().slice();
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], end = String(r[r.length - 1]);
      if (String(p[0]) === end) r.push(...p.slice(1));
      else if (String(p[p.length - 1]) === end) r.push(...p.slice(0, -1).reverse());
      else continue;
      parts.splice(i, 1); i = -1;
    }
    out.push(r);
  }
  return out;
}
// Ear clipping for water polygons
function triangulate(r) {
  const idx = r.map((_, i) => i), out = [];
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let area = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length]; area += p[0] * q[1] - q[0] * p[1]; });
  if (area < 0) idx.reverse();
  let guard = r.length * r.length;
  for (let i = 0; idx.length > 2 && guard-- > 0; i++) {
    const n = idx.length, a = r[idx[i % n]], b = r[idx[(i + 1) % n]], c = r[idx[(i + 2) % n]];
    if (cross(a, b, c) <= 0) continue;
    if (idx.some(k => { const p = r[k]; return p !== a && p !== b && p !== c && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0; })) continue;
    out.push([a, b, c]); idx.splice((i + 1) % n, 1);
  }
  return out;
}

// Keep only the part of a ring that is inside the playable box
function clip(r, x0, z0, x1, z1) {
  for (const [axis, limit, sign] of [[0, x0, 1], [0, x1, -1], [1, z0, 1], [1, z1, -1]]) {
    const out = [];
    r.forEach((b, i) => {
      const a = r[(i + r.length - 1) % r.length], ina = (a[axis] - limit) * sign >= 0, inb = (b[axis] - limit) * sign >= 0;
      if (ina !== inb) { const t = (limit - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      if (inb) out.push(b);
    });
    r = out;
  }
  return r;
}
// Point-in-polygon that only tests edges crossing the point's 20 m row
function region(list) {
  const rows = new Map();
  list.forEach((r, n) => r.forEach((a, i) => {
    const b = r[(i + 1) % r.length];
    for (let k = Math.floor(Math.min(a[1], b[1]) / 20); k <= Math.floor(Math.max(a[1], b[1]) / 20); k++) {
      if (!rows.has(k)) rows.set(k, []);
      rows.get(k).push([a, b, n]);
    }
  }));
  return (x, z) => {
    const hit = new Set();
    for (const [a, b, n] of rows.get(Math.floor(z / 20)) || [])
      if (a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit.has(n) ? hit.delete(n) : hit.add(n);
    return hit.size > 0;
  };
}

const WIDTH = { trunk: 11, primary: 10, secondary: 9, tertiary: 7.5, residential: 5.5, unclassified: 5.5, service: 3.5 };
const UP = [0, 1, 0], STEP = 20;
const length = p => p.reduce((s, q, i) => i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0, 0);
// Split long segments so ribbons can follow the ground
const dense = p => p.flatMap((b, i) => {
  if (!i) return [b];
  const a = p[i - 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
  return Array.from({ length: n }, (_, k) => [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n]);
});

// height(x, z, distanceAlong) gives the surface the ribbon lies on
function ribbon(batch, mat, pts, width, height) {
  let run = 0;
  const p = dense(pts);
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (!len) continue;
    const nx = -dz / len * width / 2, nz = dx / len * width / 2;
    const at = (q, s, d) => [q[0] + nx * s, height(q[0] + nx * s, q[1] + nz * s, d), q[1] + nz * s];
    for (const [s0, s1] of [[-1, 0], [0, 1]])
      batch.quad(mat, [at(a, s0, run), at(b, s0, run + len), at(b, s1, run + len), at(a, s1, run)],
        [[(s0 + 1) / 2, run / 8], [(s0 + 1) / 2, (run + len) / 8], [(s1 + 1) / 2, (run + len) / 8], [(s1 + 1) / 2, run / 8]], UP);
    run += len;
  }
  // Round joints close the gaps at bends
  let d = 0;
  pts.forEach((c, i) => {
    if (i) d += Math.hypot(c[0] - pts[i - 1][0], c[1] - pts[i - 1][1]);
    const at = (x, z) => [x, height(x, z, d) - 0.01, z], r = width / 2;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, b = a + Math.PI / 4;
      batch.tri(mat, [at(c[0], c[1]), at(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r), at(c[0] + Math.cos(b) * r, c[1] + Math.sin(b) * r)], [[0.5, 0.5], [0.6, 0.5], [0.5, 0.6]], UP);
    }
  });
}

export function buildWorld(app, data, elevation) {
  const dev = app.graphicsDevice, batch = new Batch(800), water = [], islands = [], rivers = [], bridges = [];
  const M = (colour, n, gloss) => material(dev, speckle(colour, n), 512, gloss);
  const grass = M('#69753f', 16000), earth = M('#85745a', 16000), shingle = M('#9b9484', 20000), rock = M('#716c63', 14000);
  const asphalt = M('#4a4b4d', 14000), path = M('#8d8272', 14000), blue = M('#476f6c', 1500, 0.8), rail = M('#a9a69d', 3000);
  const wood = M('#3f5236', 20000), farRock = M('#7d8490', 6000), farWood = M('#566b6a', 9000), farField = M('#848b72', 6000);

  const bounds = data.boundary, [x0, z0] = xz([bounds.north, bounds.west]), [x1, z1] = xz([bounds.south, bounds.east]);
  const within = (x, z) => x > x0 - 400 && x < x1 + 400 && z > z0 - 400 && z < z1 + 400;
  // Water areas (outer rings), islands, and river centre lines not covered by an area
  for (const f of data.layers.waterways) {
    if (!(f.tags.natural === 'water' || f.tags.waterway === 'riverbank')) continue;
    for (const [list, out] of [[rings(f), water], [(f.members || []).filter(m => m.role === 'inner' && m.geometry).map(m => m.geometry), islands]])
      for (const g of list) {
        let r = g.filter(Boolean).map(xz);
        if (String(r[0]) === String(r[r.length - 1])) r.pop();
        r = clip(r, x0 - 400, z0 - 400, x1 + 400, z1 + 400);
        if (r.length > 2) out.push(r);
      }
  }
  const inWater = region(water), onIsland = region(islands);
  for (const f of data.layers.waterways) {
    if (!f.tags.waterway || !f.geometry || f.tags.waterway === 'riverbank') continue;
    const p = dense(f.geometry.filter(Boolean).map(xz)), w = parseFloat(f.tags.width) || (f.tags.waterway === 'river' ? 70 : 4);
    for (let i = 1; i < p.length; i++) if (within(...p[i]) && !inWater((p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2)) rivers.push({ a: p[i - 1], b: p[i], w, stream: f.tags.waterway !== 'river' });
  }

  // River surface: a gently sloping plane fitted to the elevation along the mapped water
  const samples = [...water.flat(), ...rivers.filter(r => !r.stream).map(r => r.a)].filter(p => within(...p));
  let plane = () => -1e4;
  if (samples.length) {
    const n = samples.length, H = samples.map(p => elevation.near(...p));
    const mx = samples.reduce((s, p) => s + p[0], 0) / n, mz = samples.reduce((s, p) => s + p[1], 0) / n;
    const sorted = [...H].sort((a, b) => a - b), mid = sorted[n >> 1];
    let xx = 1, zz = 1, xh = 0, zh = 0;
    samples.forEach((p, i) => { if (Math.abs(H[i] - mid) > 8) return; const dx = p[0] - mx, dz = p[1] - mz; xx += dx * dx; zz += dz * dz; xh += dx * (H[i] - mid); zh += dz * (H[i] - mid); });
    plane = (x, z) => mid + (x - mx) * xh / xx + (z - mz) * zh / zz;
  }
  const base = elevation.near(...xz([34.2080982, 74.3425554]));
  const level = (x, z) => plane(x, z) - base;
  // River segments sorted into 50 m cells so lookups stay fast
  const cells = new Map();
  for (const r of rivers) if (!r.stream)
    for (let i = Math.floor((Math.min(r.a[0], r.b[0]) - r.w / 2) / 50); i <= Math.floor((Math.max(r.a[0], r.b[0]) + r.w / 2) / 50); i++)
      for (let j = Math.floor((Math.min(r.a[1], r.b[1]) - r.w / 2) / 50); j <= Math.floor((Math.max(r.a[1], r.b[1]) + r.w / 2) / 50); j++) {
        const k = i + ',' + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(r);
      }
  const isWet = (x, z) => !onIsland(x, z) && (inWater(x, z) || (cells.get(Math.floor(x / 50) + ',' + Math.floor(z / 50)) || []).some(r => segDist(x, z, r.a, r.b)[0] < r.w / 2));

  // Terrain grid. Outer 200 m blends into the distant mesh so there is no seam
  const gx = x0 - 400, gz = z0 - 400, cols = Math.ceil((x1 - x0 + 800) / STEP) + 1, rows = Math.ceil((z1 - z0 + 800) / STEP) + 1;
  const H = new Float32Array(cols * rows), bank = new Float32Array(cols * rows).fill(99);
  const edges = [...water, ...islands].flatMap(r => r.map((a, i) => [a, r[(i + 1) % r.length], 0])).concat(rivers.filter(r => !r.stream).map(r => [r.a, r.b, r.w / 2]));
  for (const [a, b, half] of edges) {
    const reach = half + 30;
    for (let i = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reach - gx) / STEP)); i <= Math.min(cols - 1, Math.ceil((Math.max(a[0], b[0]) + reach - gx) / STEP)); i++)
      for (let j = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reach - gz) / STEP)); j <= Math.min(rows - 1, Math.ceil((Math.max(a[1], b[1]) + reach - gz) / STEP)); j++) {
        const d = segDist(gx + i * STEP, gz + j * STEP, a, b)[0] - half;
        if (d < bank[j * cols + i]) bank[j * cols + i] = d;
      }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = gx + i * STEP, z = gz + j * STEP, k = j * cols + i, edge = Math.min(i, j, cols - 1 - i, rows - 1 - j) * STEP;
    let h = elevation.near(x, z) - base;
    if (edge < 200) h = h * (edge / 200) + (elevation.far(x, z) - base) * (1 - edge / 200);
    if (isWet(x, z)) { h = level(x, z) - 2; bank[k] = 0; }
    else if (bank[k] < 25) { const t = Math.max(0, bank[k]) / 25; h = Math.max(level(x, z) + 0.5, level(x, z) + 0.5 + (h - level(x, z) - 0.5) * t); }
    H[k] = h;
  }
  // Same triangle split as the mesh, so anything placed with h() sits exactly on it
  function h(x, z) {
    const fx = (x - gx) / STEP, fz = (z - gz) / STEP, i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= cols - 1 || j >= rows - 1) return elevation.far(x, z) - base;
    const u = fx - i, v = fz - j, k = j * cols + i, a = H[k], b = H[k + 1], c = H[k + cols], d = H[k + cols + 1];
    return u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v;
  }
  const normal = (x, z) => { const nx = h(x - STEP, z) - h(x + STEP, z), nz = h(x, z - STEP) - h(x, z + STEP), ny = 2 * STEP, l = Math.hypot(nx, ny, nz); return [nx / l, ny / l, nz / l]; };
  const built = new Set();
  for (const f of data.layers.buildings) for (const p of f.geometry || []) { if (!p) continue; const [x, z] = xz(p); built.add(Math.floor(x / 40) + ',' + Math.floor(z / 40)); }
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const x = gx + i * STEP, z = gz + j * STEP;
    const q = [[x, z], [x + STEP, z], [x + STEP, z + STEP], [x, z + STEP]].map(([a, b], n) => [a, H[(j + (n > 1)) * cols + i + (n === 1 || n === 2)], b]);
    const slope = (Math.max(...q.map(p => p[1])) - Math.min(...q.map(p => p[1]))) / STEP;
    const mat = bank[j * cols + i] < 14 ? shingle : slope > 0.8 ? rock : built.has(Math.floor(x / 40) + ',' + Math.floor(z / 40)) ? earth : slope > 0.35 ? wood : grass;
    for (const t of [[0, 1, 2], [0, 2, 3]]) batch.tri(mat, t.map(n => q[n]), t.map(n => [q[n][0] / 16, q[n][2] / 16]), UP, t.map(n => normal(q[n][0], q[n][2])));
  }

  // Water surfaces. Small separate ponds sit at their own level
  for (const r of water) {
    const size = Math.max(...r.map(p => Math.hypot(p[0] - r[0][0], p[1] - r[0][1])));
    const own = Math.min(...r.map(p => elevation.near(...p))) - base;
    for (const t of triangulate(r)) batch.tri(blue, t.map(p => [p[0], size < 120 ? own + 0.3 : level(...p), p[1]]), t.map(p => [p[0] / 40, p[1] / 40]), UP);
  }
  for (const r of rivers) ribbon(batch, blue, [r.a, r.b], r.w, r.stream ? (x, z) => h(x, z) + 0.15 : (x, z) => level(x, z));

  data.layers.roads.forEach((f, n) => {
    if (!f.geometry) return;
    const p = f.geometry.filter(Boolean).map(xz), kind = f.tags.highway, w = WIDTH[kind] || 2, mat = WIDTH[kind] ? asphalt : path;
    const lift = 0.25 + (n % 7) * 0.006;
    if (!(f.tags.bridge && f.tags.bridge !== 'no')) {
      ribbon(batch, mat, p, w, (x, z) => (isWet(x, z) ? level(x, z) + 0.6 : h(x, z)) + lift);
      return;
    }
    // Bridge deck: straight between its two banks, raised clear of the water
    const total = length(p), a = h(...p[0]), b = h(...p[p.length - 1]);
    const deck = d => Math.max(a + (b - a) * d / total, level(...p[0]) + 3.5 * Math.max(0, Math.min(1, d / 15, (total - d) / 15))) + 0.3;
    ribbon(batch, mat, p, w, (x, z, d) => deck(d));
    bridges.push({ p, w, deck });
    let run = 0;
    const q = dense(p);
    for (let i = 1; i < q.length; i++) {
      const s = q[i - 1], e = q[i], len = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1, nx = -(e[1] - s[1]) / len, nz = (e[0] - s[0]) / len;
      for (const side of [-w / 2, w / 2]) {
        const A = [s[0] + nx * side, deck(run), s[1] + nz * side], B = [e[0] + nx * side, deck(run + len), e[1] + nz * side];
        for (const hint of [[nx, 0, nz], [-nx, 0, -nz]]) {
          batch.quad(rail, [[A[0], A[1] - 0.8, A[2]], [B[0], B[1] - 0.8, B[2]], B, A], [[0, 0], [len / 3, 0], [len / 3, 0.3], [0, 0.3]], hint);
          batch.quad(rail, [[A[0], A[1] + 0.8, A[2]], [B[0], B[1] + 0.8, B[2]], [B[0], B[1] + 1, B[2]], [A[0], A[1] + 1, A[2]]], [[0, 0], [len / 3, 0], [len / 3, 0.1], [0, 0.1]], hint);
        }
      }
      if (i % 6 === 3 && isWet(...e)) { // pier
        const c = [[-1.2, -1.2], [1.2, -1.2], [1.2, 1.2], [-1.2, 1.2]].map(([u, v]) => [e[0] + u, e[1] + v]);
        c.forEach((m, k) => { const o = c[(k + 1) % 4], y0 = level(...e) - 2, y1 = deck(run + len) - 0.8; batch.quad(rail, [[m[0], y0, m[1]], [o[0], y0, o[1]], [o[0], y1, o[1]], [m[0], y1, m[1]]], [[0, 0], [1, 0], [1, 2], [0, 2]], [(m[0] + o[0]) / 2 - e[0], 0, (m[1] + o[1]) / 2 - e[1]]); });
      }
      run += len;
    }
  });

  // Distant hills from real elevation, no exaggeration, about 12 km each way
  const far = new Batch(9000), R = 18000, F = 250;
  const fy = (x, z) => x > x0 - 400 && x < x1 + 400 && z > z0 - 400 && z < z1 + 400 ? h(x, z) - 4 : elevation.far(x, z) - base;
  if (elevation.real) for (let x = -R; x < R; x += F) for (let z = -R; z < R; z += F) {
    if (x > x0 - 200 && x + F < x1 + 200 && z > z0 - 200 && z + F < z1 + 200) continue;
    const q = [[x, z], [x + F, z], [x + F, z + F], [x, z + F]].map(([a, b]) => [a, fy(a, b), b]);
    const alt = q[0][1] + base, slope = (Math.max(...q.map(p => p[1])) - Math.min(...q.map(p => p[1]))) / F;
    const away = Math.hypot(x, z) > 5000;
    const mat = alt > 3200 || slope > 1 ? farRock : slope > 0.22 ? (away ? farWood : wood) : (away ? farField : grass);
    for (const t of [[0, 1, 2], [0, 2, 3]]) far.tri(mat, t.map(n => q[n]), t.map(n => [q[n][0] / 200, q[n][2] / 200]), UP);
  }
  for (const m of [farRock, farWood, farField]) { m.useFog = false; m.update(); }

  function bridgeAt(x, z) {
    for (const b of bridges) {
      let run = 0;
      for (let i = 1; i < b.p.length; i++) {
        const [d, t] = segDist(x, z, b.p[i - 1], b.p[i]), len = Math.hypot(b.p[i][0] - b.p[i - 1][0], b.p[i][1] - b.p[i - 1][1]);
        if (d < b.w / 2) return b.deck(run + t * len);
        run += len;
      }
    }
    return null;
  }
  return { batch, far, bridgeAt, wet: isWet, water, islands, h, base };
}
