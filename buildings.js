import { Batch, material, speckle, xz, segDist, rings } from './world.js';

// Set to false to stop guessing shops beside main roads (the map data has no shops)
const GUESS_SHOPFRONTS = true;

const lines = (g, s, colour, step, w) => { g.fillStyle = colour; for (let y = 0; y < s; y += step) g.fillRect(0, y, s, w); };
const brick = base => (g, s) => {
  speckle(base, 1500)(g, s); lines(g, s, '#d6c4aaaa', 10, 2);
  for (let y = 0; y < s; y += 10) for (let x = y % 20; x < s; x += 20) g.fillRect(x, y, 2, 10);
};
const plaster = c => speckle(c, 1800);
const dhajji = (g, s) => { // timber frame with diagonal bracing and brick infill
  brick('#a5604a')(g, s); g.strokeStyle = '#4a2f1c'; g.lineWidth = 9;
  for (let i = 0; i < 2; i++) { const x = i * s / 2; g.strokeRect(x, 0, s / 2, s); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + s / 2, s / 2); g.lineTo(x, s); g.moveTo(x, s / 2); g.lineTo(x + s / 2, s / 2); g.stroke(); }
};
const wood = (g, s) => { speckle('#6b4327', 900)(g, s); g.fillStyle = '#2b170a88'; for (let x = 0; x < s; x += 16) g.fillRect(x, 0, 2, s); };
const tin = c => (g, s) => { speckle(c, 1200)(g, s); for (let x = 0; x < s; x += 20) { g.fillStyle = '#0005'; g.fillRect(x, 0, 4, s); g.fillStyle = '#fff5'; g.fillRect(x + 4, 0, 3, s); } lines(g, s, '#5a2a1555', 85, 2); };

// Atlas of openings, 4 across and 2 down
const openings = (g, s) => {
  const w = s / 4, h = s / 2;
  const cell = (i, frame, glass, cols, rows, arch) => {
    const x = (i % 4) * w, y = (i >> 2) * h;
    g.fillStyle = frame; g.fillRect(x, y, w, h);
    g.fillStyle = glass; g.beginPath();
    if (arch) { g.moveTo(x + 10, y + h - 10); g.lineTo(x + 10, y + 70); g.quadraticCurveTo(x + w / 2, y - 25, x + w - 10, y + 70); g.lineTo(x + w - 10, y + h - 10); }
    else g.rect(x + 10, y + 10, w - 20, h - 20);
    g.fill(); g.fillStyle = frame;
    for (let c = 1; c < cols; c++) g.fillRect(x + c * w / cols - 2, y + 40, 4, h - 50);
    for (let r = 1; r < rows; r++) g.fillRect(x + 8, y + r * h / rows, w - 16, 4);
  };
  cell(0, '#5a3418', '#1f2d36', 5, 10, true);   // arched lattice (pinjrakari style)
  cell(1, '#3f5a46', '#202a30', 2, 3);          // shuttered wooden window
  cell(2, '#d9d9d6', '#49708a', 3, 1);          // modern sliding window
  cell(3, '#7a7a76', '#38586d', 4, 2);          // metal grille window
  cell(4, '#e3d9c4', '#24323b', 3, 5, true);    // tall public window
  cell(5, '#4a2a14', '#6e4424', 2, 3);          // wooden door
  cell(6, '#55595c', '#8b9196', 1, 16);         // rolling shutter
  cell(7, '#2d2d2d', '#5d8598', 3, 1);          // glass shopfront
};

const hash = n => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

