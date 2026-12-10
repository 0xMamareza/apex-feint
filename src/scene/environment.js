import * as THREE from 'three';
export { buildConditions } from './conditions.js';
import { trackPoint, TRACK_WIDTH } from './track.js';
import { kit, PALETTE as P, FACILITIES, strip, wall, sign, surface } from './venue-kit.js';

export function buildCircuit(scene) {
  const { box, site, flush } = kit(scene, 'circuit');
  // Continuous reclaimed industrial district: no island, mountains or water underneath cars.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600,1600),surface('#34434b'));
  ground.name='continuous-dry-land'; ground.rotation.x=-Math.PI/2; ground.position.y=-.12; ground.receiveShadow=true; scene.add(ground);
  box(-1,-.08,3,184,.08,136,'#46535b');
  const asphalt=surface('#25313c',.86), concrete=surface('#68777d'), white=surface(P.ivory), paint=surface(P.paint);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const c=canvas.getContext('2d'), pixels=c.createImageData(128,128);
  for(let i=0;i<pixels.data.length;i+=4){const n=155+Math.floor(((Math.sin(i*12.9898)*43758.5453)%1+1)*35);pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=n;pixels.data[i+3]=255;}
  c.putImageData(pixels,0,0);
  const aggregate=new THREE.CanvasTexture(canvas);aggregate.wrapS=aggregate.wrapT=THREE.RepeatWrapping;aggregate.repeat.set(4,1);
  asphalt.roughnessMap=aggregate;asphalt.bumpMap=aggregate;asphalt.bumpScale=.012;
  strip(scene,-9.1,10.1,-.005,concrete,0,1,512,'engineered-runoff');
  strip(scene,-7.3,7.3,.012,paint);strip(scene,-6.25,6.25,.026,asphalt);
  strip(scene,-TRACK_WIDTH/2,TRACK_WIDTH/2,.055,asphalt,0,1,512,'racing-surface');
  for(const lane of [-5.12,5.12])strip(scene,lane-.065,lane+.065,.069,white);
  for(const [a,b] of [[.18,.31],[.39,.53],[.70,.86]]){
    strip(scene,6.3,12.5,.006,concrete,a,b,90);strip(scene,7.1,8.7,.019,paint,a,b,90);
  }
  const rubber=new THREE.MeshStandardMaterial({color:'#111b23',roughness:.8,transparent:true,opacity:.20,depthWrite:false});
  for(const [a,b] of [[.18,.31],[.4,.51],[.72,.87]]){strip(scene,-.8,-.49,.058,rubber,a,b,60);strip(scene,.49,.8,.058,rubber,a,b,60);}
  for(let i=0;i<300;i++)for(const side of [-1,1]){
    const p=trackPoint(i/300,side*5.66);box(p.x,.09,p.z,1.16,.12,.94,i%4<2?P.coral:P.ivory,p.heading);
    if(i%5===0){const d=trackPoint(i/300,side*6.36);box(d.x,.045,d.z,.8,.02,.25,P.dark,d.heading,'metal');}
    if(i%3===0&&!(side===1&&(i<44||i>279))){const f=trackPoint(i/300,side<0?-8.7:12.9);box(f.x,1.61,f.z,.085,2.85,.085,P.steel,f.heading,'metal');}
  }
  // Continuous low walls and open welded-mesh fencing, not a ring of generic blocks.
  const wallMat=new THREE.MeshStandardMaterial({color:'#9aa5a3',roughness:.92,side:THREE.DoubleSide});
  const fenceCanvas=document.createElement('canvas');fenceCanvas.width=fenceCanvas.height=64;
  const fc=fenceCanvas.getContext('2d');fc.strokeStyle='#637b88';fc.lineWidth=.85;
  for(let k=-64;k<=64;k+=16){fc.beginPath();fc.moveTo(k,0);fc.lineTo(k+64,64);fc.stroke();fc.beginPath();fc.moveTo(k+64,0);fc.lineTo(k,64);fc.stroke();}
  const fenceMap=new THREE.CanvasTexture(fenceCanvas);fenceMap.wrapS=fenceMap.wrapT=THREE.RepeatWrapping;
  const fenceMat=new THREE.MeshStandardMaterial({map:fenceMap,side:THREE.DoubleSide,alphaTest:.25,roughness:.7,metalness:.25});
  const railMat=new THREE.MeshStandardMaterial({color:P.steel,side:THREE.DoubleSide});
  for(const [lane,start,end] of [[-8.7,0,1],[12.9,.145,.93]]){
    wall(scene,lane,.04,.69,wallMat,start,end,'continuous-safety-wall');wall(scene,lane,.69,3.05,fenceMat,start,end,'perimeter-wire-fence');
    for(const h of [.73,3.02])wall(scene,lane,h,h+.045,railMat,start,end);
  }
  // Paved, marked, connected pit lane and open garage apron.
  strip(scene,6.4,15.1,.035,asphalt,-.07,.14,150,'pit-lane-merge');strip(scene,6.8,6.94,.072,surface('#c19b63'),-.065,.14,150);
  box(4,.016,41.5,65,.025,9,'#34434c');
  for(let x=-24;x<33;x+=3)box(x,.044,39.4,1.4,.012,.13,P.ivory);
  for(let x=-21;x<31;x+=6){box(x,.046,43.1,4.7,.012,.12,P.amber);box(x-2.35,.046,44.3,.10,.012,2.5,P.amber);}
  wall(scene,7.6,.07,.62,wallMat,-.025,.10,'pit-wall');
  for(let i=0;i<26;i++){const p=trackPoint(-.055+i*.0068,10.6);box(p.x,.05,p.z,.11,.012,2.1,P.ivory,p.heading-.5);}
  const start=trackPoint(0);
  for(let row=0;row<2;row++)for(let col=0;col<14;col++)if((row+col)%2===0){const u=row*.45,v=-5.2+col*.78;box(start.x+u*start.tx-v*start.tz,.076,start.z+u*start.tz+v*start.tx,.45,.012,.78,P.ivory,start.heading);}
  for(let i=0;i<5;i++)for(const lane of [-2.4,2.4]){const put=site(-.012-i*.022,lane);put(0,.071,0,.09,.012,2.1,P.ivory);put(-.42,.071,-1.02,.85,.012,.08,P.ivory);}
  // Dry infield circulation loop and parking, with separate audited facility footprints.
  box(-4,-.004,0,87,.04,34,'#3c4a52');box(-5,.027,-10.7,77,.035,4.6,'#2b3943');box(-4,.027,20,76,.035,4,'#2b3943');
  for(const x of [-43,35])box(x,.026,5,4,.035,29,'#2b3943');
  for(let x=-40;x<35;x+=5){box(x,.051,-10.7,2,.012,.11,P.ivory);box(x,.051,20,2,.012,.11,P.ivory);}
  for(let n=0;n<9;n++){box(-18+n*4.2,.03,-3.1,.09,.012,5.1,'#87969a');box(-16+n*4.2,.03,-5.65,4,.012,.08,'#87969a');}
  for(const f of FACILITIES){
    box(f.x,.08,f.z,f.w+.9,.18,f.d+.9,'#8e9999');if(f.name==='pit-garages')continue;
    box(f.x,f.h/2+.16,f.z,f.w,f.h,f.d,f.name==='technical-workshop'?'#73818a':P.ivory);
    box(f.x,f.h+.27,f.z,f.w+.7,.24,f.d+.9,P.dark,0,'metal');
    box(f.x,f.h*.69,f.z+f.d/2+.035,f.w*.87,f.h*.22,.08,'#97acb5',0,'glass');
    for(let x=f.x-f.w/2+1;x<f.x+f.w/2;x+=3)box(x,f.h/2,f.z+f.d/2+.10,.10,f.h,.14,P.steel,0,'metal');
    box(f.x,f.h+.17,f.z+f.d/2+.5,f.w+.4,.075,.10,P.ice,0,'glow');
  }
  // Runoff hatch bands, laid on concrete rather than floating prop obstacles.
  for(const [a,b] of [[.18,.31],[.39,.53],[.70,.86]])for(let p=a;p<b;p+=.008){
    const put=site(p,10.5);put(0,.028,0,.12,.012,2.1,P.ivory,'solid',.0);
  }
  // Facility roofs and every road-facing elevation receive a deliberate architectural rhythm.
  for(const f of FACILITIES.filter(f=>f.name!=='pit-garages')){
    const z=f.z-f.d/2-.06;
    box(f.x,.56,z,f.w,.9,.13,P.slate);
    box(f.x,f.h*.67,z,f.w*.87,f.h*.20,.09,'#87a2ae',0,'glass');
    for(let x=f.x-f.w/2+.6;x<f.x+f.w/2;x+=3.0){
      box(x,f.h/2,z-.04,.085,f.h,.12,P.steel,0,'metal');
      box(x,1.35,z-.08,.085,2.4,.13,P.amber,0,'glow');
    }
    box(f.x-f.w*.25,f.h+.65,f.z,2.8,.7,2.0,P.steel,0,'metal');
    box(f.x+f.w*.25,f.h+.55,f.z+1,2.0,.5,1.5,P.slate,0,'metal');
    box(f.x,f.h+.15,z-.25,f.w+.5,.11,.5,P.dark,0,'metal');
    for(const side of [-1,1]){
      box(f.x+side*(f.w/2+.05),f.h*.67,f.z,.09,f.h*.20,f.d*.75,'#87a2ae',0,'glass');
      box(f.x+side*(f.w/2+.08),.5,f.z,.13,.8,f.d,P.slate);
    }
  }
  sign(scene,'TECHNICAL','SCRUTINEERING / SERVICE',-27,3,4.13,14,1);
  sign(scene,'PADDOCK CLUB','HARBOUR CIRCUIT',1,3.3,15.13,15,1);sign(scene,'RACE CONTROL','TIMING / MARSHALS',29,6.8,4.65,7.5,1.1);
  // Nine deep warm garages, upper hospitality glazing and steel cantilever.
  box(4,1.98,55.8,56,3.8,.38,P.ivory);box(4,3.94,51,57,.25,11.6,P.dark,0,'metal');
  box(4,5.09,52.3,51,2,6.8,P.ivory);box(4,5.18,48.82,49,1.25,.1,'#8dabb6',0,'glass');box(4,6.22,52,53,.2,8.5,P.dark,0,'metal');
  for(let n=0;n<9;n++){
    const x=-20.9+n*6.2;box(x,.16,50.7,5.8,.12,8.8,'#786957');box(x,1.65,55.55,5.8,2.9,.08,'#393e3e');
    box(x-3,1.98,51,.24,3.8,10,P.ivory);box(x,3.57,48.5,5.1,.09,4.8,P.amber,0,'glow');box(x,2.4,55.4,4,.15,.06,'#ba936c',0,'glow');
    box(x+1.6,.75,53.9,1.5,1.2,.8,P.slate);box(x+1.6,1.42,53.9,1.6,.08,.9,P.steel,0,'metal');
    sign(scene,String(n+1).padStart(2,'0'),'PIT / TEAM',x,3.32,45.92,1.9,.63,Math.PI);
  }
  box(32,1.98,51,.25,3.8,10,P.ivory);sign(scene,'HARBOUR STRAIGHT','01 / GRID · PIT LANE',4,5.12,48.65,32,1.3,Math.PI);
  for(const x of [-14,4,22]){const light=new THREE.PointLight('#ffc18b',24,13,2);light.position.set(x,2.7,49);scene.add(light);}
  // One shadow key; cheap pools/luminaire geometry instead of a forest of real lights.
  const glow=document.createElement('canvas');glow.width=glow.height=64;
  const gc=glow.getContext('2d'),g=gc.createRadialGradient(32,32,1,32,32,32);g.addColorStop(0,'rgba(200,230,255,.55)');g.addColorStop(.45,'rgba(190,220,255,.23)');g.addColorStop(1,'rgba(190,220,255,0)');gc.fillStyle=g;gc.fillRect(0,0,64,64);
  const glowTexture=new THREE.CanvasTexture(glow),haloMat=new THREE.SpriteMaterial({map:glowTexture,transparent:true,opacity:.4,depthWrite:false,blending:THREE.AdditiveBlending});
  const poolMat=new THREE.MeshBasicMaterial({map:glowTexture,transparent:true,opacity:.19,depthWrite:false,blending:THREE.AdditiveBlending});
  for(let i=0;i<14;i++){
    const put=site((i+.4)/14,14.5),p=trackPoint((i+.4)/14,14.5),road=trackPoint((i+.4)/14);
    put(0,5.5,0,.15,11,.15,P.steel,'metal');put(0,11,-.6,3,.16,1.3,P.dark,'metal');for(const d of [-.95,0,.95])put(d,10.87,-.6,.72,.10,.9,P.ice,'glow');
    const halo=new THREE.Sprite(haloMat);halo.position.set(p.x,10.9,p.z);halo.scale.set(3,1.6,1);scene.add(halo);
    const pool=new THREE.Mesh(new THREE.PlaneGeometry(11,14),poolMat);pool.rotation.x=-Math.PI/2;pool.position.set(road.x,.079,road.z);scene.add(pool);
  }
  flush();
}

