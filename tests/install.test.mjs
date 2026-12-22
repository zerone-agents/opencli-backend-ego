import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activate, verifyArchive } from '../scripts/install.mjs';

function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'ego-install-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, '.local/bin/opencli');
  const skill = join(home, '.agents/skills/ego-opencli');
  const release = name => {
    const dir = join(home, '.local/share/opencli-ego', name);
    const files = join(dir, 'node_modules/opencli-backend-ego/skills/ego-opencli');
    mkdirSync(join(files, 'agents'), { recursive: true });
    writeFileSync(join(files, 'SKILL.md'), name);
    writeFileSync(join(files, 'agents/openai.yaml'), name);
    writeFileSync(join(dir, 'opencli'), name);
    return dir;
  };
  return { home, bin, skill, first: release('first'), next: release('next') };
}

test('first install and upgrade only switch verified releases and retain the old launcher', t => {
  const { home, bin, skill, first, next } = setup(t);
  activate(home, first, candidate => {
    assert.equal(readFileSync(candidate, 'utf8'), 'first');
    assert(!existsSync(bin) && !existsSync(skill));
  });
  const old = readlinkSync(bin);
  activate(home, next, () => assert.equal(readlinkSync(bin), old));
  assert.equal(readFileSync(old, 'utf8'), 'first');
  assert.equal(readFileSync(bin, 'utf8'), 'next');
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
  assert.equal(readFileSync(bin, 'utf8'), 'first');
  assert.equal(readFileSync(join(skill, 'SKILL.md'), 'utf8'), 'first');
});

test('reject modified npm archives before extraction', t => {
  const { first } = setup(t);
  assert.throws(() => verifyArchive(join(first, 'opencli'), 'sha512-invalid'), /versions.json/);
});
