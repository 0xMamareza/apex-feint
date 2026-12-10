import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildVehicleModels, applyVehicleCosmetics } from './vehicle.js';
import { disposeGarageObject } from './garage-cosmetics.js';
import { validateGarageLook, DEFAULT_GARAGE_LOOK } from './garage-state.js';

const BASE_URL = import.meta.env?.BASE_URL || '/';
const VIEWS = { front: [7, 4.7, 7], rear: [-7, 4.2, -7], side: [0, 3.3, 10] };

// Deliberately render on demand, even without reduced motion: no idle RAF or auto-orbit.
export function createGaragePreview(canvas, { look, reducedMotion = false, onStatus = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.14;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#101c28');
  const camera = new THREE.PerspectiveCamera(36, 1, .1, 50);
  const room = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, .04); scene.environment = environment.texture;
  scene.environmentIntensity = .65; room.dispose(); pmrem.dispose();
  scene.add(new THREE.HemisphereLight('#cfebff', '#2e3c3b', 1.3));
  const key = new THREE.DirectionalLight('#e4f2ff', 3.1); key.position.set(3, 7, 5); scene.add(key);
  const rim = new THREE.DirectionalLight('#ffcfac', 1.8); rim.position.set(-5, 3, -4); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4.2, 64), new THREE.MeshStandardMaterial({ color: '#253542', metalness: .25, roughness: .7 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -.012; scene.add(floor);
  const rail = new THREE.Mesh(new THREE.RingGeometry(3.83, 3.85, 64), new THREE.MeshBasicMaterial({ color: '#617377' }));
  rail.rotation.x = -Math.PI / 2; rail.position.y = -.008; scene.add(rail);
  const car = new THREE.Group(); car.name = 'AF-01 Garage preview'; scene.add(car);
  let rig, disposed = false, frames = 0, view = 'front';
  let selected = validateGarageLook(look) || { ...DEFAULT_GARAGE_LOOK };
  canvas.dataset.assetStatus = 'loading'; canvas.dataset.motion = reducedMotion ? 'reduced-static' : 'static';
  const updateLookTag = () => { canvas.dataset.look = ['paint', 'livery', 'number', 'rims'].map(k => selected[k]).join('/'); };
  updateLookTag();
  function render() {
    if (disposed || document.hidden) return;
    renderer.render(scene, camera); frames++;
  }
  function resize() {
    if (disposed) return;
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    camera.aspect = w / h;
    const direction = new THREE.Vector3(...VIEWS[view]).normalize();
    // Fit the real AF-01 plus a readable margin at portrait and landscape aspect ratios.
    const distance = Math.max(9.8, 3.25 / (Math.tan(THREE.MathUtils.degToRad(18)) * camera.aspect));
    camera.position.copy(direction.multiplyScalar(distance)).add(new THREE.Vector3(0, .45, 0));
    camera.lookAt(0, .45, 0); camera.updateProjectionMatrix();
    renderer.setSize(w, h, false); render();
  }
  const observer = new ResizeObserver(resize); observer.observe(canvas);
  const visible = () => { if (!document.hidden) render(); };
  const lost = event => { event.preventDefault(); if (!disposed) { canvas.dataset.assetStatus = 'unavailable'; onStatus('unavailable'); } };
  document.addEventListener('visibilitychange', visible); canvas.addEventListener('webglcontextlost', lost);
  resize();
  new GLTFLoader().load(`${BASE_URL}assets/af-01.glb`, gltf => {
    if (disposed) { disposeGarageObject(gltf.scene); return; }
    try {
      [rig] = buildVehicleModels(gltf.scene, [car]);
      // The race headlight pool extends the model bounds; a studio needs no fake road beam.
      for (const child of [...car.children]) if (child.isMesh) { car.remove(child); disposeGarageObject(child); }
      applyVehicleCosmetics(rig, selected);
      canvas.dataset.assetStatus = 'ready'; render(); onStatus('ready');
    } catch { canvas.dataset.assetStatus = 'unavailable'; onStatus('unavailable'); }
    finally { disposeGarageObject(gltf.scene); }
  }, undefined, () => { if (!disposed) { canvas.dataset.assetStatus = 'unavailable'; onStatus('unavailable'); } });
  return {
    setLook(value) {
      const next = validateGarageLook(value); if (disposed || !next) return false;
      selected = next; if (rig) applyVehicleCosmetics(rig, selected);
      updateLookTag(); render(); return true;
    },
    setView(value) { if (disposed || !Object.hasOwn(VIEWS, value)) return; view = value; resize(); },
    getDiagnostics() {
      return { ready: !!rig, frames, view, static: true, reducedMotion, look: { ...selected },
        physicalNumber: rig?.numberPanel.userData.cosmeticNumber,
        discs: rig?.wheels.filter(w => w.aeroDisc?.visible).length || 0,
        drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
        renderer: renderer.getContext().getParameter(renderer.getContext().RENDERER),
        camera: camera.position.toArray() };
    },
    dispose() {
      if (disposed) return; disposed = true;
      observer.disconnect(); document.removeEventListener('visibilitychange', visible); canvas.removeEventListener('webglcontextlost', lost);
      renderer.setAnimationLoop(null); disposeGarageObject(scene); environment.dispose();
      renderer.renderLists.dispose(); renderer.dispose(); renderer.forceContextLoss();
      canvas.dataset.assetStatus = 'disposed';
    },
  };
}
