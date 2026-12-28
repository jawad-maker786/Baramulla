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
  constructor() { this.tiles = new Map(); }
  tri(mat, p, uv, hint) {
    const [a, b, c] = p, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n); if (len < 1e-6) return;
    n = n.map(k => k / len);
    let order = [0, 1, 2];
    if (n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0) { order = [0, 2, 1]; n = n.map(k => -k); }
    const tx = Math.floor(a[0] / 200), tz = Math.floor(a[2] / 200), key = tx + ',' + tz;
    let t = this.tiles.get(key);
    if (!t) this.tiles.set(key, t = { x: tx * 200 + 100, z: tz * 200 + 100, mats: new Map() });
    let d = t.mats.get(mat);
    if (!d) t.mats.set(mat, d = { p: [], n: [], u: [] });
    for (const i of order) { d.p.push(...p[i]); d.n.push(...n); d.u.push(...uv[i]); }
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

const WIDTH = { trunk: 11, primary: 10, secondary: 9, tertiary: 7.5, residential: 5.5, unclassified: 5.5, service: 3.5 };
const UP = [0, 1, 0];

function ribbon(batch, mat, pts, width, height) {
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (!len) continue;
    const nx = -dz / len * width / 2, nz = dx / len * width / 2, ha = height(run), hb = height(run + len);
    batch.quad(mat, [[a[0] + nx, ha, a[1] + nz], [b[0] + nx, hb, b[1] + nz], [b[0] - nx, hb, b[1] - nz], [a[0] - nx, ha, a[1] - nz]],
      [[0, run / 8], [0, (run + len) / 8], [1, (run + len) / 8], [1, run / 8]], UP);
    run += len;
  }
  let at = 0;
  pts.forEach((c, i) => {
    if (i) at += Math.hypot(c[0] - pts[i - 1][0], c[1] - pts[i - 1][1]);
    const y = height(at) - 0.001, r = width / 2;
    for (let k = 0; k < 10; k++) {
      const a = k * Math.PI / 5, b = a + Math.PI / 5;
      batch.tri(mat, [[c[0], y, c[1]], [c[0] + Math.cos(a) * r, y, c[1] + Math.sin(a) * r], [c[0] + Math.cos(b) * r, y, c[1] + Math.sin(b) * r]], [[0.5, 0.5], [0.6, 0.5], [0.5, 0.6]], UP);
    }
  });
}
const length = p => p.reduce((s, q, i) => i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0, 0);
const lift = (d, total) => 0.12 + Math.max(0, Math.min(1, d / 10, (total - d) / 10)) * 1.6;

export function buildWorld(app, data) {
  const dev = app.graphicsDevice, batch = new Batch(), water = [], rivers = [], bridges = [], islands = [];
  const grass = material(dev, speckle('#667a45', 1800)), asphalt = material(dev, speckle('#45474a'));
  const path = material(dev, speckle('#8d8272')), blue = material(dev, speckle('#3f6f78', 300), 128, 0.75);
  const rail = material(dev, speckle('#a9a69d'));
  const all = data.layers.roads.flatMap(r => (r.geometry || []).filter(Boolean).map(xz));
  const low = i => Math.floor(all.reduce((m, p) => Math.min(m, p[i]), -2000) / 100) * 100 - 200;
  const high = i => Math.ceil(all.reduce((m, p) => Math.max(m, p[i]), 2000) / 100) * 100 + 200;
  for (let x = low(0); x < high(0); x += 100) for (let z = low(1); z < high(1); z += 100)
    batch.quad(grass, [[x, 0, z], [x + 100, 0, z], [x + 100, 0, z + 100], [x, 0, z + 100]], [[0, 0], [20, 0], [20, 20], [0, 20]], UP);

  for (const f of data.layers.waterways) {
    const area = f.tags.natural === 'water' || f.tags.waterway === 'riverbank';
    if (!area) continue;
    for (const g of rings(f)) {
      const r = g.filter(Boolean).map(xz);
      if (String(r[0]) === String(r[r.length - 1])) r.pop();
      if (r.length < 3) continue;
      water.push(r);
      for (const t of triangulate(r)) batch.tri(blue, t.map(p => [p[0], 0.06, p[1]]), t.map(p => [p[0] / 20, p[1] / 20]), UP);
    }
  }
  for (const f of data.layers.waterways) for (const m of f.members || []) {
    if (m.role !== 'inner' || !m.geometry) continue;
    const r = m.geometry.filter(Boolean).map(xz);
    if (r.length < 4 || String(r[0]) !== String(r[r.length - 1])) continue;
    r.pop(); islands.push(r);
    for (const t of triangulate(r)) batch.tri(grass, t.map(p => [p[0], 0.08, p[1]]), t.map(p => [p[0] / 5, p[1] / 5]), UP);
  }
  for (const f of data.layers.waterways) {
    if (!f.tags.waterway || !f.geometry || f.tags.waterway === 'riverbank') continue;
    const p = f.geometry.filter(Boolean).map(xz);
    // Width is an estimate unless OpenStreetMap supplies one
    const w = parseFloat(f.tags.width) || (f.tags.waterway === 'river' ? 70 : 4);
    for (let i = 1; i < p.length; i++) {
      const seg = [p[i - 1], p[i]], mx = (seg[0][0] + seg[1][0]) / 2, mz = (seg[0][1] + seg[1][1]) / 2;
      if (water.some(r => inside(mx, mz, r))) continue;
      rivers.push({ p: seg, w }); ribbon(batch, blue, seg, w, () => 0.05);
    }
  }
  data.layers.roads.forEach((f, n) => {
    if (!f.geometry) return;
    const p = f.geometry.filter(Boolean).map(xz), kind = f.tags.highway, w = WIDTH[kind] || 2;
    const bridge = f.tags.bridge && f.tags.bridge !== 'no', total = length(p), y = 0.1 + (n % 7) * 0.004;
    ribbon(batch, WIDTH[kind] ? asphalt : path, p, w, bridge ? d => lift(d, total) : () => y);
    if (!bridge) return;
    bridges.push({ p, w, total });
    let run = 0;
    for (let i = 1; i < p.length; i++) {
      const a = p[i - 1], b = p[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len;
      for (const s of [-w / 2, w / 2]) {
        const ha = lift(run, total), hb = lift(run + len, total);
        const A = [a[0] + nx * s, ha, a[1] + nz * s], B = [b[0] + nx * s, hb, b[1] + nz * s];
        for (const hint of [[nx, 0, nz], [-nx, 0, -nz]])
          batch.quad(rail, [A, B, [B[0], hb + 1, B[2]], [A[0], ha + 1, A[2]]], [[0, 0], [len / 3, 0], [len / 3, 1], [0, 1]], hint);
      }
      run += len;
    }
  });

  function bridgeAt(x, z) {
    for (const b of bridges) {
      let run = 0;
      for (let i = 1; i < b.p.length; i++) {
        const [d, t] = segDist(x, z, b.p[i - 1], b.p[i]), len = Math.hypot(b.p[i][0] - b.p[i - 1][0], b.p[i][1] - b.p[i - 1][1]);
        if (d < b.w / 2) return lift(run + t * len, b.total);
        run += len;
      }
    }
    return null;
  }
  const wet = (x, z) => !islands.some(r => inside(x, z, r)) && water.some(r => inside(x, z, r)) || rivers.some(r => r.p.some((q, i) => i && segDist(x, z, r.p[i - 1], q)[0] < r.w / 2));
  return { batch, bridgeAt, wet, water, islands };
}
