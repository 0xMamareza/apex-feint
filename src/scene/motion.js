import { trackPoint, TRACK_LENGTH } from './track.js';

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** Presentation only. Never advances progress, lane, or authoritative telemetry. */
export function createVehicleMotion(progress = 0, lane = 0) {
  return { progress, lane, speed: 0, roll: 0, pitch: 0, steer: 0, wheel: 0, brake: 0, heave: 0 };
}

export function updateVehicleMotion(state, progress, lane, dt, reducedMotion = false) {
  if (!(dt > 0) || !Number.isFinite(progress) || !Number.isFinite(lane)) return state;
  const step = Math.min(dt, .05);
  let delta = progress - state.progress;
  // Accept both cumulative laps and a caller that wraps its progress at the stripe.
  if (Math.abs(delta) > .9 && Math.abs(delta) < 1.1) delta -= Math.round(delta);
  const distance = delta * TRACK_LENGTH;
  const teleport = Math.abs(distance) > 12 || Math.abs(lane - state.lane) > 3;
  const moving = !teleport && Math.abs(distance) > .00001;
  const targetSpeed = moving ? clamp(Math.abs(distance) / step, 0, 100) : 0;
  const before = state.speed;
  state.speed += (targetSpeed - state.speed) * (1 - Math.exp(-step * 12));
  const p = trackPoint(progress), ahead = trackPoint(progress + .005);
  const curvature = angleDelta(ahead.heading, p.heading) / (TRACK_LENGTH * .005);
  const acceleration = clamp((state.speed - before) / step, -32, 24);
  const laneRate = teleport ? 0 : (lane - state.lane) / step;
  const steer = moving ? clamp(curvature * 2.8 - laneRate * .025, -.36, .36) : 0;
  const lateral = clamp(curvature * state.speed * state.speed / 9.81, -2.6, 2.6);
  const blend = 1 - Math.exp(-step * 9);
  state.roll += ((moving ? lateral * .027 : 0) - state.roll) * blend;
  state.pitch += ((moving ? acceleration * .0021 : 0) - state.pitch) * blend;
  state.steer += (steer - state.steer) * blend;
  state.brake += ((moving && acceleration < -4 ? 1 : 0) - state.brake) * (1 - Math.exp(-step * 18));
  if (moving) state.wheel = (state.wheel + distance / .395) % (Math.PI * 2);
  state.heave = moving && !reducedMotion ? Math.sin(progress * TRACK_LENGTH * 2.7) * .007 * Math.min(state.speed / 24, 1) : 0;
  if (teleport || reducedMotion) {
    state.roll = state.pitch = state.heave = 0;
    if (teleport) state.speed = state.brake = state.steer = 0;
  }
  state.progress = progress; state.lane = lane;
  return state;
}