export function buildAtmosphere(scene) {
  const sky=new THREE.Mesh(new THREE.SphereGeometry(700,32,16),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,uniforms:{time:{value:0},daylight:{value:0},overcast:{value:0}},
    vertexShader:'varying vec3 vWorld;void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 vWorld;uniform float daylight;uniform float overcast;void main(){vec3 ray=normalize(vWorld);float h=ray.y;
      vec3 night=mix(vec3(.065,.098,.135),vec3(.007,.017,.034),smoothstep(0.,.75,h));
      night+=vec3(.08,.046,.023)*pow(max(0.,dot(ray,normalize(vec3(.2,.02,1.)))),12.)*exp(-abs(h)*10.);
      float moon=dot(ray,normalize(vec3(-.6,.65,-.7)));night+=vec3(.13,.21,.29)*pow(max(0.,moon),90.);night+=vec3(.7,.78,.85)*smoothstep(.99978,.9999,moon)*(1.-overcast);
      vec3 day=mix(vec3(.62,.72,.76),vec3(.12,.34,.58),smoothstep(0.,.85,h));
      float sun=dot(ray,normalize(vec3(-.4,.75,.55)));day+=vec3(1.,.75,.4)*pow(max(0.,sun),240.)*(1.-overcast);
      vec3 col=mix(night,day,daylight);col=mix(col,mix(vec3(.055,.078,.11),vec3(.44,.51,.56),daylight),overcast*.8);
      gl_FragColor=vec4(col,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }));sky.name='industrial-night-sky';scene.add(sky);
  // Preserve uniforms.time API; there is deliberately no water surface.
  return sky.material;
}
