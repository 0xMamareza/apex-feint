import test from 'node:test';
import assert from 'node:assert/strict';

// Keep this test independent of a browser and of signed competitive state.
test('garage rejects malformed or newer saved data rather than accepting arbitrary public marks', async () => {
  const { validateGarageLook, DEFAULT_GARAGE_LOOK } = await import('../src/scene/garage-state.js');
  assert.deepEqual(validateGarageLook(DEFAULT_GARAGE_LOOK), DEFAULT_GARAGE_LOOK);
  for (const data of [null, [], {}, { ...DEFAULT_GARAGE_LOOK, version: 2 },
    { ...DEFAULT_GARAGE_LOOK, paint: '#bad' }, { ...DEFAULT_GARAGE_LOOK, number: '1<script>' },
    { ...DEFAULT_GARAGE_LOOK, team: 'uploaded' }, { ...DEFAULT_GARAGE_LOOK, number: 7 }]) {
    assert.equal(validateGarageLook(data), null);
  }
});

test('garage round-trips one validated look and degrades when storage is denied or corrupt', async () => {
  const { readGarageLook, saveGarageLook, GARAGE_STORAGE_KEY, DEFAULT_GARAGE_LOOK } = await import('../src/scene/garage-state.js');
  const entries = new Map(), storage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
  const chosen = { ...DEFAULT_GARAGE_LOOK, paint: 'petrol', livery: 'orbit', rims: 'aero', number: '38' };
  assert.equal(saveGarageLook(chosen, storage), true);
  assert.deepEqual(readGarageLook(storage), chosen);
  chosen.paint = 'night';
  assert.equal(readGarageLook(storage).paint, 'petrol');
  entries.set(GARAGE_STORAGE_KEY, '{bad json');
  assert.deepEqual(readGarageLook(storage), DEFAULT_GARAGE_LOOK);
  entries.set(GARAGE_STORAGE_KEY, JSON.stringify({ ...chosen, version: 99 }));
  assert.deepEqual(readGarageLook(storage), DEFAULT_GARAGE_LOOK);
  const denied = { getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); } };
  assert.deepEqual(readGarageLook(denied), DEFAULT_GARAGE_LOOK);
  assert.equal(saveGarageLook(chosen, denied), false);
  assert.equal(saveGarageLook({ ...chosen, number: 'not permitted' }, storage), false);
  assert.equal(saveGarageLook(chosen, null), false);
});
