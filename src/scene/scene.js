import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { trackPoint, TRACK_LENGTH } from './track.js';
import { buildCircuit, buildAtmosphere, buildConditions } from './environment.js';
import { buildVenue } from './venue.js';
import { buildHarbour } from './harbour.js';
import { buildVehicleModels, applyVehicleMotion } from './vehicle.js';
import { applyVehicleCosmetics, restoreVehicleCosmetics } from './garage-cosmetics.js';
import { createVehicleMotion, updateVehicleMotion } from './motion.js';
export { MAP_PATH, mapPoint } from './track.js';

const CAMERAS = new Set(['control', 'chase', 'trackside', 'map', 'auto']);
const BASE_URL = import.meta.env?.BASE_URL || '/';

/**
 * One live renderer for exhibition and caller-authoritative race frames.
 * progress: fraction of a lap (wraps, including negative grid positions).
 * lane: optional lateral offsets in metres, default [-2.15, 2.15].
 * speed: optional normalized race telemetry (exhibition uses m/s); never advances progress.
 */
export function createRaceScene(canvas, { reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#263e50', .0019);
  const camera = new THREE.PerspectiveCamera(43, 1, .2, 1200);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, .04);
  scene.environment = environment.texture;
  scene.environmentIntensity = .48;
  room.dispose(); pmrem.dispose();
  const hemisphere = new THREE.HemisphereLight('#a9c5e5', '#253a3a', .72);scene.add(hemisphere);
  const key = new THREE.DirectionalLight('#c3deef', 2.15);
  key.position.set(-20, 45, 28); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: 1, far: 130 });
  key.shadow.bias = -.00015; key.shadow.normalBias = .035;
  scene.add(key, key.target);
  const rim = new THREE.DirectionalLight('#e9b27f', 1.25); rim.position.set(20, 13, -65); scene.add(rim);
  buildCircuit(scene);
  const harbour = buildHarbour(scene);
  const venue=buildVenue(scene);
  venue.update(0);
  canvas.dataset.spectators=String(venue.spectators);
  const sky = buildAtmosphere(scene);
  const conditions = buildConditions(scene,{sky,hemisphere,key,rim,renderer});

  const cars = [new THREE.Group(), new THREE.Group()];
  cars.forEach((car, i) => { car.name = i ? 'AF-01 / CORAL' : 'AF-01 / BLUE'; scene.add(car); });
  const shadowCanvas = document.createElement('canvas'); shadowCanvas.width = shadowCanvas.height = 64;
  const ctx = shadowCanvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 3, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(0,0,0,.65)'); gradient.addColorStop(.55, 'rgba(0,0,0,.45)'); gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 64, 64);
  const shadowTexture = new THREE.CanvasTexture(shadowCanvas);
  const shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, opacity: .8 });
  cars.forEach(car => {
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(7.1, 3.8), shadowMaterial);
    contact.rotation.x = -Math.PI / 2; contact.position.y = .022; car.add(contact);
  });
  let disposed = false, mode = 'exhibition', cameraMode = 'control';
  let elapsed = 0, shotTime = 0, lastTime, tick = 0, cameraCut = true, dirty = true, followSeat=0;
  // Keep the 3D wait bounded even when the asset or driver is slow; game controls never wait on it.
  let warmPending = renderer.extensions.has('KHR_parallel_shader_compile');
  const warmDeadline = warmPending ? setTimeout(endWarmup, 2500) : undefined;
  function endWarmup() {
    clearTimeout(warmDeadline);
    warmPending = false;
    if (!disposed) dirty = true;
  }
  let rigs = [], lowQuality = false, meanFrame = 16.7, slowFrames = 0;
  let localLook;
  function updateLook(){
    const rig=rigs[0];if(!rig)return;
    if(localLook)applyVehicleCosmetics(rig,localLook);else restoreVehicleCosmetics(rig);
    const look=rig.cosmeticLook;
    canvas.dataset.playerLook=look?[look.paint,look.livery,look.number,look.rims].join('/'):'grid-default';
  }
  const frame = { progress: [.022, .004], lane: [-2.15, 2.15], speed: [0, 0] };
  const motions = frame.progress.map((p, i) => createVehicleMotion(p, frame.lane[i]));
  canvas.dataset.quality = 'full';
  canvas.dataset.assetStatus = 'loading'; canvas.dataset.sceneMode = mode; canvas.dataset.sceneCamera = cameraMode;
  new GLTFLoader().load(`${BASE_URL}assets/af-01.glb`, async gltf => {
    if (disposed) { release(gltf.scene); return; }
    rigs = buildVehicleModels(gltf.scene, cars);
    updateLook();
    release(gltf.scene);
    canvas.dataset.assetStatus = 'ready'; dirty = true;
    if (warmPending) {
      placeCars(); updateCamera(0);
      try { await renderer.compileAsync(scene, camera); }
      catch { /* Normal rendering remains available if speculative compilation fails. */ }
      finally { endWarmup(); }
    }
  }, undefined, error => {
    if (disposed) return;
    canvas.dataset.assetStatus = 'error';
    endWarmup();
    console.error('APEX FEINT: authored car GLB could not load', error);
  });
  const desired = new THREE.Vector3(), aim = new THREE.Vector3(), look = new THREE.Vector3();
  const positions = [trackPoint(frame.progress[0], frame.lane[0]), trackPoint(frame.progress[1], frame.lane[1])];
  function placeCars(dt = 0) {
    for (let i = 0; i < 2; i++) {
      const p = trackPoint(frame.progress[i], frame.lane[i]); positions[i] = p;
      cars[i].position.set(p.x, .08, p.z); cars[i].rotation.y = p.heading;
      updateVehicleMotion(motions[i], frame.progress[i], frame.lane[i], dt, reducedMotion);
      applyVehicleMotion(rigs[i], motions[i]);
    }
  }
  function updateCamera(dt) {
    const a = positions[followSeat], b = positions[1-followSeat], narrow = camera.aspect < 1;
    let selected = cameraMode;
    if (selected === 'auto') selected = reducedMotion ? 'control' : ['control', 'chase', 'trackside'][Math.floor(shotTime / 11) % 3];
    const near = selected === 'map' ? 5 : .2;
    if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
    const gap = Math.hypot(a.x - b.x, a.z - b.z);
    let x = gap < 27 ? (a.x + b.x) / 2 : a.x, z = gap < 27 ? (a.z + b.z) / 2 : a.z;
    if (selected === 'map') {
      const altitude = Math.max(129, 72 / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect));
      desired.set(-1, altitude, 9); aim.set(-1, 0, -1);
    } else if (selected === 'chase') {
      const spread = Math.min(gap, 18);
      const distance = narrow ? 22 + spread * .42 : 13 + spread * .55;
      desired.set(x - a.tx * distance - a.tz * 1.4, narrow ? 8.5 : 6.2 + spread * .1, z - a.tz * distance + a.tx * 1.4);
      aim.set(x + a.tx * 2.2, .5, z + a.tz * 2.2);
    } else if (selected === 'trackside') {
      const mount = trackPoint(Math.floor(frame.progress[followSeat] * 8) / 8 + .065, -6.85);
      desired.set(mount.x, narrow ? 5.4 : 3.5, mount.z); aim.set(x, .85, z);
    } else if (mode === 'exhibition') {
      // Clear the infield roofs and fence without moving the cars under the title.
      desired.set(x + 19, narrow ? 20 : 16, z - (narrow ? 33 : 23));
      aim.set(x + (narrow ? 0 : 7.5), .7, z + 3);
    } else {
      const height = narrow ? 30 : 18;
      desired.set(x + 20, height, z - (narrow ? 32 : 24)); aim.set(x, .65, z + 1);
    }
    const blend = cameraCut || reducedMotion ? 1 : 1 - Math.exp(-dt * (selected === 'chase' ? 7 : 3.5));
    camera.position.lerp(desired, blend); look.lerp(aim, blend); camera.lookAt(look); cameraCut = false;
    key.position.set(x - 20, 45, z + 28); key.target.position.set(x, 0, z);
  }
  function resize() {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); cameraCut = true; dirty = true;
  }
  const observer = new ResizeObserver(resize); observer.observe(canvas); resize();
  placeCars(); updateCamera(0);
  renderer.setAnimationLoop(time => {
    if (disposed || document.hidden || warmPending || (reducedMotion && !dirty)) return;
    dirty = false;
    const interval = lastTime === undefined ? 16.7 : time - lastTime;
    const dt = lastTime === undefined ? 0 : Math.min(interval / 1000, .05); lastTime = time;
    if (!reducedMotion && interval > 0 && interval < 250) {
      meanFrame += (interval - meanFrame) * .025;
      slowFrames = meanFrame > 34 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
      if (!lowQuality && slowFrames > 120) {
        lowQuality = true; renderer.shadowMap.enabled = false;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.15));
        canvas.dataset.quality = 'adaptive-low'; resize();
      }
    }
    if (!document.hidden) elapsed += dt;
    if (mode === 'exhibition' && !reducedMotion && !document.hidden) {
      frame.progress[0] += dt * .026;
      frame.progress[1] = frame.progress[0] - .015 + Math.sin(elapsed * .34) * .003;
      frame.speed[0] = frame.speed[1] = TRACK_LENGTH * .026;
    }
    sky.uniforms.time.value = reducedMotion ? 0 : elapsed;
    if (reducedMotion || tick % (lowQuality ? 3 : 1) === 0) venue.update(elapsed,{reducedMotion,low:lowQuality});
    conditions.update(elapsed,{reducedMotion,low:lowQuality});
    harbour.update(elapsed, { reducedMotion, low: lowQuality });
    const moved = motions.some((m, i) => Math.abs(m.progress - frame.progress[i]) > .000001);
    if (mode === 'exhibition' || moved) shotTime += dt;
    placeCars(dt); updateCamera(dt); renderer.render(scene, camera);
    if (mode === 'exhibition' && !reducedMotion) {
      canvas.dataset.renderProgress = frame.progress.map(p => p.toFixed(5)).join(',');
    }
    if (tick++ % 60 === 0) {
      canvas.dataset.drawCalls = String(renderer.info.render.calls);
      canvas.dataset.triangles = String(renderer.info.render.triangles);
      canvas.dataset.frameIntervalMs = meanFrame.toFixed(2);
      canvas.dataset.vehicleMotion = motions.map(m => `${m.wheel.toFixed(3)}/${m.roll.toFixed(3)}/${m.brake.toFixed(2)}`).join(',');
    }
  });
  return {
    setMode(next) {
      if (!['exhibition', 'race'].includes(next) || disposed) return;
      if (mode !== next) {
        mode = next; elapsed = 0; shotTime = 0; lastTime = undefined; cameraCut = true; dirty = true;
        if (next==='exhibition') { followSeat=0; frame.progress.splice(0,2,.022,.004); frame.lane.splice(0,2,-2.15,2.15); }
      }
      canvas.dataset.sceneMode = mode;
    },
    setCamera(next) {
      if (!CAMERAS.has(next) || disposed) return;
      cameraMode = next; cameraCut = true; dirty=true; canvas.dataset.sceneCamera = next;
    },
    setSeat(seat) { followSeat=seat===1?1:0; cameraCut=true; dirty=true; },
    setConditions(next) {
      if(disposed)return;
      const state=conditions.setConditions(next);canvas.dataset.conditions=state.choice;dirty=true;return state;
    },
    setEvent(event) {
      if(disposed||!venue.setEvent(event))return false;
      canvas.dataset.event=venue.getEventState().type;dirty=true;return true;
    },
    setPlayerLook(look, enabled=true) {
      if(disposed)return;
      localLook=enabled?look:undefined;updateLook();dirty=true;
    },
    setFrame(next = {}) {
      if (disposed) return;
      dirty=true;
      for (const key of ['progress', 'lane', 'speed']) {
        if (!Array.isArray(next[key])) continue;
        for (let i = 0; i < 2; i++) if (Number.isFinite(next[key][i])) {
          frame[key][i] = key === 'lane' ? THREE.MathUtils.clamp(next[key][i], -3.5, 3.5) : next[key][i];
        }
      }
      placeCars();
      canvas.dataset.renderProgress = frame.progress.map(p => p.toFixed(5)).join(',');
    },
    getDiagnostics() {
      return {
        camera: cameraMode, position: camera.position.toArray(), target: look.toArray(), quality: lowQuality ? 'adaptive-low' : 'full',
        drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
        cars: cars.map((car, i) => ({
          progress: frame.progress[i], lane: frame.lane[i],
          projected: car.position.clone().add(new THREE.Vector3(0, .7, 0)).project(camera).toArray(),
          roll: motions[i].roll, pitch: motions[i].pitch, brake: motions[i].brake,
          wheels: rigs[i]?.wheels.map(w => ({ spin: w.spin.rotation.z, steer: w.steer.rotation.y })) || [],
        })),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true; endWarmup(); renderer.setAnimationLoop(null); observer.disconnect();
      release(scene); environment.dispose(); renderer.dispose();
      canvas.dataset.assetStatus = 'disposed';
    },
  };
}

function release(root) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  root.traverse(o => {
    if (o.geometry) geometries.add(o.geometry);
    if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m);
  });
  geometries.forEach(g => g.dispose());
  materials.forEach(m => { for (const value of Object.values(m)) if (value?.isTexture) textures.add(value); m.dispose(); });
  textures.forEach(t => t.dispose());
}
