import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { GitService } from '../src/services/git-service.js';

test('git service reports uninitialized repository before git init', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-git-'));
  const gitService = new GitService(tempRoot);
  const status = await gitService.status();

  assert.equal(status.initialized, false);
  assert.match(status.output, /Git 尚未初始化/);
});
