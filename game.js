import * as pc from 'playcanvas';
import { setOrigin, xz, buildWorld } from './world.js';
import { buildBuildings } from './buildings.js';
import { createWeather } from './weather.js';
import { loadElevation } from './terrain.js';

const $ = id => document.getElementById(id);
const QUALITY = {
  Low: { ratio: 0.75, view: 220, shadow: 0, shadowDistance: 0, drops: 300 },
  Medium: { ratio: 1, view: 350, shadow: 1024, shadowDistance: 45, drops: 800 },
  High: { ratio: 1.4, view: 550, shadow: 2048, shadowDistance: 80, drops: 1500 },
  Ultra: { ratio: 2, view: 900, shadow: 2048, shadowDistance: 130, drops: 3000 }
};

// Name each stage on screen (and let it paint) before doing the work
const step = async text => { window.stage = text; $('msg').textContent = text + '…'; await new Promise(r => setTimeout(r, 50)); };
await step('1/5 Reading map.json');
const res = await fetch('./map.json');
if (!res.ok) throw new Error('map.json not found next to index.html (' + res.status + ')');
const data = await res.json();
setOrigin(data.boundary);

const canvas = $('c');
const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true } });
app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
app.setCanvasResolution(pc.RESOLUTION_AUTO);
addEventListener('resize', () => app.resizeCanvas());

const camera = new pc.Entity();
camera.addComponent('camera', { fov: 65, nearClip: 0.5 });
app.root.addChild(camera);

await step('2/5 Downloading elevation (up to 30 seconds)');
const elevation = await Promise.race([loadElevation(data.boundary), new Promise(r => setTimeout(() => r({ real: false, near: () => 0, far: () => 0 }), 30000))]);
await step('3/5 Building terrain, roads and river');
const world = buildWorld(app, data, elevation);
await step('4/5 Building houses');
const houses = buildBuildings(app, data, world.h);
await step('5/5 Preparing graphics');
const hills = world.far.build(app, false);
world.batch.build(app, false);
const tiles = houses.batch.build(app, true);
// Fine details (sills, railings, piers) are drawn only near the player, by graphics level
const DETAIL = { Low: 0, Medium: 110, High: 220, Ultra: 400 };
const fine = houses.detail.build(app, false);
const weather = createWeather(app, camera);

const counts = Object.entries(data.layers).map(([k, v]) => `${k} ${v.length}`).join(', ');
const named = Object.values(data.layers).flat().filter(f => f.tags.name).map(f => {
  const g = f.geometry || (f.members || []).flatMap(m => m.geometry || []);
  return { name: f.tags.name, pts: (f.lat !== undefined ? [[f.lat, f.lon]] : g.filter(Boolean)).map(xz) };
});

// Character: a figure in a long pheran-style coat
function part(type, colour, pos, scale, parent) {
  const m = new pc.StandardMaterial(); m.diffuse = new pc.Color().fromString(colour); m.update();
  const e = new pc.Entity(); e.addComponent('render', { type, material: m });
  e.setLocalPosition(...pos); e.setLocalScale(...scale); parent.addChild(e); return e;
}
const player = new pc.Entity(); app.root.addChild(player);
part('cylinder', '#4b4238', [0, 1.1, 0], [0.46, 0.7, 0.34], player);
part('cone', '#4b4238', [0, 0.82, 0], [0.62, 0.65, 0.48], player);
part('sphere', '#b98366', [0, 1.62, 0], [0.27, 0.31, 0.27], player);
part('sphere', '#241a14', [0, 1.73, -0.02], [0.29, 0.17, 0.29], player);
const limb = (x, y, colour, len, thick) => {
  const joint = new pc.Entity(); joint.setLocalPosition(x, y, 0); player.addChild(joint);
  part('capsule', colour, [0, -len / 2, 0], [thick, len / 2, thick], joint); return joint;
};
const legs = [limb(-0.12, 0.85, '#2c2f36', 0.85, 0.16), limb(0.12, 0.85, '#2c2f36', 0.85, 0.16)];
const arms = [limb(-0.3, 1.4, '#4b4238', 0.65, 0.12), limb(0.3, 1.4, '#4b4238', 0.65, 0.12)];

