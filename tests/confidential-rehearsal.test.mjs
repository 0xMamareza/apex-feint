import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rehearsalBuild } from '../tools/confidential-rehearsal/build.mjs';

test('isolated rehearsal config aliases only the declared SDK entry points', () => {
  const config = rehearsalBuild('C:/isolated-output', {address:'0x1234',hash:'0x5678',block:1});
  assert.equal(config.configFile, false);
  assert.equal(config.envDir, false);
  assert.equal(config.build.outDir, 'C:/isolated-output');
  assert(config.resolve?.alias, 'test build must explicitly alias the SDK seam');
  assert.deepEqual(config.resolve.alias.map(a=>a.find.source), [
    '^@zama-fhe/sdk$', '^@zama-fhe/sdk/web$', '^@zama-fhe/sdk/chains$', '^@zama-fhe/sdk/ethers$',
  ].map(pattern=>new RegExp(pattern).source));
  assert(config.resolve.alias.every(a=>a.replacement.endsWith('/sdk.mjs')));
  assert.equal(config.define['import.meta.env.VITE_APEX_CONTRACT'], '"0x1234"');
});
