import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { publishRelease } from '../scripts/publish-release.mjs';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
process.chdir('release/bridge');
const file = './' + name + '-' + version + '.tgz';
const integrity = 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64');
const env = {
  GITHUB_REPOSITORY: 'zerone-agents/opencli-backend-ego',
  GITHUB_EVENT_NAME: 'push', GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: 'bridge-v' + version,
};
const fail = () => assert.fail('Unexpected request or publish');
const found = () => Response.json({ dist: { integrity } });

test('refuses manual runs, legacy MCP tags and other repositories before registry access', async () => {
  for (const change of [{ GITHUB_EVENT_NAME: 'workflow_dispatch' }, { GITHUB_REF_NAME: 'v' + version },
    { GITHUB_REPOSITORY: 'other/fork' }, { GITHUB_REF_TYPE: 'branch' }]) {
    await assert.rejects(publishRelease({ ...env, ...change }, fail, fail, fail), { code: 'ERR_ASSERTION' });
  }
});

test('publishes once and verifies registry integrity after propagation', async () => {
  const calls = [];
  let n = 0;
  await publishRelease(env, () => ++n < 3 ? new Response(null, { status: 404 }) : found(),
    args => calls.push(args), () => {});
  assert.deepEqual(calls, [['publish', file, '--registry=https://registry.npmjs.org',
    '--access=public', '--ignore-scripts', '--provenance']]);
  assert.equal(n, 3);
});

test('only accepts an identical existing tarball on rerun', async () => {
  await publishRelease(env, found, fail, fail);
  await assert.rejects(publishRelease(env, () => Response.json({ dist: { integrity: 'different' } }),
    fail, fail), /different contents/);
  await assert.rejects(publishRelease(env, () => new Response(null, { status: 503 }),
    fail, fail), /503/);
});
