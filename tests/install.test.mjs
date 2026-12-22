import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activate, verifyArchive, writeLauncher } from '../scripts/install.mjs';

function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'ego-install-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, '.local/bin/opencli');
  const skill = join(home, '.agents/skills/ego-opencli');
  const release = name => {
    const dir = join(home, '.local/share/opencli-ego', name === 'first' ? 'v1-123abcd-Abcd01' : 'v1-456abcd-Abcd02');
    const files = join(dir, 'node_modules/opencli-backend-ego/skills/ego-opencli');
    mkdirSync(join(files, 'agents'), { recursive: true });
    writeFileSync(join(files, 'SKILL.md'), name);
    writeFileSync(join(files, 'agents/openai.yaml'), name);
    writeLauncher(dir);
    return dir;
  };
  return { home, bin, skill, first: release('first'), next: release('next') };
}

test('first install and upgrade only switch verified releases and retain the old launcher', t => {
  const { home, bin, skill, first, next } = setup(t);
  activate(home, first, candidate => {
    assert.equal(candidate, join(first, 'opencli'));
    assert(!existsSync(bin) && !existsSync(skill));
  });
  const old = readlinkSync(bin);
  activate(home, next, () => assert.equal(readlinkSync(bin), old));
  assert(existsSync(old));
  assert.equal(readlinkSync(bin), join(next, 'opencli'));
  assert.equal(readFileSync(join(skill, 'SKILL.md'), 'utf8'), 'next');
});

test('failed smoke checks preserve both active links', t => {
  const { home, bin, skill, first, next } = setup(t);
  activate(home, first, () => {});
  const before = [readlinkSync(bin), readlinkSync(skill)];
  assert.throws(() => activate(home, next, () => { throw Error('offline'); }), /offline/);
  assert.deepEqual([readlinkSync(bin), readlinkSync(skill)], before);
});

test('a launcher created during the smoke check is preserved', t => {
  const { home, bin, skill, first } = setup(t);
  mkdirSync(join(home, '.local/bin'), { recursive: true });
  assert.throws(() => activate(home, first, () => writeFileSync(bin, 'other')), /unmanaged/);
  assert.equal(readFileSync(bin, 'utf8'), 'other');
  assert(!existsSync(skill));
});

test('preserve identical standalone Skills and refuse to overwrite custom files', t => {
  const { home, bin, skill, first, next } = setup(t);
  mkdirSync(join(skill, 'agents'), { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), 'first');
  writeFileSync(join(skill, 'agents/openai.yaml'), 'first');
  activate(home, first, () => {});
  assert.throws(() => activate(home, next, () => {}), /Existing Skill differs/);
  assert.equal(readlinkSync(bin), join(first, 'opencli'));
  assert.equal(readFileSync(join(skill, 'SKILL.md'), 'utf8'), 'first');
});

test('reject modified npm archives before extraction', t => {
  const { first } = setup(t);
  assert.throws(() => verifyArchive(join(first, 'opencli'), 'sha512-invalid'), /versions.json/);
});

for (const change of ['SKILL.md', 'agents/openai.yaml', 'move', 'symlink']) {
  test('abort if a standalone Skill changes during verification: ' + change, t => {
    const { home, bin, skill, first, next } = setup(t);
    activate(home, first, () => {});
    const old = readlinkSync(bin);
    rmSync(skill);
    mkdirSync(join(skill, 'agents'), { recursive: true });
    writeFileSync(join(skill, 'SKILL.md'), 'next');
    writeFileSync(join(skill, 'agents/openai.yaml'), 'next');
    assert.throws(() => activate(home, next, () => {
      if (change === 'move' || change === 'symlink') {
        renameSync(skill, skill + '.saved');
        if (change === 'symlink') symlinkSync(skill + '.saved', skill);
      } else {
        writeFileSync(join(skill, change), 'edited');
      }
    }), /Skill/);
    assert.equal(readlinkSync(bin), old);
    if (change === 'move') assert(!existsSync(skill));
    else if (change === 'symlink') assert.equal(readlinkSync(skill), skill + '.saved');
    else assert.equal(readFileSync(join(skill, change), 'utf8'), 'edited');
  });
}

for (const entry of ['launcher', 'skill']) {
  test('preserve unmanaged ' + entry + ' links inside the installation root', t => {
    const { home, bin, skill, first, next } = setup(t);
    activate(home, first, () => {});
    const path = entry === 'launcher' ? bin : skill;
    const custom = join(home, '.local/share/opencli-ego/custom');
    const files = join(custom, 'node_modules/opencli-backend-ego/skills/ego-opencli');
    mkdirSync(files, { recursive: true });
    writeFileSync(join(custom, 'opencli'), 'custom');
    rmSync(path);
    symlinkSync(entry === 'launcher' ? join(custom, 'opencli') : files, path);
    const before = [readlinkSync(bin), readlinkSync(skill)];
    assert.throws(() => activate(home, next, () => {}), /unmanaged/);
    assert.deepEqual([readlinkSync(bin), readlinkSync(skill)], before);
  });
}

test('upgrade an unmarked v1 installation only with the original launcher and runtime files', t => {
  const { home, bin, first, next } = setup(t);
  activate(home, first, () => {});
  rmSync(join(first, '.opencli-ego-v1'));
  assert.throws(() => activate(home, next, () => {}), /unmanaged/);
  for (const dir of ['opencli-backend-ego/dist', '@jackwener/opencli/dist/src']) {
    mkdirSync(join(first, 'node_modules', dir), { recursive: true });
  }
  writeFileSync(join(first, 'node_modules/opencli-backend-ego/dist/ego.js'), '');
  writeFileSync(join(first, 'node_modules/@jackwener/opencli/dist/src/main.js'), '');
  const launcher = readFileSync(bin);
  writeFileSync(bin, 'custom');
  assert.throws(() => activate(home, next, () => {}), /unmanaged/);
  assert.equal(readlinkSync(bin), join(first, 'opencli'));
  writeFileSync(bin, launcher);
  activate(home, next, () => {});
  assert.equal(readlinkSync(bin), join(next, 'opencli'));
});

test('do not switch if the active ownership marker changes during verification', t => {
  const { home, bin, skill, first, next } = setup(t);
  activate(home, first, () => {});
  const before = [readlinkSync(bin), readlinkSync(skill)];
  assert.throws(() => activate(home, next, () => {
    writeFileSync(join(first, '.opencli-ego-v1'), 'other');
  }), /unmanaged/);
  assert.deepEqual([readlinkSync(bin), readlinkSync(skill)], before);
});
