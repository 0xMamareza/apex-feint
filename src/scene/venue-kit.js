import * as THREE from 'three';
import { trackPoint } from './track.js';

// Original authored geometry and canvas lettering; no external scenery or textures.
export const PALETTE = { slate: '#263945', steel: '#647985', ivory: '#cdd2c8', dark: '#12222d', concrete: '#69777b', amber: '#efb776', ice: '#c3e6f4', paint: '#4b747c', coral: '#bc674c' };
export const FACILITIES = [
  { name: 'technical-workshop', x: -27, z: -1, w: 20, d: 10, h: 4.1 },
  { name: 'paddock-club', x: 1, z: 11, w: 22, d: 8, h: 4.6 },
  { name: 'race-control', x: 29, z: 0, w: 8, d: 9, h: 8.6 },
  { name: 'pit-garages', x: 4, z: 51, w: 56, d: 10, h: 3.8 },
];

export function kit(scene, prefix) {
  const buckets = new Map(), dummy = new THREE.Object3D(), color = new THREE.Color();
  const materials = {
    solid: new THREE.MeshStandardMaterial({ roughness: .8, metalness: .14 }),
    metal: new THREE.MeshStandardMaterial({ roughness: .43, metalness: .65 }),
    glow: new THREE.MeshBasicMaterial({ toneMapped: false }),
    glass: new THREE.MeshStandardMaterial({ roughness: .22, metalness: .55, color: '#91b3c1', emissive: '#497285', emissiveIntensity: .2 }),
  };
  function box(x, y, z, w, h, d, rgb = PALETTE.slate, a = 0, type = 'solid', tilt = 0) {
    if (![x, y, z, w, h, d, a, tilt].every(Number.isFinite)) throw new Error(`${prefix}: invalid box ${JSON.stringify({x,y,z,w,h,d,a,tilt})}`);
    if (!buckets.has(type)) buckets.set(type, []);
    buckets.get(type).push({ x, y, z, w, h, d, rgb, a, tilt });
  }
  function site(progress, lane) {
    const p = trackPoint(progress, lane);
    return (u, y, v, w, h, d, rgb, type = 'solid', tilt = 0) => box(p.x + u * p.tx - v * p.tz, y, p.z + u * p.tz + v * p.tx, w, h, d, rgb, p.heading, type, tilt);
  }
  function flush() {
    for (const [type, entries] of buckets) {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials[type], entries.length);
      mesh.name = `${prefix}-${type}`;
      entries.forEach((e, i) => {
        dummy.position.set(e.x, e.y, e.z); dummy.rotation.set(0, e.a, e.tilt, 'YXZ'); dummy.scale.set(e.w, e.h, e.d); dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix); mesh.setColorAt(i, color.set(e.rgb));
      });
      mesh.receiveShadow = type !== 'glow'; mesh.castShadow = type === 'solid' || type === 'metal'; mesh.computeBoundingSphere(); scene.add(mesh);
    }
  }
  return { box, site, flush, materials };
}

export function strip(scene, low, high, y, material, start = 0, end = 1, count = 512, name = 'surface') {
  const vertices = [], indices = [], uv = [];
  for (let i = 0; i <= count; i++) {
    const p = start + (end - start) * i / count;
    for (const lane of [low, high]) { const a = trackPoint(p, lane); vertices.push(a.x, y, a.z); }
    uv.push(0, p * 80, 1, p * 80);
    if (i < count) { const j = i * 2; indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
  }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.setIndex(indices); geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material); mesh.name = name; mesh.receiveShadow = true; scene.add(mesh); return mesh;
}

export function wall(scene, lane, bottom, top, material, start = 0, end = 1, name = 'perimeter') {
  const positions = [], uv = [], indices = [], count = Math.ceil((end - start) * 500);
  for (let i = 0; i <= count; i++) {
    const p = trackPoint(start + (end - start) * i / count, lane);
    positions.push(p.x, bottom, p.z, p.x, top, p.z); uv.push(i * .6, 0, i * .6, (top - bottom) * .6);
    if (i < count) { const j = i * 2; indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(indices); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material); mesh.name = name; scene.add(mesh); return mesh;
}

export function sign(scene, text, kicker, x, y, z, width, height, heading = 0, tint = PALETTE.ivory) {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 192;
  const c = canvas.getContext('2d'); c.fillStyle = PALETTE.dark; c.fillRect(0, 0, 1024, 192);
  c.fillStyle = PALETTE.amber; c.fillRect(0, 0, 12, 192); c.font = '500 29px sans-serif'; c.fillText(kicker, 36, 44);
  c.fillStyle = tint; c.font = '900 80px sans-serif'; c.fillText(text, 32, 143, 950);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: texture }));
  const back = new THREE.Mesh(mesh.geometry, mesh.material); back.rotation.y = Math.PI; back.position.z = -.014; mesh.add(back);
  mesh.name = `sign-${text}`; mesh.position.set(x, y, z); mesh.rotation.y = heading; scene.add(mesh); return mesh;
}

export function surface(color, roughness = .86) { return new THREE.MeshStandardMaterial({ color, roughness }); }