const blocked = (x, z) => world.bridgeAt(x, z) === null && world.wet(x, z);
const free = (x, z) => { const [a, b] = houses.collide(x, z, 0.6); return !blocked(x, z) && Math.hypot(a - x, b - z) < 0.01; };
// Start on the NH701 road by the bridge, using its mapped coordinate
let [px, pz] = xz([34.2080982, 74.3425554]);
for (let r = 1; !free(px, pz) && r < 200; r++) { const [sx, sz] = xz([34.2080982, 74.3425554]); px = sx + Math.cos(r * 2.4) * r; pz = sz + Math.sin(r * 2.4) * r; }
let py = world.bridgeAt(px, pz) ?? world.h(px, pz), vy = 0, yaw = 0, pitch = 18, facing = 0, walk = 0, running = false;
const move = { x: 0, y: 0 }, keys = {};

// Touch: left stick moves, dragging elsewhere turns the camera
let stickId = null, lookId = null, lx = 0, ly = 0;
function stick(e) {
  const r = $('stick').getBoundingClientRect();
  let x = (e.clientX - r.left - r.width / 2) / 50, y = (e.clientY - r.top - r.height / 2) / 50;
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  move.x = x; move.y = -y; $('knob').style.transform = `translate(${x * 35}px,${y * 35}px)`;
}
$('stick').onpointerdown = e => { stickId = e.pointerId; $('stick').setPointerCapture(stickId); stick(e); };
canvas.onpointerdown = e => { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(lookId); };
addEventListener('pointermove', e => {
  if (e.pointerId === stickId) stick(e);
  if (e.pointerId === lookId) { yaw -= (e.clientX - lx) * 0.3; pitch = Math.max(-5, Math.min(65, pitch + (e.clientY - ly) * 0.25)); lx = e.clientX; ly = e.clientY; }
});
const lift = e => {
  if (e.pointerId === stickId) { stickId = null; move.x = move.y = 0; $('knob').style.transform = ''; }
  if (e.pointerId === lookId) lookId = null;
};
addEventListener('pointerup', lift); addEventListener('pointercancel', lift);
addEventListener('keydown', e => keys[e.code] = true); addEventListener('keyup', e => keys[e.code] = false);
let grounded = true;
const jump = () => { if (grounded) { vy = 4.5; grounded = false; } };
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('visibilitychange', () => { stickId = lookId = null; move.x = move.y = 0; $('knob').style.transform = ''; });
$('jump').onpointerdown = jump;
$('run').onpointerdown = () => { running = !running; $('run').style.background = running ? '#1f6f5c' : ''; };
$('wx').onclick = () => $('wx').textContent = weather.nextKind();
$('tm').onclick = () => $('tm').textContent = weather.nextTime();
$('fs').onclick = async () => { try { await document.documentElement.requestFullscreen(); await screen.orientation.lock('landscape'); } catch {} };

// Graphics: Auto starts from the device and then follows the frame rate
const names = Object.keys(QUALITY);
let level = (navigator.deviceMemory || 4) <= 3 ? 'Low' : 'Medium', frames = 0, clock = 0, fps = 0, goodRuns = 0, ceiling = 3;
function setQuality(name) {
  level = name;
  app.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio, QUALITY[name].ratio);
  app.resizeCanvas(); weather.setQuality(QUALITY[name]);
}
$('q').onchange = () => { setQuality($('q').value === 'Auto' ? level : $('q').value); goodRuns = 0; ceiling = 3; };
setQuality(level);

