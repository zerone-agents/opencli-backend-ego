// Verify the active launcher and provider without executing a site command.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const cli = realpathSync(process.argv[2] ?? join(homedir(), '.local/bin/opencli'));
const dir = dirname(cli);
const backend = join(dir, 'node_modules/opencli-backend-ego');
assert.equal(JSON.parse(readFileSync(join(backend, 'package.json'), 'utf8')).name, 'opencli-backend-ego');
const launcher = readFileSync(cli, 'utf8');
assert(launcher.includes('OPENCLI_BACKEND_MODULE="$base/node_modules/opencli-backend-ego/dist/ego.js"'));
const doctor = JSON.parse(execFileSync(cli, ['doctor', '--strict'], { encoding: 'utf8' }));
assert.equal(doctor.data?.check, 'file-only');
assert.equal(doctor.data?.ok, true);
assert.equal(doctor.data?.backend, 'external');
for (const file of ['SKILL.md', 'agents/openai.yaml']) {
  assert.equal(readFileSync(join(backend, 'skills/ego-opencli', file), 'utf8'),
    readFileSync(join(homedir(), '.agents/skills/ego-opencli', file), 'utf8'));
}
console.log('Launcher and installed Skill match the external release', cli);
