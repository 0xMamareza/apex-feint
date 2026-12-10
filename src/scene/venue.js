import * as THREE from 'three';
import { trackPoint } from './track.js';
import { kit, PALETTE as P, sign } from './venue-kit.js';
import { buildEventActivity } from './event-activity.js';

// Human scale, crew activity and restrained LED/flag motion across all three sectors.
export function buildVenue(scene) {
  const {box,site,flush}=kit(scene,'venue'),dummy=new THREE.Object3D(),color=new THREE.Color();
  const heads=[],arms=[],flags=[],leds=[];
  let spectators=0,seed=85921;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  const shirts=['#b88156','#5e8297','#d6d1bc','#9e5e49','#567c79','#394b60'];
  const skins=['#dbad89','#996e55','#ebbda1','#6b4c42'];
  function person(p,u,y,v,crew=false){
    const x=p.x+u*p.tx-v*p.tz,z=p.z+u*p.tz+v*p.tx,h=crew?1.18:.68+random()*.2;
    const rgb=crew?'#b66f4c':shirts[Math.floor(random()*shirts.length)];
    box(x,y+h/2,z,.33,h,.27,rgb,p.heading);
    heads.push({x,y:y+h+.13,z,rgb:skins[Math.floor(random()*skins.length)]});
    if(random()<.18&&!crew)arms.push({x:x+p.tx*.23,y:y+h*.7,z:z+p.tz*.23,a:p.heading,rgb,phase:random()*6.28});
    if(!crew)spectators++;
  }
  function stand(progress,lane,width,rows,label){
    const p=trackPoint(progress,lane),put=site(progress,lane),side=Math.sign(lane);
    put(0,.1,side*1.6,width+1,.2,5.9,P.concrete);
    for(let r=0;r<rows;r++){
      const v=side*r*.83,y=.35+r*.43;
      put(0,y/2,v,width,y,.84,r%2?'#536674':'#60737c');
      put(0,y+.04,v-side*.34,width,.06,.12,P.ivory,'metal');
      for(let j=0;j<Math.floor(width/.66);j++){
        const u=(j-(Math.floor(width/.66)-1)/2)*.66;
        if(Math.abs(u)<.70||random()<.14)continue;
        person(p,u,y,v);
      }
    }
    const rear=side*((rows-1)*.83+.5),roof=rows*.43+2.7;
    for(const u of [-width*.47,0,width*.47])put(u,roof/2,rear,.20,roof,.20,P.steel,'metal');
    put(0,roof,rear-side*1.8,width+1.1,.20,4.4,P.dark,'metal');
    put(0,roof-.15,rear-side*3.7,width,.055,.10,P.ice,'glow');
    const front=rear-side*3.9;
    sign(scene,label,'HARBOUR CIRCUIT / GRANDSTAND',p.x-front*p.tz,roof-.4,p.z+front*p.tx,width,.72,p.heading+(side>0?Math.PI:0));
    for(const u of [-width*.35,width*.35]){
      put(u,roof+.8,rear,.065,1.6,.065,P.steel,'metal');flags.push({x:p.x+u*p.tx-rear*p.tz,y:roof+1.3,z:p.z+u*p.tz+rear*p.tx,a:p.heading});
    }
  }
  // Outside bends: spectators stay behind the engineered fence and out of car sightlines.
  stand(.91,19,21,5,'HARBOUR');stand(.42,20,21,5,'BREAKWATER');stand(.76,20,21,5,'LIGHTHOUSE');
  // Upper pit terrace with a credible slab, guard rail and people standing on the roof.
  box(4,6.42,51.4,49,.16,5.8,P.concrete);
  for(let n=0;n<12;n++)box(-19+n*4.2,6.98,48.48,.06,1.0,.07,P.steel,0,'metal');
  box(4,7.46,48.48,49,.06,.07,P.steel,0,'metal');box(4,6.56,48.35,49,.06,.08,P.amber,0,'glow');
  const terrace={x:0,z:0,tx:1,tz:0,heading:0};
  for(let row=0;row<2;row++)for(let n=0;n<57;n++)if(random()>.18)person(terrace,-19+n*.8,6.52,49.5+row*.9);
  for(const x of [-16,4,24]){box(x,7.5,53,.065,2,.065,P.steel,0,'metal');flags.push({x,y:8.1,z:53,a:0});}
  // Crew stations along the safe side of the pit wall, clear of the fast pit lane.
  for(let n=0;n<5;n++){
    const p=trackPoint(.014+n*.018,8.9),put=site(.014+n*.018,8.9);
    put(0,1.25,0,1.55,.12,.8,P.steel,'metal');put(0,1.48,-.1,1.15,.36,.10,P.ice,'glow');
    person(p,-.45,.05,.67,true);person(p,.45,.05,.67,true);
  }
  // Service vehicles occupy painted paddock parking, never the racetrack or a building.
  for(let n=0;n<5;n++){
    const x=-14+n*7;
    box(x,.69,-3,3.8,1.1,1.8,n===2?'#c29860':P.ivory);
    box(x+.88,1.35,-3,1.5,.75,1.74,'#9babb0');box(x+1.65,1.4,-3,.10,.55,1.58,P.dark,0,'glass');
    for(const dx of [-1.12,1.15])for(const dz of [-.84,.84])box(x+dx,.35,-3+dz,.66,.64,.27,P.dark);
    box(x+.8,1.79,-3,.7,.08,.28,P.amber,0,'glow');
  }
  // Mown planter beds / bollards articulate the service area without fake terrain.
  for(const [x,z,w] of [[-25,8,15],[17,16.9,10],[-15,-16.5,13]]){
    box(x,.14,z,w,.3,1.25,'#899390');box(x,.32,z,w-.3,.1,.95,'#485d51');
    for(let n=-2;n<=2;n++)box(x+n*w/5,.56,z,1.35,.55,.72,'#3f5b50');
  }
  // A low LED ribbon per sector: neutral ambient motion, not private race telemetry.
  for(const progress of [.08,.47,.83]){
    const p=trackPoint(progress,13.4),put=site(progress,13.4);
    put(0,.65,0,12,1.0,.30,P.dark);put(0,1.18,0,12.2,.08,.36,P.steel,'metal');
    for(let n=0;n<18;n++)leds.push({x:p.x+(n-8.5)*.62*p.tx+p.tz*.17,y:.8,z:p.z+(n-8.5)*.62*p.tz-p.tx*.17,a:p.heading,phase:n*.15+progress*4});
  }
  flush();
  const headMesh=new THREE.InstancedMesh(new THREE.SphereGeometry(.5,6,4),new THREE.MeshStandardMaterial({roughness:.92}),heads.length);
  heads.forEach((p,i)=>{dummy.position.set(p.x,p.y,p.z);dummy.scale.set(.23,.25,.23);dummy.rotation.set(0,0,0);dummy.updateMatrix();headMesh.setMatrixAt(i,dummy.matrix);headMesh.setColorAt(i,color.set(p.rgb));});headMesh.name='spectator-heads';headMesh.computeBoundingSphere();scene.add(headMesh);
  const armMesh=new THREE.InstancedMesh(new THREE.BoxGeometry(.11,.47,.12),new THREE.MeshStandardMaterial({roughness:.9}),arms.length);armMesh.name='spectator-ambient-arms';scene.add(armMesh);
  arms.forEach((p,i)=>armMesh.setColorAt(i,color.set(p.rgb)));
  const ledMesh=new THREE.InstancedMesh(new THREE.BoxGeometry(.42,.14,.04),new THREE.MeshBasicMaterial({toneMapped:false}),leds.length);ledMesh.name='sector-led-ribbons';scene.add(ledMesh);
  leds.forEach((p,i)=>{dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,p.a,0);dummy.scale.set(1,1,1);dummy.updateMatrix();ledMesh.setMatrixAt(i,dummy.matrix);});ledMesh.computeBoundingSphere();
  const flagGeo=new THREE.PlaneGeometry(1.3,.57,8,2);flagGeo.translate(.65,0,0);
  const flagMat=new THREE.MeshStandardMaterial({color:'#c7ac7b',side:THREE.DoubleSide,roughness:.9});
  const flagMeshes=flags.map(p=>{const mesh=new THREE.Mesh(flagGeo,flagMat);mesh.position.set(p.x,p.y,p.z);mesh.rotation.y=p.a;scene.add(mesh);return mesh;});
  const ice=new THREE.Color('#a7d6e5'),amber=new THREE.Color('#d7aa6e'),activity=buildEventActivity(scene);
  function update(time,{reducedMotion=false,low=false}={}){
    activity.update(time,{reducedMotion,low});
    const event=activity.getState(),reaction=reducedMotion?(event.type==='finish'?.7:0):event.reaction;
    const t=reducedMotion?0:time,vertices=flagGeo.getAttribute('position');
    for(let i=0;i<vertices.count;i++){const u=vertices.getX(i);vertices.setZ(i,Math.sin(t*2.7-u*4)*u*.10);}vertices.needsUpdate=true;
    for(let i=0;i<flagMeshes.length;i++)flagMeshes[i].rotation.y=flags[i].a+.10*Math.sin(t*.8+i);
    arms.forEach((p,i)=>{dummy.position.set(p.x,p.y+reaction*.55,p.z);dummy.rotation.set(0,p.a,.6+reaction*1.5+Math.sin(t*(1.6+reaction*3)+p.phase)*(.18+reaction*.2),'YXZ');dummy.scale.set(1,1,1);dummy.updateMatrix();armMesh.setMatrixAt(i,dummy.matrix);});
    armMesh.instanceMatrix.needsUpdate=true;armMesh.computeBoundingSphere();
    leds.forEach((p,i)=>{color.copy(i<18?amber:ice).multiplyScalar(.57+.17*Math.sin((low?0:t)*.9-p.phase));ledMesh.setColorAt(i,color);});ledMesh.instanceColor.needsUpdate=true;
  }
  update(0);
  return {spectators,update,setEvent:activity.setEvent,getEventState:activity.getState};
}
