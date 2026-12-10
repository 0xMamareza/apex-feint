import * as THREE from 'three';
import { trackPoint } from './track.js';
import { FACILITIES } from './venue-kit.js';

export const CONDITIONS=Object.freeze(['clear-night','clear-day','wet-day','wet-night','snow-day','snow-night']);

/** Presentation only: fixed-world weather never receives cars, calls, reserves or race state. */
export function buildConditions(scene,{sky,hemisphere,key,rim,renderer}){
  const road=scene.getObjectByName('racing-surface').material;
  const dry={roughness:road.roughness,color:road.color.clone(),bumpScale:road.bumpScale};
  const glow=[];scene.traverse(o=>{if(o.isSprite||o.material?.blending===THREE.AdditiveBlending)glow.push({o,opacity:o.material.opacity});});
  const dummy=new THREE.Object3D();
  const canvas=document.createElement('canvas');canvas.width=32;canvas.height=128;
  const c=canvas.getContext('2d'),g=c.createRadialGradient(16,64,0,16,64,64);
  g.addColorStop(0,'rgba(175,213,231,.45)');g.addColorStop(.4,'rgba(137,183,206,.19)');g.addColorStop(1,'rgba(100,155,185,0)');c.fillStyle=g;c.fillRect(0,0,32,128);
  const reflectionMap=new THREE.CanvasTexture(canvas);
  const reflections=new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:reflectionMap,transparent:true,opacity:.38,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}),28);
  reflections.name='wet-luminaire-reflections';
  for(let i=0;i<28;i++){
    const p=trackPoint((Math.floor(i/2)+.4)/14,i%2?3.7:-3.7);
    dummy.position.set(p.x,.083,p.z);dummy.rotation.set(-Math.PI/2,0,-p.heading);dummy.scale.set(1.6,5.5+(i%3)*1.3,1);dummy.updateMatrix();reflections.setMatrixAt(i,dummy.matrix);
  }
  reflections.computeBoundingSphere();scene.add(reflections);
  const caps=[...FACILITIES.filter(f=>f.name!=='pit-garages').map(f=>({x:f.x,z:f.z,y:f.h+.42,w:f.w+.5,d:f.d+.5})),{x:4,z:52,y:6.36,w:52.5,d:8}];
  const snowCaps=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:'#d8e6e9',roughness:1}),caps.length);
  snowCaps.name='snow-roof-dusting';
  caps.forEach((p,i)=>{dummy.position.set(p.x,p.y,p.z);dummy.rotation.set(0,0,0);dummy.scale.set(p.w,.06,p.d);dummy.updateMatrix();snowCaps.setMatrixAt(i,dummy.matrix);});snowCaps.computeBoundingSphere();scene.add(snowCaps);
  const rainPositions=[],snowPositions=[];
  // Fixed deterministic volume; neither weather distribution nor timing encodes game information.
  for(let i=0;i<600;i++){
    const x=((i*.61803398875)%1-.5)*208,z=((i*.754877666)%1-.5)*156,y=(i*.56984029%1)*24;
    if(i<420)snowPositions.push(x,y,z);
    rainPositions.push(x,y,z,x+.12,y-.85,z+.08);
  }
  const vertex=`uniform float time;uniform float snow;void main(){vec3 p=position;p.y=mod(p.y-time*mix(19.,1.4,snow)+2400.,24.);p.x+=snow*sin(time*.45+position.z)*.65;vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(85./max(1.,-mv.z),1.2,3.8);}`;
  function precipitation(positions,snow){
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    const material=new THREE.ShaderMaterial({uniforms:{time:{value:0},snow:{value:snow}},vertexShader:vertex,fragmentShader:snow?'void main(){if(length(gl_PointCoord-.5)>.5)discard;gl_FragColor=vec4(.88,.94,1.,.72);}':'void main(){gl_FragColor=vec4(.66,.80,.90,.24);}',transparent:true,depthWrite:false});
    const object=snow?new THREE.Points(geo,material):new THREE.LineSegments(geo,material);object.name=snow?'ambient-snow':'ambient-rain';object.frustumCulled=false;scene.add(object);return object;
  }
  const rain=precipitation(rainPositions,0),snow=precipitation(snowPositions,1);
  let choice='clear-night',reduced=false,low=false;
  function getState(){return {choice,day:choice.endsWith('day'),precipitation:choice.startsWith('wet')?'rain':choice.startsWith('snow')?'snow':'none',reducedMotion:reduced,particles:reduced?0:choice.startsWith('wet')?(low?300:600):choice.startsWith('snow')?(low?210:420):0};}
  function update(time,{reducedMotion=false,low:nextLow=false}={}){
    reduced=reducedMotion;low=nextLow;
    rain.visible=choice.startsWith('wet')&&!reduced;snow.visible=choice.startsWith('snow')&&!reduced;
    rain.geometry.setDrawRange(0,low?600:1200);snow.geometry.setDrawRange(0,low?210:420);
    rain.material.uniforms.time.value=snow.material.uniforms.time.value=reduced?0:time;
  }
  function setConditions(next){
    if(!CONDITIONS.includes(next))return getState();
    choice=next;const day=choice.endsWith('day'),wet=choice.startsWith('wet'),snowy=choice.startsWith('snow'),cloud=wet?.8:snowy?1:0;
    sky.uniforms.daylight.value=day?1:0;sky.uniforms.overcast.value=cloud;
    hemisphere.color.set(day?'#c5dcf1':'#a9c5e5');hemisphere.groundColor.set(day?'#63716e':'#253a3a');hemisphere.intensity=day?(cloud?1.65:1.55):.72;
    key.color.set(day?'#fff1d5':'#c3deef');key.intensity=day?(cloud?1.6:3.3):2.15;
    rim.color.set(day?'#dceaff':'#e9b27f');rim.intensity=day?.6:1.25;
    scene.environmentIntensity=day?.7:wet?.62:.48;
    if(scene.fog){scene.fog.color.set(day?(cloud?'#8a9da8':'#a1bccd'):'#263e50');scene.fog.density=snowy?.0038:wet?.0028:.0019;}
    renderer.toneMappingExposure=day?.98:1.08;
    road.roughness=wet?.19:snowy?.94:dry.roughness;road.color.copy(dry.color).multiplyScalar(wet?.65:snowy?1.08:1);road.bumpScale=wet?.004:dry.bumpScale;
    reflections.visible=wet;reflections.material.opacity=day?.19:.38;snowCaps.visible=snowy;
    for(const {o,opacity}of glow)o.material.opacity=opacity*(day?.22:1);
    update(0,{reducedMotion:reduced,low});return getState();
  }
  setConditions(choice);
  return {setConditions,getState,update};
}
