import * as pc from 'playcanvas';

export function createWeather(app, camera) {
  const sun = new pc.Entity();
  sun.addComponent('light', { type: 'directional', castShadows: true, shadowBias: 0.3, normalOffsetBias: 0.15, shadowDistance: 80, shadowResolution: 1024 });
  app.root.addChild(sun);
  const TIMES = { Day: [50, 1.3, '#9cc3e6', '#778088'], Evening: [14, 1.0, '#e0a47c', '#6b5a58'], Night: [40, 0.18, '#101a30', '#2a3350'] };
  const KINDS = ['Clear', 'Rain', 'Snow', 'Fog'];
  let time = 'Day', kind = 'Clear', view = 400, amount = 800, drops = null;
  const flat = c => { const m = new pc.StandardMaterial(); m.diffuse = new pc.Color(0, 0, 0); m.emissive = c; m.cull = pc.CULLFACE_NONE; m.useLighting = false; m.update(); return m; };
  const rainMat = flat(new pc.Color(0.6, 0.7, 0.85)), snowMat = flat(new pc.Color(1, 1, 1));

  function particles() {
    if (drops) { drops.destroy(); drops = null; }
    if (kind !== 'Rain' && kind !== 'Snow') return;
    const rain = kind === 'Rain', w = rain ? 0.012 : 0.05, tall = rain ? 0.5 : 0.05, p = [];
    for (let i = 0; i < amount; i++) {
      const x = Math.random() * 40 - 20, y = Math.random() * 15, z = Math.random() * 40 - 20;
      for (const k of [0, 15]) p.push(x - w, y + k, z, x + w, y + k, z, x, y + k + tall, z);
    }
    const mesh = new pc.Mesh(app.graphicsDevice); mesh.setPositions(p); mesh.update();
    drops = new pc.Entity();
    drops.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, rain ? rainMat : snowMat)], castShadows: false });
    app.root.addChild(drops);
  }
  function apply() {
    const [pitch, power, sky, amb] = TIMES[time], colour = new pc.Color().fromString(sky);
    if (kind !== 'Clear' && time !== 'Night') colour.lerp(colour, new pc.Color(0.6, 0.63, 0.66), 0.75);
    sun.setEulerAngles(pitch, 35, 0);
    sun.light.intensity = kind === 'Clear' ? power : power * 0.55;
    app.scene.ambientLight = new pc.Color().fromString(amb);
    camera.camera.clearColor = colour;
    camera.camera.farClip = 45000; // distant mountains stay visible
    app.scene.fog.type = pc.FOG_LINEAR;
    app.scene.fog.color = colour;
    // Clear weather keeps the whole town sharp; rain and snow shorten the view
    const reach = kind === 'Clear' ? 1 : 0.5;
    app.scene.fog.start = kind === 'Fog' ? 5 : view * reach;
    app.scene.fog.end = kind === 'Fog' ? 80 : view * reach * 5;
  }
  let fall = 0;
  return {
    nextTime() { const k = Object.keys(TIMES); time = k[(k.indexOf(time) + 1) % k.length]; apply(); return time; },
    nextKind() { kind = KINDS[(KINDS.indexOf(kind) + 1) % 4]; particles(); apply(); return kind; },
    setQuality(q) {
      view = q.view; amount = q.drops;
      sun.light.castShadows = q.shadow > 0;
      if (q.shadow) { sun.light.shadowResolution = q.shadow; sun.light.shadowDistance = q.shadowDistance; }
      particles(); apply();
    },
    update(dt, pos) {
      if (!drops) return;
      fall = (fall + dt * (kind === 'Rain' ? 14 : 2)) % 15;
      drops.setPosition(pos.x, pos.y - fall, pos.z);
    }
  };
}
