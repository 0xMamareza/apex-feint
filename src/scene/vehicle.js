import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
export { applyVehicleCosmetics } from './garage-cosmetics.js';

// The original GLB is +X forward, +Y up. Keep authored wheel geometry, give it real pivots.
export function buildVehicleModels(root, cars) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse(node => {
    if (!node.isMesh) return;
    let geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    if (geometry.index) { const indexed = geometry; geometry = indexed.toNonIndexed(); indexed.dispose(); }
    for (const key of Object.keys(geometry.attributes)) if (!['position', 'normal'].includes(key)) geometry.deleteAttribute(key);
    geometry.computeBoundingBox();
    const center = geometry.boundingBox.getCenter(new THREE.Vector3());
    const wheel = node.name.startsWith('Wheel_') ? (center.x > 0 ? 2 : 0) + (center.z > 0 ? 1 : 0) : -1;
    const key = `${wheel}:${node.material.uuid}`;
    if (!buckets.has(key)) buckets.set(key, { source: node.material, wheel, parts: [] });
    if (wheel >= 0) geometry.translate(wheel >= 2 ? -1.48 : 1.57, -.4, wheel % 2 ? -.99 : .99);
    buckets.get(key).parts.push(geometry);
  });
  const rigs = cars.map((car, index) => {
    const body = new THREE.Group(); body.name = 'sprung chassis'; car.add(body);
    const wheels = Array.from({ length: 4 }, (_, n) => {
      const steer = new THREE.Group(), spin = new THREE.Group();
      steer.position.set(n >= 2 ? 1.48 : -1.57, .4, n % 2 ? .99 : -.99);
      steer.name = `wheel ${n} steering`; spin.name = 'wheel rotation'; steer.add(spin); car.add(steer);
      return { steer, spin };
    });
    const brakeMaterials = [];
    const label = document.createElement('canvas'); label.width = 256; label.height = 128;
    const c = label.getContext('2d'); c.fillStyle = '#e5ece6'; c.fillRect(0, 0, 256, 128);
    c.fillStyle = '#101b26'; c.font = '900 104px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(index ? '21' : '07', 128, 68);
    const map = new THREE.CanvasTexture(label); map.colorSpace = THREE.SRGBColorSpace;
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(.76, .42), new THREE.MeshStandardMaterial({ map, roughness: .48, polygonOffset: true, polygonOffsetFactor: -1 }));
    panel.rotation.set(-Math.PI / 2, 0, -Math.PI / 2); panel.position.set(1.43, .525, 0); body.add(panel);
    // Soft tarmac pools, not extra real-time lights or a full-screen bloom pass.
    const lampCanvas = document.createElement('canvas'); lampCanvas.width = 256; lampCanvas.height = 128;
    const lc = lampCanvas.getContext('2d'), pixels = lc.createImageData(256, 128);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
      const u = x / 255, v = y / 127, width = .035 + u * .23;
      const glow = Math.max(Math.exp(-Math.pow((v - .32) / width, 2)), Math.exp(-Math.pow((v - .68) / width, 2))) * (1 - u) ** 1.8;
      const n = (y * 256 + x) * 4;
      pixels.data[n] = 171; pixels.data[n + 1] = 214; pixels.data[n + 2] = 231; pixels.data[n + 3] = glow * 90;
    }
    lc.putImageData(pixels, 0, 0);
    const lightTexture = new THREE.CanvasTexture(lampCanvas); lightTexture.colorSpace = THREE.SRGBColorSpace;
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(10, 4), new THREE.MeshBasicMaterial({ map: lightTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .44 }));
    pool.rotation.x = -Math.PI / 2; pool.position.set(7.5, -.008, 0); car.add(pool);
    return { body, wheels, brakeMaterials, numberPanel: panel };
  });
  for (const { source, wheel, parts } of buckets.values()) {
    const geometry = mergeGeometries(parts, false);
    if (source.name === 'Livery_blue') {
      const p = geometry.attributes.position, uv = new Float32Array(p.count * 2);
      // Planar authored livery coordinates in the AF-01's +X-forward metre space.
      for (let n = 0; n < p.count; n++) { uv[n * 2] = (p.getX(n) + 2.8) / 5.6; uv[n * 2 + 1] = (p.getZ(n) + 1.4) / 2.8; }
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    for (let i = 0; i < cars.length; i++) {
      const material = source.name === 'Livery_blue' || source.name === 'Canopy_smoked'
        ? new THREE.MeshPhysicalMaterial({ color: source.color, metalness: source.metalness, roughness: source.roughness }) : source.clone();
      if (source.name === 'Livery_blue') {
        material.color.set(i ? '#ed663f' : '#257def'); material.metalness = .38;
        material.roughness = .26; material.clearcoat = 1; material.clearcoatRoughness = .22;
      }
      if (source.name === 'Canopy_smoked') { material.clearcoat = 1; material.roughness = .16; material.color.set('#15334b'); }
      if (source.name === 'Livery_accent') material.color.set(i ? '#f1d6a1' : '#b8e3f0');
      if (source.name === 'Ceramic_ivory') material.color.set('#e5eee7');
      if (source.name === 'Tyre_rubber') { material.roughness = .9; material.color.set('#111821'); }
      if (source.name === 'Wheel_forged') { material.color.set('#8699a6'); material.roughness = .32; }
      if (source.name === 'Lamp_red') rigs[i].brakeMaterials.push(material);
      material.name = source.name;
      material.envMapIntensity = .85;
      const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = true;
      (wheel < 0 ? rigs[i].body : rigs[i].wheels[wheel].spin).add(mesh);
    }
    parts.forEach(g => g.dispose());
  }
  return rigs;
}

export function applyVehicleMotion(rig, motion) {
  if (!rig) return;
  rig.body.rotation.set(0, 0, motion.pitch);
  // +X is the longitudinal axis: roll around X, pitch around Z.
  rig.body.rotation.x = motion.roll; rig.body.position.y = motion.heave;
  for (let n = 0; n < rig.wheels.length; n++) {
    rig.wheels[n].steer.rotation.y = n >= 2 ? motion.steer : 0;
    rig.wheels[n].spin.rotation.z = -motion.wheel;
  }
  for (const material of rig.brakeMaterials) material.emissiveIntensity = 3 + motion.brake * 7;
}
