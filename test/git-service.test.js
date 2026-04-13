import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { promisify } from 'node:util';

import { GitService } from '../src/services/git-service.js';

const execFileAsync = promisify(execFile);

test('git service reports uninitialized repository before git init', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-git-'));
  const gitService = new GitService(tempRoot);
  const status = await gitService.status();

  assert.equal(status.initialized, false);
  assert.match(status.output, /Git 尚未初始化/);
});

test('git service force-pulls remote state over conflicting untracked files', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-git-force-'));
  const remoteRoot = path.join(tempRoot, 'remote.git');
  const sourceRoot = path.join(tempRoot, 'source');
  const localRoot = path.join(tempRoot, 'local');

  await execFileAsync('git', ['init', '--bare', remoteRoot]);
  await execFileAsync('git', ['init', '-b', 'main', sourceRoot]);
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: sourceRoot });
  await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: sourceRoot });
  await fs.writeFile(path.join(sourceRoot, 'README.md'), '# remote\n', 'utf8');
  await fs.writeFile(path.join(sourceRoot, '.self-skills-backup.json'), '{"remote":true}\n', 'utf8');
  await execFileAsync('git', ['add', '.'], { cwd: sourceRoot });
  await execFileAsync('git', ['commit', '-m', 'seed'], { cwd: sourceRoot });
  await execFileAsync('git', ['remote', 'add', 'origin', remoteRoot], { cwd: sourceRoot });
  await execFileAsync('git', ['push', '-u', 'origin', 'main'], { cwd: sourceRoot });

  const gitService = new GitService(localRoot);
  await fs.mkdir(localRoot, { recursive: true });
  await gitService.init(remoteRoot, 'main');
  await fs.writeFile(path.join(localRoot, 'README.md'), '# local\n', 'utf8');
  await fs.writeFile(path.join(localRoot, '.self-skills-backup.json'), '{"local":true}\n', 'utf8');

  const result = await gitService.pullIfRemoteBranchExists('origin', 'main');

  assert.equal(result.pulled, true);
  assert.match(result.output, /已强制同步 origin\/main/);
  assert.equal(await fs.readFile(path.join(localRoot, 'README.md'), 'utf8'), '# remote\n');
  assert.equal(
    await fs.readFile(path.join(localRoot, '.self-skills-backup.json'), 'utf8'),
    '{"remote":true}\n'
  );
});
