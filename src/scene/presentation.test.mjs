import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as environment from './environment.js';
import { buildVenue } from './venue.js';

const noop=()=>{};
globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({fillRect:noop,fillText:noop,beginPath:noop,moveTo:noop,lineTo:noop,stroke:noop,putImageData:noop,createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),createRadialGradient:()=>({addColorStop:noop})})})};

function fixture(){
  const scene=new THREE.Scene();scene.fog=new THREE.FogExp2();environment.buildCircuit(scene);
  const sky=environment.buildAtmosphere(scene),hemisphere=new THREE.HemisphereLight(),key=new THREE.DirectionalLight(),rim=new THREE.DirectionalLight();
  const renderer={toneMappingExposure:1};
  assert.equal(typeof environment.buildConditions,'function','the scene exposes a bounded presentation-only conditions controller');
  const conditions=environment.buildConditions(scene,{sky,hemisphere,key,rim,renderer});
  return {scene,sky,hemisphere,key,renderer,conditions};
}

test('six explicit conditions change only presentation and report the actual applied choice',()=>{
  const {scene,sky,conditions}=fixture(),road=scene.getObjectByName('racing-surface');
  const geometry=Array.from(road.geometry.attributes.position.array),dry=road.material.roughness;
  assert.equal(conditions.getState().choice,'clear-night');
  for(const choice of ['clear-day','wet-day','wet-night','snow-day','snow-night','clear-night']){
    assert.equal(conditions.setConditions(choice).choice,choice);
    assert.equal(sky.uniforms.daylight.value,choice.endsWith('day')?1:0);
    assert.deepEqual(Array.from(road.geometry.attributes.position.array),geometry);
    assert.ok(road.material.roughness>0);
    if(choice.startsWith('wet'))assert.ok(road.material.roughness<dry);
  }
  assert.equal(conditions.setConditions('storm').choice,'clear-night');
  assert.equal(road.material.roughness,dry);
});

test('only confirmed public events produce a bounded finish reaction; repeats do not restart it',()=>{
  const scene=new THREE.Scene(),venue=buildVenue(scene);
  assert.equal(typeof venue.setEvent,'function','venue accepts confirmed public event envelopes');
  assert.equal(venue.setEvent({type:'finish'}),false);
  assert.equal(venue.setEvent({type:'finish',confirmed:false}),false);
  assert.equal(venue.setEvent({type:'attack',confirmed:true}),false);
  assert.equal(venue.getEventState().type,'grid');
  assert.equal(venue.setEvent({type:'finish',confirmed:true}),true);
  venue.update(2);assert.equal(venue.getEventState().type,'finish');assert.ok(venue.getEventState().reaction>0);
  const arms=scene.getObjectByName('spectator-ambient-arms'),celebrating=Array.from(arms.instanceMatrix.array);
  assert.ok(scene.getObjectByName('finish-marshal-flag').visible);
  assert.equal(venue.setEvent({type:'finish',confirmed:true}),false);
  venue.update(30);assert.equal(venue.getEventState().reaction,0);
  assert.notDeepEqual(Array.from(arms.instanceMatrix.array),celebrating);
  assert.equal(venue.setEvent({type:'sector',confirmed:true}),false,'late sector cannot clear classified finish');
  assert.equal(venue.setEvent({type:'reset',confirmed:true}),true);
  assert.equal(venue.getEventState().type,'grid');assert.equal(scene.getObjectByName('finish-marshal-flag').visible,false);
});
