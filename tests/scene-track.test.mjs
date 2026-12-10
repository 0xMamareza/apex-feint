import test from 'node:test';
import assert from 'node:assert/strict';

test('track is a continuous closed lap including negative grid positions', async () => {
  const { trackPoint } = await import('../src/scene/track.js');
  for (const p of [-0.01, 0, 0.1, 0.53, 0.99, 1]) {
    const a = trackPoint(p), b = trackPoint(p + 1);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-8);
    assert.ok(Number.isFinite(a.heading));
  }
  const a = trackPoint(0), b = trackPoint(0.00001);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.01);
});

test('lane offsets are separated and perpendicular to the shared course', async () => {
  const { trackPoint } = await import('../src/scene/track.js');
  for (const p of [0, 0.19, 0.43, 0.7]) {
    const a = trackPoint(p, -2.2), b = trackPoint(p, 2.2);
    assert.ok(Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - 4.4) < 1e-8);
    assert.ok(Math.abs((b.x - a.x) * a.tx + (b.z - a.z) * a.tz) < 1e-8);
  }
});

test('road-width offsets do not pinch inside the technical bend', async () => {
  const { trackPoint, TRACK_WIDTH, TRACK_LENGTH } = await import('../src/scene/track.js');
  for (let i = 0; i < 1000; i++) {
    const a = trackPoint(i / 1000), b = trackPoint((i + 1) / 1000);
    const angle = Math.acos(Math.max(-1, Math.min(1, a.tx * b.tx + a.tz * b.tz)));
    assert.ok(angle < (TRACK_LENGTH / 1000) / (TRACK_WIDTH * .65), `course too tight near ${i / 1000}`);
  }
});

test('SVG map vertices and live marker positions use the exact scene projection', async () => {
  const { trackPoint, mapPoint, MAP_PATH, TRACK_LENGTH } = await import('../src/scene/track.js');
  const vertices = [...MAP_PATH.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)];
  assert.equal(vertices.length, 321);
  assert.ok(TRACK_LENGTH > 250 && TRACK_LENGTH < 500);
  for (let i = 0; i <= 320; i++) {
    const [x, y] = mapPoint(i / 320), world = trackPoint(i / 320);
    assert.ok(Math.abs(x - (110 + world.x * 1.48)) < 1e-9);
    assert.ok(Math.abs(y - (73 + world.z * 1.48)) < 1e-9);
    assert.ok(Math.abs(Number(vertices[i][1]) - x) <= 0.00051);
    assert.ok(Math.abs(Number(vertices[i][2]) - y) <= 0.00051);
    assert.ok(x > 0 && x < 220 && y > 0 && y < 140);
  }
});
