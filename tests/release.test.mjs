import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRelease } from '../scripts/github-release.mjs';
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

for (const visible of [true, false]) {
  test(`five-minute registry window: ${visible ? 'visible on final check' : 'still missing'}`, async () => {
    let elapsed = 0;
    let publishes = 0;
    const request = () => visible && elapsed === 300_000 ? found() : new Response(null, { status: 404 });
    const result = publishRelease(env, request, () => { publishes++; }, ms => {
      assert.equal(ms, 5_000);
      elapsed += ms;
      assert.ok(elapsed <= 300_000);
    });
    if (visible) await result;
    else await assert.rejects(result, /not visible/);
    assert.equal(elapsed, 300_000);
    assert.equal(publishes, 1);
  });
}

test('only accepts an identical existing tarball on rerun', async () => {
  await publishRelease(env, found, fail, fail);
  await assert.rejects(publishRelease(env, () => Response.json({ dist: { integrity: 'different' } }),
    fail, fail), /different contents/);
  await assert.rejects(publishRelease(env, () => new Response(null, { status: 503 }),
    fail, fail), /503/);
});

function latestFlag(tag, pages) {
  const calls = [];
  createRelease({ GH_REPO: 'owner/repo', GITHUB_REF_NAME: tag }, args => {
    calls.push(args);
    if (args[0] !== 'api') return;
    assert.deepEqual(args.slice(0, 4), ['api', '--paginate', 'repos/owner/repo/releases?per_page=100', '--jq']);
    // Feed one JSON array per page through the actual filter, with Node's default buffer.
    return execFileSync('jq', ['-r', args[4]], {
      input: pages.map(page => JSON.stringify(page)).join('\n'), encoding: 'utf8',
    });
  });
  assert.deepEqual(calls[1].slice(0, 3), ['release', 'create', tag]);
  return calls[1].find(arg => arg.startsWith('--latest='));
}

test('backfilling an older release preserves Latest even when a newer version is on another page', () => {
  assert.equal(latestFlag('bridge-v0.1.0', [[], [{ tag_name: 'bridge-v0.2.0' }]]), '--latest=false');
  assert.equal(latestFlag('bridge-v0.9.0', [[{ tag_name: 'bridge-v0.10.0' }]]), '--latest=false');
});

test('first bridge release and numeric upgrades become Latest', () => {
  assert.equal(latestFlag('bridge-v0.1.0', [[{ tag_name: 'v0.5.0' },
    { tag_name: 'bridge-v1.0.0', draft: true }, { tag_name: 'bridge-v2.0.0', prerelease: true },
    { tag_name: 'bridge-v3.0.0-rc.1' }]]), '--latest=true');
  assert.equal(latestFlag('bridge-v0.10.0', [[{ tag_name: 'bridge-v0.9.0' }]]), '--latest=true');
});

test('never creates a release when fetching the release history fails', () => {
  assert.throws(() => createRelease({ GH_REPO: 'owner/repo', GITHUB_REF_NAME: 'bridge-v0.1.0' }, args => {
    assert.equal(args[0], 'api');
    throw Error('history unavailable');
  }), /history unavailable/);
});

test('large release notes stay out of the GitHub CLI output buffer', () => {
  const page = Array.from({ length: 100 }, (_, i) => ({
    tag_name: 'bridge-v0.' + i + '.0', body: 'x'.repeat(16 * 1024),
  }));
  assert.ok(Buffer.byteLength(JSON.stringify(page)) > 1024 * 1024);
  assert.equal(latestFlag('bridge-v0.10.0', [page]), '--latest=false');
});
