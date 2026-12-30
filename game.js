import * as pc from 'playcanvas';
import { setOrigin, xz, buildWorld } from './world.js';
import { buildBuildings } from './buildings.js';
import { createWeather } from './weather.js';
import { loadElevation } from './terrain.js';
import { createGeography } from './geography.js';
import { buildStreet } from './street.js';
import { modelled, buildLandmarks, createInspector, applyPins } from './landmarks.js';

const $ = id => document.getElementById(id);
const QUALITY = {
  Low: { ratio: 0.75, view: 700, full: 220, shadow: 0, shadowDistance: 0, drops: 300 },
  Medium: { ratio: 1, view: 1100, full: 350, shadow: 1024, shadowDistance: 45, drops: 800 },
  High: { ratio: 1.4, view: 1700, full: 550, shadow: 2048, shadowDistance: 80, drops: 1500 },
  Ultra: { ratio: 2, view: 2800, full: 850, shadow: 2048, shadowDistance: 130, drops: 3000 }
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
camera.addComponent('camera', { fov: 65, nearClip: 0.7 });
app.root.addChild(camera);

await step('2/5 Downloading elevation (up to 30 seconds)');
const elevation = await Promise.race([loadElevation(data.boundary), new Promise(r => setTimeout(() => r({ real: false, near: () => 0, far: () => 0 }), 30000))]);
await step('3/5 Building terrain, roads and river');
const world = buildWorld(app, data, elevation);
await step('4/5 Building houses');
const geography = createGeography(data, world);
// The game still runs if landmarks.json is missing
const places = await fetch('./landmarks.json').then(r => r.ok ? r.json() : { landmarks: [] }).then(j => j.landmarks);
const known = await fetch('./landmarks.json').then(r => r.ok ? r.json() : {}).then(j => j.places || []);
const spots = applyPins(data, places, known);
const houses = buildBuildings(app, data, world.h, geography.side, new Set(modelled(places).map(e => e.buildingId)));
buildLandmarks(app, data, places, world.h, await fetch('./landmarks.json').then(r => r.ok ? r.json() : {}).then(j => j.grounds || []), spots);
const inspector = createInspector(app, data, known, world.h, geography);
await step('Adding shops and streets');
const street = buildStreet(app, data, world, houses);
// How far street objects are drawn at each graphics level
const STREET = { Low: 90, Medium: 160, High: 280, Ultra: 450 };
await step('5/5 Preparing graphics');
const hills = world.far.build(app, false);
world.batch.build(app, false);
const tiles = houses.batch.build(app, true);
const lods = houses.lod.build(app, false); // simple buildings for the distance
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
part('cylinder', '#4b4238', [0, 0.72, 0], [0.5, 0.36, 0.38], player); // coat hem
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
  const full = QUALITY[level].full;
  inspector.update(px, pz, camera.getPosition());
  for (const tile of street.tiles) tile.e.enabled = Math.hypot(tile.x - px, tile.z - pz) < STREET[level];
  for (const tile of fine) tile.e.enabled = Math.hypot(tile.x - px, tile.z - pz) < DETAIL[level];
  // Each 200 m block shows either its detailed or its simple version, so nothing disappears
  for (const tile of tiles) tile.e.enabled = Math.hypot(tile.x - px, tile.z - pz) < full;
  for (const tile of lods) tile.e.enabled = Math.hypot(tile.x - px, tile.z - pz) >= full;
  let near = '', best = 40;
  for (const n of named) for (const q of n.pts) { const d = Math.hypot(q[0] - px, q[1] - pz); if (d < best) { best = d; near = n.name; } }
  for (const tile of hills) tile.e.enabled = $('wx').textContent !== 'Fog';
  $('info').textContent = `${geography.update(px, pz, facing)}\n${elevation.real ? 'Altitude ' + Math.round(py + world.base) + ' m (real elevation)' : 'FLAT: elevation failed to load'}\n${level} graphics, ${fps || '…'} fps\nEngine ${pc.version}\nLoaded: ${counts}\nBuildings drawn: ${houses.drawn}\n${houses.summary}${near ? '\nNearby: ' + near : ''}`;
});
app.start();
$('msg').style.display = 'none';
