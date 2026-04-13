import test from 'node:test';
import assert from 'node:assert/strict';

import { compareSemver, getUpdateNotice } from '../src/services/update-checker.js';

test('compareSemver compares plain semver versions', () => {
  assert.equal(compareSemver('0.1.2', '0.1.1'), 1);
  assert.equal(compareSemver('0.1.1', '0.1.2'), -1);
  assert.equal(compareSemver('0.1.2', '0.1.2'), 0);
});

test('getUpdateNotice returns an upgrade command when npm has a newer version', async () => {
  const notice = await getUpdateNotice({
    packageMetadata: {
      name: 'self-skills-cli',
      version: '0.1.2'
    },
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return { version: '0.1.3' };
      }
    })
  });

  assert.match(notice, /发现新版本 0\.1\.3/);
  assert.match(notice, /npm install -g self-skills-cli@latest/);
});

test('getUpdateNotice stays silent when the current version is already latest', async () => {
  const notice = await getUpdateNotice({
    packageMetadata: {
      name: 'self-skills-cli',
      version: '0.1.2'
    },
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return { version: '0.1.2' };
      }
    })
  });

  assert.equal(notice, null);
});
