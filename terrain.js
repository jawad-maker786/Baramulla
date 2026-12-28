// Real elevation: AWS Terrain Tiles (Mapzen "terrarium" PNGs; SRTM and other public DEMs)
const URL_BASE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';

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
        const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        const c = document.createElement('canvas'); c.width = c.height = 256;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
        tiles.set(x + ',' + y, g.getImageData(0, 0, 256, 256).data);
      })());
  await Promise.all(jobs);
  const at = (i, j) => {
    const d = tiles.get(Math.floor(i / 256) + ',' + Math.floor(j / 256)); if (!d) return null;
    const k = ((j & 255) * 256 + (i & 255)) * 4;
    return d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768;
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
      dem(11, lat0 - 0.12, lon0 - 0.14, lat0 + 0.12, lon0 + 0.14)
    ]);
    return { real: true, near: (x, z) => near(lat0 - z / kz, lon0 + x / kx), far: (x, z) => far(lat0 - z / kz, lon0 + x / kx) };
  } catch (e) {
    return { real: false, error: e.message, near: () => 0, far: () => 0 };
  }
}
