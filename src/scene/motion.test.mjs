import test from 'node:test';
import assert from 'node:assert/strict';
import { createVehicleMotion, updateVehicleMotion } from './motion.js';
import { TRACK_LENGTH } from './track.js';

function run(rate, seconds = 1) {
  const state = createVehicleMotion(.2, -2.15);
  for (let n = 1; n <= rate * seconds; n++) updateVehicleMotion(state, .2 + n / rate * .08, -2.15, 1 / rate);
  return state;
}
test('visual wheel travel is distance-driven at 30, 60 and 120 Hz', () => {
  const states = [30, 60, 120].map(rate => run(rate));
  for (const state of states) {
    assert.ok(Math.abs(state.wheel - ((.08 * TRACK_LENGTH / .395) % (2 * Math.PI))) < 1e-8);
    assert.ok(Math.abs(state.roll) <= .071);
    assert.ok(state.roll > 0, 'clockwise bend loads the outside (+Z) suspension, not motorcycle-style inward banking');
    assert.ok(Math.abs(state.pitch) <= .051);
    assert.ok(Math.abs(state.steer) <= .36);
  }
  assert.ok(Math.abs(states[0].roll - states[2].roll) < .02);
});
test('waiting never spins wheels or changes caller progress; suspension returns to rest', () => {
  const state = run(60), wheel = state.wheel, progress = state.progress;
  for (let n = 0; n < 180; n++) updateVehicleMotion(state, progress, -2.15, 1 / 60);
  assert.equal(state.wheel, wheel); assert.equal(state.progress, progress);
  assert.ok(state.speed < .001); assert.ok(Math.abs(state.roll) < .001); assert.ok(Math.abs(state.pitch) < .001);
});
test('both cumulative and wrapped laps keep wheel rotation continuous', () => {
  const a = createVehicleMotion(.999), b = createVehicleMotion(.999);
  updateVehicleMotion(a, 1.001, 0, 1 / 60); updateVehicleMotion(b, .001, 0, 1 / 60);
  assert.ok(Math.abs(a.wheel - b.wheel) < 1e-9);
});
test('teleports reset presentation; reduced motion suppresses chassis shake and roll', () => {
  const state = run(60); updateVehicleMotion(state, .85, 2.15, 1 / 60);
  assert.equal(state.speed, 0); assert.equal(state.roll, 0); assert.equal(state.brake, 0);
  updateVehicleMotion(state, .851, 2.15, 1 / 60, true);
  assert.equal(state.roll, 0); assert.equal(state.pitch, 0); assert.equal(state.heave, 0);
});
test('real deceleration produces a bounded brake-light response', () => {
  const state = run(60);
  updateVehicleMotion(state, state.progress + .00005, -2.15, 1 / 60);
  assert.ok(state.brake > 0 && state.brake <= 1);
  const snapshot = { ...state }; updateVehicleMotion(state, NaN, 0, 0);
  assert.deepEqual(state, snapshot);
});
