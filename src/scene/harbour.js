import * as THREE from 'three';
import { trackPoint } from './track.js';
import { kit, PALETTE as P, sign } from './venue-kit.js';

// The venue retains its dockyard heritage without surrounding the course with water.
export function buildHarbour(scene) {
  const {box,site,flush}=kit(scene,'harbour');
  const gate=trackPoint(.002),gantry=site(.002,0);
  for(const v of [-7.3,7.3]){
    gantry(0,.12,v,1.3,.24,1.3,P.concrete);gantry(0,3.8,v,.23,7.6,.23,P.steel,'metal');gantry(.9,3.8,v,.18,7.6,.18,P.steel,'metal');
    gantry(.45,7.2,v,1.2,.18,.4,P.steel,'metal');
  }
  gantry(.45,7.32,0,1.2,.85,15.2,P.dark,'metal');gantry(-.2,6.83,0,.06,.06,14.4,P.ice,'glow');
  for(let n=0;n<5;n++)gantry(-.24,6.52,-1.7+n*.85,.08,.19,.3,P.amber,'glow');
  sign(scene,'APEX FEINT','HARBOUR CIRCUIT / NIGHT RACE',gate.x-gate.tx*.21,7.34,gate.z-gate.tz*.21,11.8,.85,gate.heading-Math.PI/2);

  // A continuous urban edge, with broad warehouse bases and a few taller silhouettes.
  const windowCanvas=document.createElement('canvas');windowCanvas.width=128;windowCanvas.height=256;
  const c=windowCanvas.getContext('2d');c.fillStyle='#283944';c.fillRect(0,0,128,256);
  for(let y=10;y<256;y+=18)for(let x=8;x<128;x+=18){c.fillStyle=(x*13+y*7)%11<4?'#b3a78b':'#354956';c.fillRect(x,y,7,5);}
  const texture=new THREE.CanvasTexture(windowCanvas);texture.colorSpace=THREE.SRGBColorSpace;
  const cityMaterial=new THREE.MeshStandardMaterial({map:texture,color:'#77828a',emissiveMap:texture,emissive:'#d0b694',emissiveIntensity:.21,roughness:.9});
  const entries=[];
  for(const z of [-148,146])for(let n=0;n<17;n++){
    const x=-168+n*21,h=8+(n*13%19);entries.push({x,y:h/2,z:z+(n%3)*7,w:18,h,d:16});
    box(x,2.1,z-Math.sign(z)*14,21,4.2,15,'#40535e');
    box(x,4.35,z-Math.sign(z)*14,21.8,.18,16,P.dark,0,'metal');
  }
  for(const x of [-178,178])for(let n=0;n<11;n++){const h=9+n*7%17;entries.push({x,y:h/2,z:-87+n*22,w:18,h,d:20});}
  const city=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),cityMaterial,entries.length),dummy=new THREE.Object3D();
  entries.forEach((e,i)=>{dummy.position.set(e.x,e.y,e.z);dummy.scale.set(e.w,e.h,e.d);dummy.updateMatrix();city.setMatrixAt(i,dummy.matrix);});city.computeBoundingSphere();city.name='continuous-industrial-city-edge';scene.add(city);
  // Mid-ground freight district gives low chase views a connected horizon, not empty sea.
  for(const z of [-77,79])for(const x of [-85,-54,49,82]){
    box(x,.08,z,27,.16,17,'#67757b');box(x,3.1,z,26,6,16,'#4e646e');box(x,6.2,z,27,.2,17,P.dark,0,'metal');
    box(x,2.1,z-Math.sign(z)*8.06,22,3,.1,'#314450');
    for(let n=-2;n<=2;n++)box(x+n*4.2,4.9,z-Math.sign(z)*8.13,3.1,.55,.09,'#93a8af',0,'glass');
  }
  // Shared sawtooth clerestory roofs make the freight sheds industrial, not scenery cubes.
  const profile=new THREE.Shape();profile.moveTo(-13,0);profile.lineTo(13,0);
  for(let n=6;n>0;n--){profile.lineTo(-13+n*26/6,1.25);profile.lineTo(-13+(n-1)*26/6,0);}profile.closePath();
  const sawRoof=new THREE.ExtrudeGeometry(profile,{depth:16,bevelEnabled:false});
  const roofMaterial=new THREE.MeshStandardMaterial({color:'#334954',roughness:.65,metalness:.4});
  for(const z of [-77,79])for(const x of [-85,-54,49,82]){
    const roof=new THREE.Mesh(sawRoof,roofMaterial);roof.position.set(x,6.32,z-8);roof.name='freight-shed-sawtooth-roof';scene.add(roof);
    for(let n=0;n<6;n++)box(x-10.8+n*4.33,6.78,z-Math.sign(z)*8.06,3.8,.22,.07,'#b9bdad',0,'glow');
    for(let n=0;n<6;n++)box(x-10.8+n*4.33,2.1,z-Math.sign(z)*8.14,.11,4.2,.12,P.steel,0,'metal');
  }
  // BREAKWATER: the preserved dock retaining wall and crane yard are on dry reclaimed land.
  box(6,.12,-63,78,.24,14,'#5e6f77');box(6,1.45,-68,82,2.8,1.3,'#8d9692');box(6,2.9,-68,83,.18,1.6,P.ivory);
  for(let n=0;n<17;n++){
    box(-34+n*5,1.45,-67.31,.07,2.8,.03,'#51616a');box(-34+n*5,.25,-66.8,.65,.5,.75,P.dark,0,'metal');
  }
  const bw=trackPoint(.43,15.2);
  sign(scene,'BREAKWATER','02 / RECLAIMED DOCKYARD',bw.x,2.5,bw.z,14,1.55,bw.heading+Math.PI);
  for(const x of [-31,37]){
    for(const dx of [-3.1,3.1])box(x+dx,8.5,-63,.38,17,.6,P.steel,0,'metal');
    box(x,17,-63,9,.5,1.2,P.steel,0,'metal');box(x+9,17.4,-63,27,.4,.6,P.steel,0,'metal');
    box(x+18,14.5,-63,.06,5.6,.06,P.steel,0,'metal');box(x+18,11.8,-63,.7,.25,.7,P.amber,0,'metal');
    box(x,18,-63,.23,.21,.23,P.amber,0,'glow');
  }
  // Purpose-built compact beacon on a concrete pad, well outside the passing lane.
  const p=trackPoint(.79,20),tower=new THREE.Group();tower.position.set(p.x,0,p.z);tower.name='grounded-lighthouse-beacon';scene.add(tower);
  const ivory=new THREE.MeshStandardMaterial({color:P.ivory,roughness:.8}),dark=new THREE.MeshStandardMaterial({color:P.dark,roughness:.6,metalness:.4});
  const add=(geo,mat,y)=>{const mesh=new THREE.Mesh(geo,mat);mesh.position.y=y;tower.add(mesh);return mesh;};
  add(new THREE.BoxGeometry(6,.28,6),ivory,.08);
  add(new THREE.CylinderGeometry(.8,1.35,7.8,16),ivory,4.12);
  add(new THREE.CylinderGeometry(1,1.1,.9,16),dark,5.8);
  add(new THREE.CylinderGeometry(1.48,1.48,.2,16),dark,8.15);
  add(new THREE.CylinderGeometry(.85,.85,.85,16),new THREE.MeshBasicMaterial({color:P.amber}),8.7);
  add(new THREE.ConeGeometry(1.4,.8,16),dark,9.52);
  const beacon=new THREE.Group();beacon.position.y=8.7;tower.add(beacon);
  const beamGeo=new THREE.ConeGeometry(2.7,30,12,1,true);beamGeo.translate(0,-15,0);beamGeo.rotateZ(Math.PI/2);
  const beam=new THREE.Mesh(beamGeo,new THREE.MeshBasicMaterial({color:'#e4c894',transparent:true,opacity:.018,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending}));beacon.add(beam);
  const ls=trackPoint(.79,15.4);sign(scene,'LIGHTHOUSE BEND','03 / LATE APEX · PASSING ZONE',ls.x,2.25,ls.z,14.3,1.4,ls.heading+Math.PI);
  // Reflective chevrons and distance boards sit outside the paint, not on the road.
  for(let n=0;n<5;n++){
    const p=trackPoint(.735+n*.026,13.3);const put=site(.735+n*.026,13.3);
    put(0,.9,0,.07,1.8,.07,P.steel,'metal');sign(scene,'› ›','',p.x,1.35,p.z,2.6,.8,p.heading+Math.PI);
  }
  const mast=site(.31,-13.7);mast(0,5,0,.3,10,.3,P.steel,'metal');mast(0,8.1,0,2.3,3.8,.7,P.dark);
  for(let n=0;n<3;n++)mast(0,9-n*.9,.4,1.6,.22,.04,P.amber,'glow');
  flush();
  return {update(time,{reducedMotion=false,low=false}={}){beacon.rotation.y=reducedMotion?.65:time*.16;beam.visible=!reducedMotion&&!low;}};
}
