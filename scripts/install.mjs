import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync,
  renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const pin = json(join(root, 'versions.json'));
const adjacent = resolve(root, '../OpenCLI');
const registry = '--registry=https://registry.npmjs.org';
const provider = 'node_modules/opencli-backend-ego';
const skillPath = provider + '/skills/ego-opencli';
const stat = path => lstatSync(path, { throwIfNoEntry: false });
const run = (cwd, cmd, ...args) => execFileSync(cmd, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
}).trim();

export function verifyArchive(file, integrity) {
  assert.equal('sha512-' + createHash('sha512').update(readFileSync(file)).digest('base64'), integrity,
    'Backend archive does not match versions.json');
}

function build(host, release, mode) {
  const local = mode === '--local';
  const cli = join(release, 'node_modules/@jackwener/opencli');
  const backend = join(release, provider);
  assert.equal(run(host, 'git', 'rev-parse', 'HEAD'), pin.opencli);
  run(host, 'git', 'diff', '--quiet', 'HEAD');
  const ci = ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', registry];
  if (!mode) run(host, 'npm', ...ci, '--include=dev');
  if (mode !== '--check') run(host, 'npm', 'run', 'build');
  if (local) run(root, 'npm', 'run', 'build');
  function pack(cwd, dest, spec) {
    const [pkg] = JSON.parse(run(cwd, 'npm', 'pack', '--json', '--ignore-scripts',
      '--pack-destination', release, registry, ...spec));
    const file = join(release, pkg.filename);
    if (spec.length) verifyArchive(file, pin.integrity);
    mkdirSync(dest, { recursive: true });
    run(dest, 'tar', '-xzf', file, '--strip-components=1');
  }
  pack(host, cli, []);
  pack(local ? root : release, backend, local ? [] : ['opencli-backend-ego@' + pin.backend]);
  const meta = json(join(backend, 'package.json'));
  assert.equal(meta.name, 'opencli-backend-ego');
  assert.equal(meta.version, local ? json(join(root, 'package.json')).version : pin.backend);
  writeFileSync(join(cli, 'package-lock.json'), readFileSync(join(host, 'package-lock.json')));
  run(cli, 'npm', ...ci, '--omit=dev');
  symlinkSync(process.execPath, join(release, 'node'));
  if (mode !== '--check') symlinkSync(run(root, 'sh', '-c', 'command -v ego-browser'), join(release, 'ego-browser'));
  writeFileSync(join(release, 'opencli'), `#!/bin/sh
set -eu
base=$(dirname "$(realpath "$0")")
export OPENCLI_BACKEND_MODULE="$base/node_modules/opencli-backend-ego/dist/ego.js"
export OPENCLI_EGO_BROWSER="$base/ego-browser"
exec "$base/node" "$base/node_modules/@jackwener/opencli/dist/src/main.js" "$@"
`, { mode: 0o755 });
  run(release, process.execPath, '--input-type=module', '-e',
    'import Backend from "opencli-backend-ego"; if (Backend.apiVersion !== 1) throw Error("Expected v1")');
  const doctor = JSON.parse(run(release, './opencli', 'doctor', '--strict'));
  assert(doctor.ok && doctor.data.ok && doctor.data.backend === 'external' && doctor.data.check === 'file-only');
  console.error('Verified external v1 configuration, Backend', meta.version);
}

function swap(path, target) {
  if (!target) return unlinkSync(path);
  const temp = path + '.' + randomUUID();
  symlinkSync(target, temp);
  try { renameSync(temp, path); } finally { rmSync(temp, { force: true }); }
}

export function activate(home, release, verify) {
  const base = join(home, '.local/share/opencli-ego');
  const bin = join(home, '.local/bin/opencli');
  const skill = join(home, '.agents/skills/ego-opencli');
  const nextSkill = join(release, skillPath);
  function previous(path, suffix) {
    if (!stat(path)) return;
    if (stat(path).isSymbolicLink()) {
      const target = readlinkSync(path);
      const dir = target.slice(0, -suffix.length - 1);
      if (dirname(dir) === base && target === join(dir, suffix)) return target;
    }
    throw Error('Refusing to replace unmanaged path: ' + path);
  }
  const old = previous(bin, 'opencli');
  const keepSkill = stat(skill)?.isDirectory();
  if (keepSkill) {
    for (const file of ['SKILL.md', 'agents/openai.yaml']) {
      if (!readFileSync(join(skill, file)).equals(readFileSync(join(nextSkill, file)))) {
        throw Error('Existing Skill differs. Back it up and move it before installing: ' + skill);
      }
    }
  }
  const oldSkill = keepSkill ? undefined : previous(skill, skillPath);
  verify(join(release, 'opencli'));
  assert.equal(previous(bin, 'opencli'), old, 'Launcher changed during verification');
  if (!keepSkill) assert.equal(previous(skill, skillPath), oldSkill, 'Skill changed during verification');
  mkdirSync(dirname(bin), { recursive: true });
  mkdirSync(dirname(skill), { recursive: true });
  if (!keepSkill) swap(skill, nextSkill);
  try {
    swap(bin, join(release, 'opencli'));
  } catch (error) {
    if (!keepSkill) swap(skill, oldSkill);
    throw error;
  }
  console.error('Activated', bin, 'and', skill);
  if (old) console.error('Previous launcher:', old);
  if (oldSkill) console.error('Previous Skill:', oldSkill);
}

function main() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  assert(major > 22 || (major === 22 && minor >= 14), 'Node.js 22.14+ required');
  const mode = process.argv[2];
  assert(process.argv.length === 2 || (['--local', '--check'].includes(mode) && process.argv.length === 3), 'Usage: node scripts/install.mjs [--local|--check]');
  assert.match(pin.opencli, /^[a-f0-9]{40}$/);
  assert.match(pin.backend, /^\d+\.\d+\.\d+$/);
  if (mode !== '--check') run(root, 'sh', '-c', 'command -v ego-browser && command -v realpath');
  const base = mode === '--check' ? tmpdir() : join(homedir(), '.local/share/opencli-ego');
  mkdirSync(base, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), 'opencli-build-'));
  const release = mkdtempSync(join(base, 'v1-' + pin.opencli.slice(0, 7) + '-'));
  try {
    console.error('Building OpenCLI', pin.opencli);
    if (!mode) {
      run(work, 'git', 'init', '-q');
      // Only copy committed objects, never the working tree or its dependencies.
      const cached = spawnSync('git', ['cat-file', '-e', pin.opencli + '^{commit}'], {
        cwd: adjacent, stdio: 'ignore',
      }).status === 0;
      const source = cached ? adjacent : 'https://github.com/zerone-agent/OpenCLI.git';
      run(work, 'git', '-c', 'http.lowSpeedLimit=100', '-c', 'http.lowSpeedTime=60',
        'fetch', '--depth=1', source, pin.opencli);
      run(work, 'git', 'checkout', '-q', '--detach', 'FETCH_HEAD');
    }
    build(mode ? adjacent : work, release, mode);
    if (mode === '--check') {
      rmSync(release, { recursive: true, force: true });
      return;
    }
    if (!mode) activate(homedir(), release, cli => {
      execFileSync(process.execPath, [join(root, 'scripts/smoke.mjs'), cli], { stdio: 'inherit' });
    });
  } catch (error) {
    rmSync(release, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  console.log(join(release, 'opencli'));
}

if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
