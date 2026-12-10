import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { trackPoint } from './track.js';
import { FACILITIES, strip } from './venue-kit.js';
import { buildCircuit, buildAtmosphere } from './environment.js';
import { buildHarbour } from './harbour.js';
import { buildVenue } from './venue.js';

// Geometry tests use a canvas stub; real texture and visual acceptance is browser-only.
const noop=()=>{};
globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({fillRect:noop,fillText:noop,beginPath:noop,moveTo:noop,lineTo:noop,stroke:noop,putImageData:noop,createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),createRadialGradient:()=>({addColorStop:noop})})})};

test('all facility foundations clear the unchanged racing corridor',()=>{
  const clearances={};
  for(const f of FACILITIES){
    const clearance=Math.min(...Array.from({length:2400},(_,i)=>{const p=trackPoint(i/2400);return Math.hypot(Math.max(0,Math.abs(p.x-f.x)-(f.w+1)/2),Math.max(0,Math.abs(p.z-f.z)-(f.d+1)/2));}));
    clearances[f.name]=Number(clearance.toFixed(2));assert.ok(clearance>9,`${f.name}: ${clearance}m`);
  }
  console.log('facility centerline clearances (m)',clearances);
});

test('course strips face upward and use the exact track edges',()=>{
  const s=new THREE.Scene(),m=strip(s,-5.2,5.2,.055,new THREE.MeshStandardMaterial());
  const normal=m.geometry.getAttribute('normal');assert.ok(normal.getY(0)>.99);
  const pos=m.geometry.getAttribute('position'),p=trackPoint(0,-5.2);
  assert.ok(Math.abs(pos.getX(0)-p.x)<1e-5);assert.ok(Math.abs(pos.getZ(0)-p.z)<1e-5);
});

test('dry venue contains grounded landmarks, batched facilities and finite geometry',()=>{
  const s=new THREE.Scene();buildCircuit(s);const atmosphere=buildAtmosphere(s),harbour=buildHarbour(s),venue=buildVenue(s);
  assert.equal(atmosphere.uniforms.time.value,0);assert.ok(venue.spectators>300);
  assert.ok(s.getObjectByName('continuous-dry-land'));assert.ok(s.getObjectByName('grounded-lighthouse-beacon'));
  assert.ok(s.getObjectByName('sign-BREAKWATER'));assert.ok(s.getObjectByName('pit-lane-merge'));
  assert.equal(s.children.some(o=>/island|mountain|spray|water-surface/i.test(o.name)),false);
  let batches=0;
  s.traverse(o=>{if(o.isInstancedMesh){batches++;assert.ok([...o.instanceMatrix.array].every(Number.isFinite),o.name);}if(o.geometry?.attributes.position)assert.ok([...o.geometry.attributes.position.array].every(Number.isFinite));});
  assert.ok(batches<20,`${batches} batches`);
  harbour.update(4,{reducedMotion:true});assert.equal(s.getObjectByName('grounded-lighthouse-beacon').children.at(-1).rotation.y,.65);
  venue.update(2,{reducedMotion:true});const arm=s.getObjectByName('spectator-ambient-arms'),before=Array.from(arm.instanceMatrix.array);
  venue.update(20,{reducedMotion:true});assert.deepEqual(Array.from(arm.instanceMatrix.array),before);
  venue.update(20);assert.notDeepEqual(Array.from(arm.instanceMatrix.array),before);
});