app.on('update', dt => {
  dt = Math.min(dt, 0.05);
  frames++; clock += dt;
  if (clock >= 4) {
    fps = Math.round(frames / clock); frames = clock = 0;
    if ($('q').value === 'Auto') {
      const i = names.indexOf(level);
      if (fps < 27 && i > 0) { ceiling = i - 1; setQuality(names[i - 1]); goodRuns = 0; }
      else if (fps > 52 && i < ceiling && ++goodRuns >= 2) { setQuality(names[i + 1]); goodRuns = 0; }
    }
  }
  let mx = move.x + (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), my = move.y + (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const amount = Math.min(1, Math.hypot(mx, my));
  if (keys.Space) jump();
  if (amount > 0.08) {
    const a = yaw * Math.PI / 180, speed = (running || keys.ShiftLeft ? 6 : 2.2) * amount, l = Math.hypot(mx, my);
    const dx = (mx * Math.cos(a) - my * Math.sin(a)) / l, dz = (-mx * Math.sin(a) - my * Math.cos(a)) / l;
    let [nx, nz] = houses.collide(px + dx * speed * dt, pz + dz * speed * dt, 0.4);
    if (!blocked(nx, pz)) px = nx;
    if (!blocked(px, nz)) pz = nz;
    facing = Math.atan2(dx, dz) * 180 / Math.PI;
    walk += dt * speed * 3;
  }
  const ground = world.bridgeAt(px, pz) ?? world.h(px, pz) + 0.2;
  vy -= 12 * dt; py += vy * dt;
  grounded = vy <= 0 && py <= ground + (grounded ? 0.6 : 0.08); // stick to downhill slopes
  if (grounded) { py = ground; vy = 0; }
  const swing = amount > 0.08 ? Math.sin(walk) * 35 : 0;
  legs[0].setLocalEulerAngles(swing, 0, 0); legs[1].setLocalEulerAngles(-swing, 0, 0);
  arms[0].setLocalEulerAngles(-swing * 0.7, 0, 0); arms[1].setLocalEulerAngles(swing * 0.7, 0, 0);
  player.setPosition(px, py, pz); player.setEulerAngles(0, facing, 0);

  // Camera orbits the player and moves closer when a wall is in the way
  const a = yaw * Math.PI / 180, p = pitch * Math.PI / 180, flat = Math.cos(p) * 6, rise = Math.sin(p) * 6;
  let t = 1;
  for (let i = 1; i <= 12; i++) {
    const cx = px + Math.sin(a) * flat * i / 12, cz = pz + Math.cos(a) * flat * i / 12;
    const [hx, hz] = houses.collide(cx, cz, 0.3);
    if (Math.hypot(hx - cx, hz - cz) > 0.01) { t = Math.max(0.15, (i - 1) / 12); break; }
  }
  camera.setPosition(px + Math.sin(a) * flat * t, Math.max(world.h(px + Math.sin(a) * flat * t, pz + Math.cos(a) * flat * t) + 0.8, py + 1.5 + rise * t), pz + Math.cos(a) * flat * t);
  camera.lookAt(px, py + 1.5, pz);
  weather.update(dt, camera.getPosition());
  const far = QUALITY[level].view * 1.6;
  drawMap();
  for (const tile of fine) tile.e.enabled = Math.hypot(tile.x - px, tile.z - pz) < DETAIL[level];
  for (const tile of tiles) tile.e.enabled = Math.hypot(tile.x - px, tile.z - pz) < far;
  let near = '', best = 40;
  for (const n of named) for (const q of n.pts) { const d = Math.hypot(q[0] - px, q[1] - pz); if (d < best) { best = d; near = n.name; } }
  for (const tile of hills) tile.e.enabled = $('wx').textContent !== 'Fog';
  $('info').textContent = `${elevation.real ? 'Altitude ' + Math.round(py + world.base) + ' m (real elevation)' : 'FLAT: elevation failed to load'}\n${level} graphics, ${fps || '…'} fps\nEngine ${pc.version}\nLoaded: ${counts}\nBuildings drawn: ${houses.drawn}\n${houses.summary}${near ? '\nNearby: ' + near : ''}`;
});
// North-up map drawn straight from map.json. Tap to enlarge.
const b = data.boundary, [minX, minZ] = xz([b.north, b.west]), [maxX, maxZ] = xz([b.south, b.east]);
const SCALE = 0.6, base = document.createElement('canvas');
base.width = (maxX - minX) * SCALE; base.height = (maxZ - minZ) * SCALE;
const g = base.getContext('2d');
const trace = pts => pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p[0] - minX) * SCALE, (p[1] - minZ) * SCALE));
const fill = (rings, colour) => { g.fillStyle = colour; for (const r of rings) { g.beginPath(); trace(r); g.fill(); } };
const stroke = (f, colour, w) => { if (!f.geometry) return; g.strokeStyle = colour; g.lineWidth = w; g.beginPath(); trace(f.geometry.filter(Boolean).map(xz)); g.stroke(); };
g.fillStyle = '#dfe3d3'; g.fillRect(0, 0, base.width, base.height);
fill(world.water, '#74a9cf'); fill(world.islands, '#dfe3d3');
for (const f of data.layers.waterways) if (f.tags.waterway) stroke(f, '#2f7fb5', 3);
fill(data.layers.buildings.filter(f => f.geometry).map(f => f.geometry.filter(Boolean).map(xz)), '#9a7b6a');
for (const f of data.layers.roads) stroke(f, f.tags.bridge ? '#c0392b' : f.tags.highway === 'trunk' ? '#d98c1f' : '#555', f.tags.highway === 'trunk' ? 6 : f.tags.highway === 'service' ? 1.5 : 3);
const mini = document.createElement('canvas'), link = document.createElement('a');
mini.style.cssText = 'position:fixed;border:2px solid #fff;border-radius:8px;z-index:2;touch-action:none';
link.target = '_blank'; link.textContent = 'Compare on OpenStreetMap';
link.style.cssText = 'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);z-index:3;background:#000c;color:#fff;padding:10px;border-radius:8px;display:none';
document.body.append(mini, link);
let big = false;
function size() {
  const s = big ? Math.min(innerWidth, innerHeight) - 16 : 130;
  mini.width = mini.height = s;
  mini.style.width = mini.style.height = s + 'px';
  Object.assign(mini.style, big ? { left: (innerWidth - s) / 2 + 'px', top: '8px', right: 'auto' } : { left: 'auto', right: '10px', top: '60px' });
  link.style.display = big ? 'block' : 'none';
}
mini.onpointerdown = () => { big = !big; size(); };
addEventListener('resize', size); size();
function drawMap() {
  const c = mini.getContext('2d'), s = mini.width;
  const x = (px - minX) * SCALE, y = (pz - minZ) * SCALE;
  // Small map follows you across about 500 m; large map shows the whole area
  const span = big ? Math.max(base.width, base.height) : 500 * SCALE, k = s / span;
  const ox = big ? (base.width - span) / 2 : x - span / 2, oy = big ? (base.height - span) / 2 : y - span / 2;
  c.fillStyle = '#333'; c.fillRect(0, 0, s, s);
  c.drawImage(base, -ox * k, -oy * k, base.width * k, base.height * k);
  c.save(); c.translate((x - ox) * k, (y - oy) * k); c.rotate((180 - facing) * Math.PI / 180);
  c.fillStyle = '#0a5cff'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 7); c.lineTo(-6, 7); c.fill(); c.restore();
  c.fillStyle = '#000'; c.font = 'bold 14px sans-serif'; c.fillText('N ↑', 6, 16);
  const lat = ((b.south + b.north) / 2 - pz / 110574).toFixed(5);
  const lon = ((b.west + b.east) / 2 + px / (111320 * Math.cos((b.south + b.north) / 2 * Math.PI / 180))).toFixed(5);
  link.href = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
}
app.start();
$('msg').style.display = 'none';
