import * as THREE from 'three';
import { GARAGE_CATALOG, validateGarageLook } from './garage-state.js';

function texture(canvas) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// One 1024×512 original vector-painted skin; coordinates match vehicle.js planar UVs.
function paintSkin(look, paint, accent) {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 512;
  const c = canvas.getContext('2d');
  c.fillStyle = paint; c.fillRect(0, 0, 1024, 512);
  c.fillStyle = accent;
  if (look.livery === 'works') {
    c.fillRect(0, 91, 1024, 22); c.fillRect(0, 399, 1024, 22);
    // Original paired AF chevrons, not sponsor or manufacturer marks.
    for (const y of [145, 367]) {
      c.beginPath(); c.moveTo(330, y - 25); c.lineTo(400, y); c.lineTo(330, y + 25); c.lineTo(352, y); c.closePath(); c.fill();
    }
  } else if (look.livery === 'vector') {
    c.fillRect(0, 0, 180, 512);
    for (const x of [430, 490, 550]) {
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 25, 0); c.lineTo(x - 100, 512); c.lineTo(x - 125, 512); c.closePath(); c.fill();
    }
  } else {
    c.fillRect(0, 108, 1024, 55);
    c.strokeStyle = accent; c.lineWidth = 12;
    for (const y of [212, 350]) { c.beginPath(); c.ellipse(315, y, 42, 30, -.4, 0, Math.PI * 2); c.stroke(); c.fillRect(300, y - 5, 65, 10); }
  }
  return texture(canvas);
}

export function restoreVehicleCosmetics(rig) {
  if (!rig?.cosmeticLook) return;
  const maps=new Set();
  for(const [m,base] of rig.cosmeticBase.materials){
    if(m.map!==base.map&&m.map)maps.add(m.map);
    m.map=base.map;m.color.copy(base.color);m.metalness=base.metalness;m.needsUpdate=true;
  }
  maps.forEach(map=>map.dispose());
  if(rig.numberPanel){
    const map=rig.numberPanel.material.map;
    map.image.getContext('2d').putImageData(rig.cosmeticBase.number,0,0);
    map.needsUpdate=true;delete rig.numberPanel.userData.cosmeticNumber;
  }
  for(const wheel of rig.wheels)if(wheel.aeroDisc)wheel.aeroDisc.visible=false;
  delete rig.cosmeticLook;
}

/** Visual-only: call for the player's rig, never both cars or any signed seat data. */
export function applyVehicleCosmetics(rig, value) {
  const look = validateGarageLook(value);
  if (!rig || !look) return false;
  if (rig.cosmeticLook && Object.keys(look).every(key=>look[key]===rig.cosmeticLook[key])) return true;
  if (!rig.cosmeticBase) {
    const materials=new Map();
    for (const root of [rig.body,...rig.wheels.map(w=>w.spin)]) root.traverse(({material:m})=>{
      if (['Livery_blue','Livery_accent','Wheel_forged'].includes(m?.name))materials.set(m,{map:m.map,color:m.color.clone(),metalness:m.metalness});
    });
    const image=rig.numberPanel?.material.map.image;
    rig.cosmeticBase={materials,number:image?.getContext('2d').getImageData(0,0,image.width,image.height)};
  }
  const paint = GARAGE_CATALOG.paint.find(p => p.id === look.paint).color;
  const accent = GARAGE_CATALOG.livery.find(p => p.id === look.livery).accent;
  const rim = GARAGE_CATALOG.rims.find(p => p.id === look.rims).color;
  const skin = paintSkin(look, paint, accent), oldMaps = new Set();
  rig.body.traverse(node => {
    if (!node.isMesh) return;
    const m = node.material;
    if (m.name === 'Livery_blue') {
      if (m.map&&m.map!==rig.cosmeticBase.materials.get(m)?.map) oldMaps.add(m.map);
      m.color.set('#ffffff'); m.map = skin; m.needsUpdate = true;
    }
    if (m.name === 'Livery_accent') m.color.set(accent);
  });
  oldMaps.forEach(map => map.dispose());
  // Repaint the existing physical nose panel, without changing its mesh or chain identity.
  const panel = rig.numberPanel;
  if (panel) {
    const c = panel.material.map.image.getContext('2d');
    c.fillStyle = '#e5ece6'; c.fillRect(0, 0, 256, 128);
    c.fillStyle = '#101b26'; c.font = '900 104px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(look.number, 128, 68);
    panel.material.map.needsUpdate = true;
    panel.userData.cosmeticNumber = look.number;
  }
  for (let n = 0; n < rig.wheels.length; n++) {
    const wheel = rig.wheels[n];
    wheel.spin.traverse(node => {
      if (!node.isMesh) return;
      if (node.material.name === 'Wheel_forged') { node.material.color.set(rim); node.material.metalness = .8; }
      if (node.material.name === 'Livery_accent') node.material.color.set(accent);
    });
    if (!wheel.aeroDisc && look.rims === 'aero') {
      const disc = new THREE.Mesh(new THREE.RingGeometry(.066, .269, 32), new THREE.MeshStandardMaterial({ color: rim, metalness: .8, roughness: .35, side: THREE.DoubleSide }));
      disc.name = 'AF aero rim cover'; disc.position.z = n % 2 ? .169 : -.169;
      wheel.spin.add(disc); wheel.aeroDisc = disc;
    }
    if (wheel.aeroDisc) wheel.aeroDisc.visible = look.rims === 'aero';
  }
  rig.cosmeticLook = { ...look };
  return true;
}

// Deduplicate shared batched geometry/materials and all texture slots.
export function disposeGarageObject(root) {
  const resources = new Set();
  root.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    for (const material of (Array.isArray(node.material) ? node.material : [node.material])) {
      if (!material) continue;
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  });
  resources.forEach(resource => resource.dispose());
}
