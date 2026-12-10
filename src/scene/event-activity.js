import * as THREE from 'three';
import { trackPoint } from './track.js';
import { kit, PALETTE as P } from './venue-kit.js';

// Only this deliberately small public vocabulary is read. No action, winner or reserve telemetry.
export function buildEventActivity(scene){
  const {box,site,flush}=kit(scene,'event-crew'),cameraRigs=[],people=[];
  const dummy=new THREE.Object3D();
  function person(progress,lane,marshal=false){
    const p=trackPoint(progress,lane),put=site(progress,lane);
    for(const v of [-.13,.13]){put(0,.35,v,.23,.62,.18,P.dark);put(-.07,.08,v,.38,.14,.23,P.dark);}
    put(0,1.04,0,.37,.79,.43,marshal?'#d78541':'#537184');
    put(-.20,1.13,0,.025,.095,.46,'#dcd3af');put(0,1.54,0,.26,.29,.26,'#c89b7b');
    put(0,1.72,0,.34,.11,.34,marshal?P.ivory:P.dark);put(0,1.55,.16,.13,.18,.07,P.dark,'metal');
    people.push({p,marshal});return p;
  }
  for(const [progress,lane]of[[.002,-10.5],[.4,14.4],[.77,14.4]])person(progress,lane,true);
  for(const [progress,lane]of[[.23,-11.2],[.59,14.5],[.87,14.4]]){
    const p=person(progress,lane),put=site(progress,lane);
    for(const u of [-.35,.35])put(u,.85,-.7,.06,1.7,.06,P.steel,'metal',u*.4);
    put(0,1.6,-.7,.8,.16,.36,P.dark,'metal');
    const rig=new THREE.Group(),body=new THREE.Mesh(new THREE.BoxGeometry(.8,.4,.4),new THREE.MeshStandardMaterial({color:P.dark,roughness:.5}));
    const lens=new THREE.Mesh(new THREE.CylinderGeometry(.13,.17,.22,8),new THREE.MeshStandardMaterial({color:'#344b5c',metalness:.65,roughness:.17}));lens.rotation.x=Math.PI/2;lens.position.z=.29;rig.add(body,lens);rig.position.set(p.x+p.tz*.7,1.87,p.z-p.tx*.7);
    const road=trackPoint(progress);rig.lookAt(road.x,.6,road.z);rig.name='broadcast-camera-rig';cameraRigs.push({rig,yaw:rig.rotation.y});scene.add(rig);
  }
  // Pit engineers on the garage apron, well away from the fast pit merge.
  for(const progress of [.025,.065,.10])person(progress,16);
  const crewArms=new THREE.InstancedMesh(new THREE.BoxGeometry(.13,.48,.14),new THREE.MeshStandardMaterial({color:'#697e89',roughness:.9}),people.length*2);crewArms.name='working-crew-arms';scene.add(crewArms);
  const flagCanvas=document.createElement('canvas');flagCanvas.width=flagCanvas.height=64;const fc=flagCanvas.getContext('2d');
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){fc.fillStyle=(x+y)%2?'#18232b':'#eee9db';fc.fillRect(x*8,y*8,8,8);}
  const flagMap=new THREE.CanvasTexture(flagCanvas);flagMap.colorSpace=THREE.SRGBColorSpace;
  const flagGeo=new THREE.PlaneGeometry(1.05,.72,8,3);flagGeo.translate(.525,0,0);
  const finishFlag=new THREE.Mesh(flagGeo,new THREE.MeshStandardMaterial({map:flagMap,side:THREE.DoubleSide,roughness:.9}));
  const marshal=people[0].p;finishFlag.position.set(marshal.x,2.1,marshal.z);finishFlag.rotation.y=marshal.heading;finishFlag.name='finish-marshal-flag';scene.add(finishFlag);
  const pole=new THREE.Mesh(new THREE.CylinderGeometry(.018,.018,1.2,5),new THREE.MeshStandardMaterial({color:P.steel}));pole.position.y=-.35;finishFlag.add(pole);
  const screenCanvas=document.createElement('canvas');screenCanvas.width=512;screenCanvas.height=256;const sc=screenCanvas.getContext('2d');
  const screenTexture=new THREE.CanvasTexture(screenCanvas);screenTexture.colorSpace=THREE.SRGBColorSpace;
  const screenMaterial=new THREE.MeshBasicMaterial({map:screenTexture,toneMapped:false});
  for(const progress of [.12,.47,.83]){
    const p=trackPoint(progress,16);box(p.x,1.9,p.z,.18,3.8,.18,P.steel,0,'metal');
    const screen=new THREE.Mesh(new THREE.PlaneGeometry(5.2,2.6),screenMaterial);screen.position.set(p.x,4.5,p.z);screen.rotation.y=p.heading+Math.PI;
    const back=new THREE.Mesh(screen.geometry,screenMaterial);back.rotation.y=Math.PI;back.position.z=-.03;screen.add(back);screen.name='trackside-venue-tv';scene.add(screen);
  }
  flush();
  let type='grid',time=0,started=0,screenTick=-1,reduced=false;
  function getState(){return {type,reaction:type==='finish'?Math.max(0,1-(time-started)/9):type==='sector'?Math.max(0,1-(time-started)/2):0,crew:people.length,tvScreens:3};}
  function paintScreen(tick){
    sc.fillStyle='#13242d';sc.fillRect(0,0,512,256);sc.fillStyle=type==='finish'?'#f0d7a1':'#a7d6e5';sc.font='bold 30px sans-serif';sc.fillText(type==='finish'?'CLASSIFIED / FINISH':'LIVE / HARBOUR',22,43);
    sc.strokeStyle='#4b747c';sc.lineWidth=7;sc.beginPath();for(let i=0;i<=80;i++){const p=trackPoint(i/80),x=256+p.x*2.7,y=143+p.z*1.1;if(i===0)sc.moveTo(x,y);else sc.lineTo(x,y);}sc.stroke();
    sc.fillStyle='#cdd2c8';sc.font='17px sans-serif';sc.fillText(type==='finish'?'RACE COMPLETE':'VENUE FEED / HARBOUR CIRCUIT',22,239);
    for(let i=0;i<24;i++){sc.fillStyle=type==='finish'?(i%2?'#18232b':'#e9e7da'):((i+tick)%8<3?'#b99460':'#324d5c');sc.fillRect(22+i*20,57,17,7);}screenTexture.needsUpdate=true;
  }
  function update(nextTime,{reducedMotion=false,low=false}={}){
    time=Number.isFinite(nextTime)?nextTime:time;reduced=reducedMotion;const t=reduced?0:time,reaction=getState().reaction;
    people.forEach(({p,marshal},i)=>{for(let side=0;side<2;side++){
      dummy.position.set(p.x+(side?1:-1)*p.tx*.22,1.13,p.z+(side?1:-1)*p.tz*.22);
      dummy.rotation.set(0,p.heading,(side?1:-1)*(marshal&&type==='finish'?1.5:.25+Math.sin(t*1.25+i)*.16),'YXZ');dummy.scale.set(1,1,1);dummy.updateMatrix();crewArms.setMatrixAt(i*2+side,dummy.matrix);
    }});crewArms.instanceMatrix.needsUpdate=true;crewArms.computeBoundingSphere();
    for(let i=0;i<cameraRigs.length;i++){const {rig,yaw}=cameraRigs[i];rig.rotation.y=yaw+(reduced?0:Math.sin(t*.23+i)*.10);}
    finishFlag.visible=type==='finish';finishFlag.rotation.z=reduced?-.25:Math.sin(t*4)*.35*reaction;
    const vertices=flagGeo.attributes.position;for(let i=0;i<vertices.count;i++){const x=vertices.getX(i);vertices.setZ(i,reduced?0:Math.sin(t*5-x*5)*x*.12*reaction);}vertices.needsUpdate=true;
    const tick=reduced?0:Math.floor(time*(low?1:4));if(tick!==screenTick){screenTick=tick;paintScreen(tick);}
  }
  function setEvent(event){
    if(!event||event.confirmed!==true||!['grid','sector','finish','reset'].includes(event.type))return false;
    const next=event.type==='reset'?'grid':event.type;
    if(event.type!=='reset'&&(next===type||type==='finish'&&next==='sector'))return false;
    type=next;started=time;screenTick=-1;update(time,{reducedMotion:reduced});return true;
  }
  update(0);return {update,setEvent,getState};
}
