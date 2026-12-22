// Build once, then test the actual npm tarball outside the checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'));
assert.equal(name, 'opencli-backend-ego');
assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const host = realpathSync('node_modules/@jackwener/opencli');
const out = resolve('release/bridge');
const temp = mkdtempSync(join(tmpdir(), 'bridge-check-'));
const run = (cmd, args, cwd = process.cwd(), env = process.env) =>
  execFileSync(cmd, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const skill = ['SKILL.md', 'agents/openai.yaml'];
try {
  // Leave previous versions and unrelated local files alone.
  mkdirSync(out, { recursive: true });
  execFileSync('npm', ['run', 'build'], { stdio: 'inherit' });
  const [pkg] = JSON.parse(run('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', out]));
  assert.equal(pkg.filename, name + '-' + version + '.tgz');
  assert.deepEqual(pkg.files.map(f => f.path).sort(), [
    'package.json', 'README.md', 'NOTICE', 'LICENSE',
    'dist/ego.js', 'dist/ego-transport.js', 'dist/host.js',
    ...skill.map(f => 'skills/ego-opencli/' + f),
  ].sort());

  const tarball = join(out, pkg.filename);
  writeFileSync(join(temp, 'package.json'), '{"private":true}');
  run('npm', ['install', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', tarball], temp);
  const modules = join(temp, 'node_modules');
  mkdirSync(join(modules, '@jackwener'), { recursive: true });
  symlinkSync(host, join(modules, '@jackwener/opencli'), 'dir');
  run(process.execPath, ['--input-type=module', '-e', `
    import Backend from 'opencli-backend-ego';
    if (Backend.apiVersion !== 1 || typeof Backend.prototype.connect !== 'function'
        || typeof Backend.prototype.close !== 'function') throw Error('Invalid v1 provider');
  `], temp);
  const installed = join(modules, name);
  const doctor = JSON.parse(run(process.execPath, [join(host, 'dist/src/main.js'), 'doctor', '--strict'], temp, {
    ...process.env, OPENCLI_CONFIG_DIR: join(temp, 'config'),
    OPENCLI_BACKEND_MODULE: join(installed, 'dist/ego.js'),
  }));
  assert.equal(doctor.data?.backend, 'external');
  assert.equal(doctor.data.check, 'file-only');
  assert.equal(doctor.data.ok, true);

  const archive = 'ego-opencli-skill-' + version + '.tar.gz';
  run('tar', ['-czf', join(out, archive), '-C', join(installed, 'skills'), 'ego-opencli']);
  run('tar', ['-xzf', join(out, archive), '-C', temp]);
  for (const file of skill) {
    assert.deepEqual(readFileSync(join(temp, 'ego-opencli', file)), readFileSync(join('skills/ego-opencli', file)));
  }
  // npm pack of the pinned release can cache a published version and break offline dry runs.
  run('npm', ['publish', tarball, '--dry-run', '--offline', '--ignore-scripts', '--access', 'public',
    '--registry=https://registry.npmjs.org', '--cache', join(temp, 'publish-cache')], temp);
  const sums = [pkg.filename, archive].map(file =>
    createHash('sha256').update(readFileSync(join(out, file))).digest('hex') + '  ' + file + '\n');
  writeFileSync(join(out, 'SHA256SUMS'), sums.join(''));
  console.log('Verified package, v1 export, doctor and standalone Skill in', out);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
