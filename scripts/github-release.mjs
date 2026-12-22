import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const stable = /^bridge-v(\d+)\.(\d+)\.(\d+)$/;

export function createRelease({ GH_REPO: repo, GITHUB_REF_NAME: tag }, gh) {
  assert.match(tag, stable);
  // Filter inside gh so release notes and assets never enter the child-process
  // output buffer. Only the highest stable Bridge tag per page can affect Latest.
  const query = `map(select(.draft != true and .prerelease != true) | .tag_name
    | select(test("^bridge-v[0-9]+[.][0-9]+[.][0-9]+$")))
    | max_by(ltrimstr("bridge-v") | split(".") | map(tonumber)) // empty`;
  const tags = gh(['api', '--paginate', 'repos/' + repo + '/releases?per_page=100', '--jq', query]);
  const newer = tags.split(/\s+/).some(other =>
    stable.test(other) && other.localeCompare(tag, 'en', { numeric: true }) > 0);
  const version = tag.slice('bridge-v'.length);
  gh(['release', 'create', tag, '--verify-tag', '--latest=' + !newer, '--generate-notes',
    '--title', 'opencli-backend-ego ' + version,
    '--notes', `Requires a compatible OpenCLI external backend v1 host. See the [installation guide](https://github.com/${repo}/blob/${tag}/README.md).`,
    'opencli-backend-ego-' + version + '.tgz', 'ego-opencli-skill-' + version + '.tar.gz', 'SHA256SUMS']);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createRelease(process.env, args => execFileSync('gh', args, { encoding: 'utf8' }));
}
