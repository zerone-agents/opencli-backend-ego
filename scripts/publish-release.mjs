import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const registry = 'https://registry.npmjs.org';
const name = 'opencli-backend-ego';
export async function publishRelease(env, request, publish, wait) {
  const tag = env.GITHUB_REF_NAME;
  assert.equal(env.GITHUB_REPOSITORY, 'zerone-agents/opencli-backend-ego');
  assert.equal(env.GITHUB_EVENT_NAME, 'push');
  assert.equal(env.GITHUB_REF_TYPE, 'tag');
  assert.match(tag, /^bridge-v\d+\.\d+\.\d+$/);
  const version = tag.slice('bridge-v'.length);
  const file = name + '-' + version + '.tgz';
  const manifest = JSON.parse(execFileSync('tar', ['-xOf', file, 'package/package.json'], { encoding: 'utf8' }));
  assert.equal(manifest.name, name);
  assert.equal(manifest.version, version);
  const expected = 'sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64');

  async function published() {
    const response = await request(registry + '/' + name + '/' + version, { signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return false;
    if (!response.ok) throw Error('npm registry returned ' + response.status);
    const pkg = await response.json();
    assert.equal(pkg.dist?.integrity, expected, 'Existing npm version has different contents');
    return true;
  }

  // The first version can be bootstrapped from a manual run. A retry after
  // publishing must also verify the exact bytes before making a GitHub Release.
  if (!await published()) {
    publish(['publish', './' + file, '--registry=' + registry, '--access=public',
      '--ignore-scripts', '--provenance']);
    for (let attempt = 0; attempt < 6; attempt++) {
      await wait(5000);
      if (await published()) break;
      if (attempt === 5) throw Error('Published package is not visible yet. Re-run failed jobs.');
    }
  }
  console.log('Verified npm integrity for', name, version);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await publishRelease(process.env, fetch, args => execFileSync('npm', args, { stdio: 'inherit' }), sleep);
}
