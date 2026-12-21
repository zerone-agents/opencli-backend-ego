import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = mkdtempSync(join(tmpdir(), 'ego-v1-'));
const main = process.argv[2] || 'opencli';
const env = { HOME: process.env.HOME, PATH: process.env.PATH, OPENCLI_CONFIG_DIR: root };
const session = 'smoke-' + randomUUID().slice(0, 10);

async function cli(...args) {
  const { stdout } = await run(main, args, { env, timeout: 65000, maxBuffer: 2 ** 22 });
  const result = JSON.parse(stdout);
  assert.equal(result.ok, true);
  return result.data;
}

async function spaces() {
  const p = run('ego-browser', ['nodejs'], { timeout: 10000 });
  p.child.stdin.end(`(async () => {
    const ids = (await listTaskSpaces()).filter(s => s.name.startsWith('OpenCLI ')).map(s => s.id);
    console.log('SPACES=' + JSON.stringify(ids));
  })()`);
  const { stdout, stderr } = await p;
  return JSON.parse((stdout + '\n' + stderr).split('\n').find(l => l.startsWith('SPACES=')).slice(7));
}

const browser = (...args) => cli('browser', '--session', session, ...args);
try {
  const report = await cli('doctor', '--strict');
  assert.equal(report.backend, 'external');
  assert.equal(report.check, 'file-only');
  assert.equal(report.ok, true);
  const before = await spaces();
  const added = async () => (await spaces()).filter(id => !before.includes(id));
  async function checkCleanup() {
    for (let i = 0; i < 12 && (await added()).length; i++) {
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.deepEqual(await added(), []);
  }

  await browser('open', 'https://example.org/');
  try {
    const ids = await added();
    assert.equal(ids.length, 1);
    assert.match(JSON.stringify(await browser('state')), /Example Domain/);
    assert.match(JSON.stringify(await browser('eval', 'document.title')), /Example Domain/);
    assert.deepEqual(await added(), ids);
  } finally {
    await browser('close');
  }
  await checkCleanup();
  console.log('Named session, page state and cleanup passed');
  const hot = await cli('bilibili', 'hot', '--limit', '2');
  assert.equal(hot.length, 2);
  const { bvid, title } = hot[0];
  assert.match(bvid, /^BV\w{10}$/);
  await checkCleanup();
  const video = await cli('bilibili', 'video', bvid);
  for (const [field, value] of Object.entries({ bvid, title })) {
    assert(video.some(row => row.field === field && row.value === value));
  }
  await checkCleanup();
  console.log('Hot and video matched, no additional OpenCLI spaces', bvid);
} finally {
  rmSync(root, { recursive: true, force: true });
}
