// Real elevation: AWS Terrain Tiles (Mapzen "terrarium" PNGs; SRTM and other public DEMs)
const URL_BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';

// Read the PNG bytes directly. Reading pixels back from a canvas can be altered by the
// browser (privacy protection adds noise), and 1 step of red here equals 256 m of height
async function decodePNG(buffer) {
  const v = new DataView(buffer), idat = [];
  let width = 0, height = 0, bpp = 0;
  for (let at = 8; at < buffer.byteLength;) {
    const size = v.getUint32(at), type = String.fromCharCode(...new Uint8Array(buffer, at + 4, 4));
    if (type === 'IHDR') {
      width = v.getUint32(at + 8); height = v.getUint32(at + 12);
      const depth = v.getUint8(at + 16), colour = v.getUint8(at + 17), interlace = v.getUint8(at + 20);
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace) throw new Error('unexpected elevation PNG format');
      bpp = colour === 2 ? 3 : 4;
    }
    if (type === 'IDAT') idat.push(new Uint8Array(buffer, at + 8, size));
    at += size + 12;
  }
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const row = width * bpp, px = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const k = y * row + x, a = x >= bpp ? px[k - bpp] : 0, b = y ? px[k - row] : 0, c = y && x >= bpp ? px[k - row - bpp] : 0;
      let p = 0;
      if (filter === 1) p = a;
      else if (filter === 2) p = b;
      else if (filter === 3) p = (a + b) >> 1;
      else if (filter === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[k] = raw[y * (row + 1) + 1 + x] + p;
    }
  }
  return Float32Array.from({ length: width * height }, (_, i) => px[i * bpp] * 256 + px[i * bpp + 1] + px[i * bpp + 2] / 256 - 32768);
}

// Safety net for faulty source samples: replace only a value more than 150 m away
// from the middle value of its neighbours. Real ridges and slopes are left as they are
function repair(h) {
  const out = h.slice();
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const n = [];
    for (let j = Math.max(0, y - 1); j <= Math.min(255, y + 1); j++)
      for (let i = Math.max(0, x - 1); i <= Math.min(255, x + 1); i++) n.push(h[j * 256 + i]);
    const mid = n.sort((a, b) => a - b)[n.length >> 1];
    if (Math.abs(h[y * 256 + x] - mid) > 150) out[y * 256 + x] = mid;
  }
  return out;
}

async function dem(z, south, west, north, east) {
  const n = 256 * 2 ** z;
  const X = lon => (lon + 180) / 360 * n;
  const Y = lat => { const a = lat * Math.PI / 180; return (1 - Math.log(Math.tan(a) + 1 / Math.cos(a)) / Math.PI) / 2 * n; };
  const tiles = new Map(), jobs = [];
  for (let x = Math.floor((X(west) - 1) / 256); x <= Math.floor((X(east) + 1) / 256); x++)
    for (let y = Math.floor((Y(north) - 1) / 256); y <= Math.floor((Y(south) + 1) / 256); y++)
      jobs.push((async () => {
        const res = await fetch(`${URL_BASE}${z}/${x}/${y}.png`, { signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error('elevation tile ' + res.status);
        tiles.set(x + ',' + y, repair(await decodePNG(await res.arrayBuffer())));
      })());
  await Promise.all(jobs);
  const at = (i, j) => {
    const d = tiles.get(Math.floor(i / 256) + ',' + Math.floor(j / 256)); if (!d) return null;
    return d[(j & 255) * 256 + (i & 255)];
  };
  return (lat, lon) => {
    const x = X(lon) - 0.5, y = Y(lat) - 0.5, i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    const a = at(i, j) ?? 0, b = at(i + 1, j) ?? a, c = at(i, j + 1) ?? a, d = at(i + 1, j + 1) ?? c;
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
  };
}

// Returns raw heights in metres above sea level for local x (east) and z (south)
export async function loadElevation(bounds) {
  const lat0 = (bounds.south + bounds.north) / 2, lon0 = (bounds.west + bounds.east) / 2;
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), kz = 110574;
  try {
    const [near, far] = await Promise.all([
      dem(13, bounds.south - 0.006, bounds.west - 0.007, bounds.north + 0.006, bounds.east + 0.007),
      dem(11, lat0 - 0.17, lon0 - 0.205, lat0 + 0.17, lon0 + 0.205)
    ]);
    return { real: true, near: (x, z) => near(lat0 - z / kz, lon0 + x / kx), far: (x, z) => far(lat0 - z / kz, lon0 + x / kx) };
  } catch (e) {
    return { real: false, error: e.message, near: () => 0, far: () => 0 };
  }
}