export function buildBuildings(app, data, ground, side = () => null, skip = new Set()) {
  const shops = [], yards = [];
  let drop = 0;
  const dev = app.graphicsDevice, batch = new Batch(), detail = new Batch(), lod = new Batch(), grid = new Map(), done = new Set(), types = {};
  const M = (paint, gloss) => material(dev, paint, paint === openings ? 512 : 256, gloss);
  const mat = {
    brick: M(brick('#9a4b34')), oldBrick: M(brick('#8a6248')), cream: M(plaster('#dccfae')), white: M(plaster('#e4e2da')),
    pink: M(plaster('#c99a88')), grey: M(plaster('#a9a8a2')), dhajji: M(dhajji), wood: M(wood), open: M(openings, 0.55),
    red: M(tin('#8a3a30'), 0.5), green: M(tin('#3e6a54'), 0.5), silver: M(tin('#8f989c'), 0.65)
  };
  const roads = [];
  for (const f of data.layers.roads) {
    const p = (f.geometry || []).filter(Boolean).map(xz), main = /trunk|primary|secondary|tertiary/.test(f.tags.highway);
    for (let i = 1; i < p.length; i++) roads.push({ a: p[i - 1], b: p[i], main });
  }
  const cells = new Map();
  for (const s of roads)
    for (let i = Math.floor(Math.min(s.a[0], s.b[0]) / 60) - 1; i <= Math.floor(Math.max(s.a[0], s.b[0]) / 60) + 1; i++)
      for (let j = Math.floor(Math.min(s.a[1], s.b[1]) / 60) - 1; j <= Math.floor(Math.max(s.a[1], s.b[1]) / 60) + 1; j++) {
        const k = i + ',' + j; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(s);
      }
  const tagged = (data.layers.other || []).filter(f => f.tags.amenity).map(f => {
    const g = f.lat !== undefined ? [[f.lat, f.lon]] : (f.geometry || []).filter(Boolean);
    if (!g.length) return null;
    const p = g.map(xz);
    return { tags: f.tags, x: p.reduce((s, q) => s + q[0], 0) / p.length, z: p.reduce((s, q) => s + q[1], 0) / p.length };
  }).filter(Boolean);

  const centres = data.layers.buildings.flatMap(f => f.geometry ? [xz(f.geometry[0])] : []);
  const crowd = p => centres.filter(c => Math.abs(c[0] - p[0]) < 35 && Math.abs(c[1] - p[1]) < 35).length;

  function classify(tags, r, area, seed, roadDist) {
    const inside = (x, z) => r.reduce((hit, a, i) => { const b = r[(i + 1) % r.length]; return a[1] > z !== b[1] > z && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !hit : hit; }, false);
    const t = { ...tags, ...(tagged.find(q => inside(q.x, q.z)) || {}).tags };
    const all = `${t.building} ${t.amenity}`;
    if (/mosque|temple|church|gurdwara|shrine|place_of_worship/.test(all)) return 'worship';
    if (/school|college|university|hospital|public|government|civic|office|police|bank|clinic/.test(all)) return 'public';
    if (/commercial|retail|shop|market/.test(all)) return 'shop';
    if (/apartments|hotel/.test(all)) return 'apartment';
    if (GUESS_SHOPFRONTS && roadDist < 16 && crowd(r[0]) >= 6 && area < 260 && hash(seed + 1) < 0.75) return 'shop';
    if (area > 260) return 'apartment';
    // Town character: more traditional styles on the old-town bank, more modern ones across the river
    const s = side(r[0][0], r[0][1]);
    const mix = s === 'old' ? ['taq', 'taq', 'dhajji', 'dhajji', 'dhajji', 'concrete', 'modern'] : s === 'new' ? ['modern', 'modern', 'modern', 'concrete', 'concrete', 'dhajji', 'taq'] : ['taq', 'dhajji', 'modern', 'concrete'];
    return mix[Math.floor(hash(seed) * mix.length)];
  }

  function building(r, f, seed) {
    let area = 0; r.forEach((p, i) => { const q = r[(i + 1) % r.length]; area += p[0] * q[1] - q[0] * p[1]; });
    const out = area > 0 ? 1 : -1; area = Math.abs(area / 2);
    const edges = r.map((a, i) => {
      const b = r[(i + 1) % r.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 0.01;
      const d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [d[1] * out, -d[0] * out];
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      let road = 1e9, main = 1e9;
      for (const s of cells.get(Math.floor(mx / 60) + ',' + Math.floor(mz / 60)) || []) { const k = segDist(mx, mz, s.a, s.b)[0]; if (k < road) road = k; if (s.main && k < main) main = k; }
      return { a, b, i, len, d, n, road, main };
    });
    const usable = edges.filter(e => e.len > 3);
    const front = (usable.length ? usable : edges).reduce((x, y) => y.road < x.road ? y : x);
    const type = classify(f.tags, r, area, seed, Math.min(...edges.map(e => e.main)));
    types[type] = (types[type] || 0) + 1;

    const pick = (list, k) => mat[list[Math.floor(hash(seed + k) * list.length)]];
    const S = {
      taq:       { floors: hash(seed + 2) < 0.5 ? 2 : 3, fh: 2.8, wall: ['oldBrick', 'brick'], win: 0, ww: 0.95, wh: 1.7, bay: 1.9, roof: 'hip' },
      dhajji:    { floors: 2, fh: 2.6, wall: ['dhajji'], win: 1, ww: 0.85, wh: 1.15, bay: 2.3, roof: 'gable' },
      modern:    { floors: 2, fh: 3.1, wall: ['cream', 'pink', 'white'], win: 2, ww: 1.7, wh: 1.35, bay: 3.2, roof: hash(seed + 3) < 0.5 ? 'hip' : 'gable' },
      concrete:  { floors: 3 + (hash(seed + 2) < 0.35), fh: 3, wall: ['grey', 'cream', 'white'], win: 3, ww: 1.3, wh: 1.3, bay: 2.7, roof: 'flat' },
      shop:      { floors: 2 + (hash(seed + 2) < 0.4), fh: 3, wall: ['brick', 'cream', 'grey'], win: hash(seed + 3) < 0.5 ? 1 : 2, ww: 1.1, wh: 1.4, bay: 2.6, roof: 'flat' },
      apartment: { floors: 4, fh: 3, wall: ['white', 'pink', 'brick'], win: 2, ww: 1.5, wh: 1.5, bay: 3, roof: 'hip' },
      public:    { floors: 2, fh: 3.8, wall: ['brick', 'cream'], win: 4, ww: 1.2, wh: 2.5, bay: 2.8, roof: 'hip' },
      worship:   { floors: 2, fh: 3.5, wall: ['white', 'brick'], win: 4, ww: 1.1, wh: 2.3, bay: 2.6, roof: 'tier' }
    }[type];
    const old = side(r[0][0], r[0][1]) === 'old';
    if (type === 'shop') { S.bay = old ? 2.3 : 3.5; S.ww = old ? 0.9 : 1.3; if (old && hash(seed + 8) < 0.7) S.floors = 3; }
    const floors = Math.max(1, Math.round(parseFloat(f.tags['building:levels']) || S.floors));
    const h = parseFloat(f.tags.height) || floors * S.fh, fh = h / floors;
    const wall = pick(S.wall, 4), roof = pick(['red', 'green', 'silver'], 5);
    // Distant version: same footprint, height and colours, no windows or small parts
    const tx = r.reduce((s, p) => s + p[0], 0) / r.length, tz = r.reduce((s, p) => s + p[1], 0) / r.length;
    batch.at = detail.at = lod.at = [tx, tz]; lod.lift = batch.lift;
    const flat = S.roof === 'flat', top2 = h + (flat ? 0 : Math.min(2.5, Math.sqrt(area) * 0.18));
    for (const q of edges) {
      lod.quad(wall, [[q.a[0], drop, q.a[1]], [q.b[0], drop, q.b[1]], [q.b[0], h, q.b[1]], [q.a[0], h, q.a[1]]], [[0, 0], [q.len / 3, 0], [q.len / 3, h / 3], [0, h / 3]], [q.n[0], 0, q.n[1]]);
      lod.tri(flat ? mat.grey : roof, [[q.a[0], h, q.a[1]], [q.b[0], h, q.b[1]], [tx, top2, tz]], [[0, 0], [q.len / 3, 0], [q.len / 6, 1]], [0, 1, 0]);
    }
    const P = (e, u, y, o) => [e.a[0] + e.d[0] * u + e.n[0] * o, y, e.a[1] + e.d[1] * u + e.n[1] * o];
    const face = (b, m, e, u0, u1, y0, y1, o, uv) => b.quad(m, [P(e, u0, y0, o), P(e, u1, y0, o), P(e, u1, y1, o), P(e, u0, y1, o)],
      uv || [[u0 / 3, y0 / 3], [u1 / 3, y0 / 3], [u1 / 3, y1 / 3], [u0 / 3, y1 / 3]], [e.n[0], 0, e.n[1]]);
    const open = (e, cell, u, y, w, ht, o = 0.04) => {
      const x = (cell % 4) / 4, v = cell < 4 ? 0 : 0.5; // row 0 of the atlas is at v = 0
      face(batch, mat.open, e, u - w / 2, u + w / 2, y, y + ht, o, [[x, v + 0.5], [x + 0.25, v + 0.5], [x + 0.25, v], [x, v]]);
    };
    const box = (b, m, e, u0, u1, y0, y1, o0, o1) => {
      face(b, m, e, u0, u1, y0, y1, o1);
      for (const y of [y0, y1]) b.quad(m, [P(e, u0, y, o0), P(e, u1, y, o0), P(e, u1, y, o1), P(e, u0, y, o1)], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, y === y1 ? 1 : -1, 0]);
      for (const [u, s] of [[u0, -1], [u1, 1]]) b.quad(m, [P(e, u, y0, o0), P(e, u, y0, o1), P(e, u, y1, o1), P(e, u, y1, o0)], [[0, 0], [1, 0], [1, 1], [0, 1]], [e.d[0] * s, 0, e.d[1] * s]);
    };

    for (const e of edges) {
      if (drop < -0.05) face(batch, mat.grey, e, 0, e.len, drop - 0.3, 0, 0.02); // stone foundation down to the slope
      face(batch, wall, e, 0, e.len, 0, h, 0);
      face(batch, mat.grey, e, 0, e.len, 0, 0.45, 0.03); // stone plinth
      if (e.len < 1.6) continue;
      const bays = Math.max(1, Math.floor(e.len / S.bay)), step = e.len / bays;
      for (let k = 0; k < floors; k++) {
        const y = k * fh;
        // String courses: timber on traditional houses, concrete slabs elsewhere
        if (k) box(detail, type === 'taq' || type === 'dhajji' ? mat.wood : mat.white, e, 0, e.len, y - 0.08, y + 0.08, 0, 0.09);
        for (let j = 0; j < bays; j++) {
          const u = (j + 0.5) * step, w = Math.min(S.ww, step * 0.82);
          if (e === front && k === 0) {
            if (type === 'shop') { open(e, hash(seed + j) < 0.5 ? 6 : 7, u, 0.05, step * 0.9, fh * 0.76); continue; }
            if (j === bays >> 1) {
              open(e, 5, u, 0.05, type === 'public' || type === 'worship' ? 1.9 : 1.1, Math.min(2.5, fh * 0.85));
              box(detail, mat.grey, e, u - 1, u + 1, 0, 0.22, 0, 0.7); // step
              continue;
            }
          }
          const sill = y + Math.max(0.5, (fh - S.wh) / 2), ht = Math.min(S.wh, fh - 0.6);
          open(e, S.win, u, sill, w, ht);
          box(detail, type === 'taq' ? mat.wood : mat.white, e, u - w / 2 - 0.1, u + w / 2 + 0.1, sill - 0.1, sill, 0, 0.16);
          box(detail, mat.wood, e, u - w / 2 - 0.08, u + w / 2 + 0.08, sill + ht, sill + ht + 0.12, 0, 0.12);
        }
        if (type === 'taq') for (let j = 0; j <= bays; j++) box(detail, mat.brick, e, Math.max(0, j * step - 0.18), Math.min(e.len, j * step + 0.18), y, y + fh, 0, 0.14); // masonry piers
      }
      if (S.roof === 'flat') box(batch, wall, e, 0, e.len, h, h + (type === 'shop' && e === front ? 1.3 : 0.7), -0.2, 0.05); // parapet
    }

    const e = front, mid = e.len / 2, top = (floors - 1) * fh;
    if (e.len > 3.5) {
      const w = Math.min(e.len * 0.6, 3.4), u0 = mid - w / 2, u1 = mid + w / 2;
      if ((type === 'taq' || type === 'dhajji') && floors > 1) { // zoon dub: timber bay balcony
        box(batch, mat.wood, e, u0, u1, top, top + 0.55, 0, 0.9);
        for (let i = 0; i < 3; i++) open(e, 0, u0 + (i + 0.5) * w / 3, top + 0.55, w / 3 - 0.08, fh - 0.8, 0.82);
        for (let i = 0; i <= 3; i++) box(batch, mat.wood, e, u0 + i * w / 3 - 0.06, u0 + i * w / 3 + 0.06, top + 0.55, h - 0.15, 0.72, 0.9);
        box(batch, roof, e, u0 - 0.3, u1 + 0.3, h - 0.25, h - 0.05, 0, 1.2);
        for (const u of [u0 + 0.2, u1 - 0.2]) box(detail, mat.wood, e, u - 0.08, u + 0.08, top - 0.5, top, 0, 0.6);
      }
      if (type === 'modern' || type === 'apartment') for (let k = 1; k < floors; k++) { // open balconies with railings
        const y = k * fh;
        box(batch, mat.white, e, u0, u1, y - 0.14, y, 0, 1.1);
        box(detail, mat.wood, e, u0, u1, y + 0.95, y + 1.05, 1.02, 1.1);
        for (let u = u0; u <= u1; u += 0.4) box(detail, mat.grey, e, u - 0.025, u + 0.025, y, y + 0.95, 1.04, 1.08);
      }
      if (type === 'modern') { // entrance porch
        for (const u of [u0 + 0.15, u1 - 0.15]) box(batch, mat.white, e, u - 0.12, u + 0.12, 0, fh, 0.85, 1.09);
      }
      if (type === 'public') { // columned entrance portico
        for (let i = 0; i < 4; i++) box(batch, mat.white, e, u0 + i * (w - 0.3) / 3, u0 + i * (w - 0.3) / 3 + 0.3, 0, h - 0.4, 1.3, 1.6);
        box(batch, mat.white, e, u0 - 0.2, u1 + 0.2, h - 0.4, h, 0, 1.75);
      }
    }
    const site = { a: e.a, d: e.d, n: e.n, len: e.len, y: batch.lift, fh, seed, units: Math.max(1, Math.floor(e.len / S.bay)) };
    if (type === 'shop') shops.push(site);
    if (type === 'modern' || type === 'public') yards.push(site);
    if (type === 'shop') { // awning and signboard backing
      const y = fh * 0.8;
      batch.quad(pick(['red', 'green', 'silver'], 6), [P(e, 0, y + 0.3, 0), P(e, e.len, y + 0.3, 0), P(e, e.len, y - 0.15, 1.2), P(e, 0, y - 0.15, 1.2)], [[0, 0], [e.len / 3, 0], [e.len / 3, 0.5], [0, 0.5]], [0, 1, 0]);
      box(batch, pick(['white', 'cream', 'pink'], 7), e, 0.2, e.len - 0.2, y + 0.35, y + 0.95, 0, 0.12);
    }

    // Roofs
    const cx = r.reduce((s, p) => s + p[0], 0) / r.length, cz = r.reduce((s, p) => s + p[1], 0) / r.length;
    if (S.roof === 'flat') {
      // Fan from the centre: exact for simple footprints
      for (const q of edges) batch.tri(mat.grey, [[q.a[0], h, q.a[1]], [q.b[0], h, q.b[1]], [cx, h, cz]], [[0, 0], [1, 0], [0.5, 1]], [0, 1, 0]);
      const at = { a: [cx, cz], d: front.d, n: front.n };
      if (area > 45) {
        box(batch, wall, at, -1.2, 1.2, h, h + 2.2, -1.2, 0.8); face(batch, wall, { a: P(at, 1.2, 0, -1.2).filter((_, i) => i !== 1), d: [-at.d[0], -at.d[1]], n: [-at.n[0], -at.n[1]] }, 0, 2.4, h, h + 2.2, 0); // stair room
        box(detail, mat.silver, at, 1.6, 2.7, h + 0.4, h + 1.6, -0.5, 0.5); // water tank
      }
      return;
    }
    const long = edges.reduce((x, y) => y.len > x.len ? y : x), [ux, uz] = long.d;
    const along = p => (p[0] - cx) * ux + (p[1] - cz) * uz;
    const half = Math.max(...r.map(p => Math.abs((p[1] - cz) * ux - (p[0] - cx) * uz)));
    const gable = S.roof === 'gable', inset = gable ? 0 : half * (S.roof === 'tier' ? 1.4 : 0.8);
    const lo = Math.min(...r.map(along)) + inset, hi = Math.max(...r.map(along)) - inset;
    const rise = Math.min(4, half * (type === 'taq' || gable ? 0.85 : 0.6));
    const ridge = (p, y) => { const t = lo < hi ? Math.max(lo, Math.min(hi, along(p))) : (lo + hi) / 2; return [cx + ux * t, y, cz + uz * t]; };
    const eave = (p, k, y) => { const dx = p[0] - cx, dz = p[1] - cz, l = Math.hypot(dx, dz) || 1; return [cx + dx * k + dx / l * 0.55, y, cz + dz * k + dz / l * 0.55]; };
    const slope = (k, y, up) => {
      for (const q of edges) {
        const A = eave(q.a, k, y), B = eave(q.b, k, y), RA = ridge(q.a, up), RB = ridge(q.b, up);
        if (gable && Math.hypot(RA[0] - RB[0], RA[2] - RB[2]) < 0.3) {
          batch.tri(wall, [[q.a[0], h, q.a[1]], [q.b[0], h, q.b[1]], RA], [[0, 0], [q.len / 3, 0], [q.len / 6, rise / 3]], [q.n[0], 0, q.n[1]]);
          continue;
        }
        batch.tri(roof, [A, B, RB], [[0, 0], [q.len / 3, 0], [q.len / 3, 1]], [0, 1, 0]);
        batch.tri(roof, [A, RB, RA], [[0, 0], [q.len / 3, 1], [0, 1]], [0, 1, 0]);
        detail.quad(mat.wood, [[A[0], A[1] - 0.2, A[2]], [B[0], B[1] - 0.2, B[2]], B, A], [[0, 0], [q.len / 3, 0], [q.len / 3, 0.1], [0, 0.1]], [q.n[0], 0, q.n[1]]); // timber eave board
      }
    };
    if (S.roof === 'tier') { // stacked pyramid roof with finial, only for mapped places of worship
      slope(1, h, h + rise);
      const c = { a: [cx, cz], d: front.d, n: front.n };
      box(batch, mat.wood, c, -0.9, 0.9, h + rise * 0.6, h + rise + 1.2, -0.9, 0.9);
      box(batch, roof, c, -1.3, 1.3, h + rise + 1.2, h + rise + 1.4, -1.3, 1.3);
      box(batch, roof, c, -0.5, 0.5, h + rise + 1.4, h + rise + 2.6, -0.5, 0.5);
      box(batch, mat.silver, c, -0.08, 0.08, h + rise + 2.6, h + rise + 5, -0.08, 0.08);
      return;
    }
    slope(1, h - 0.12, h + rise);
    box(detail, mat.brick, { a: [cx, cz], d: front.d, n: front.n }, 0.7, 1.2, h + rise * 0.4, h + rise + 0.7, -0.25, 0.25); // chimney
    if ((type === 'taq' || type === 'apartment') && e.len > 4) { // attic gable window
      box(batch, wall, e, mid - 0.8, mid + 0.8, h, h + 1.3, -1.2, 0.1); open(e, 0, mid, h + 0.15, 0.9, 1, 0.13);
      const L = P(e, mid - 1.1, h + 1.25, 0.45), R = P(e, mid + 1.1, h + 1.25, 0.45), T = P(e, mid, h + 2.1, 0.45);
      const l = P(e, mid - 1.1, h + 1.25, -1.6), rr = P(e, mid + 1.1, h + 1.25, -1.6), t = P(e, mid, h + 2.1, -1.6);
      for (const [a, b] of [[L, l], [R, rr]]) batch.quad(roof, [a, T, t, b], [[0, 0], [0, 1], [1, 1], [1, 0]], [0, 1, 0]);
      batch.tri(mat.wood, [L, R, T], [[0, 0], [1, 0], [0.5, 0.5]], [e.n[0], 0, e.n[1]]);
    }
  }

  for (const f of data.layers.buildings) for (const g of rings(f)) {
    const r = g.filter(Boolean).map(xz);
    if (r.length < 4 || String(r[0]) !== String(r[r.length - 1])) continue;
    r.pop(); done.add(f.id);
    // Floor sits at the highest ground under the footprint
    const ys = r.flatMap((p, i) => { const q = r[(i + 1) % r.length]; return [ground(...p), ground((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)]; });
    batch.lift = detail.lift = Math.max(...ys); drop = Math.min(...ys) - batch.lift;
    if (!skip.has(f.id)) building(r, f, +f.id.split('/')[1] % 100000); // landmarks are built in landmarks.js
    // Register footprint walls for collision in every 10 m cell they touch
    r.forEach((a, i) => {
      const b = r[(i + 1) % r.length];
      for (let x = Math.floor(Math.min(a[0], b[0]) / 10) - 1; x <= Math.floor(Math.max(a[0], b[0]) / 10) + 1; x++)
        for (let z = Math.floor(Math.min(a[1], b[1]) / 10) - 1; z <= Math.floor(Math.max(a[1], b[1]) / 10) + 1; z++) {
          const k = x + ',' + z; if (!grid.has(k)) grid.set(k, []); grid.get(k).push([a, b]);
        }
    });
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
  const summary = Object.entries(types).map(([k, n]) => `${k} ${n}`).join(', ');
  return { shops, yards, batch, detail, lod, collide, drawn: done.size, summary, types };
}
