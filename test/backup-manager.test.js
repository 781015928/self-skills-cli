import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { BackupManager } from '../src/core/backup-manager.js';

test('backup manager requires a remote repository during first-time initialization', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-home-'));
  const manager = await BackupManager.load({ homeDir: tempHome });

  assert.equal(manager.initialized, false);
  assert.equal(manager.isConfigured(), false);

  await assert.rejects(
    manager.initialize(),
    /Skills Git 仓库地址不能为空/
  );
});

test('backup manager stores the configured remote and prepares a local git repository', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-home-'));
  const manager = await BackupManager.load({ homeDir: tempHome });

  const result = await manager.initialize('git@github.com:example/skills-backup.git', 'main');

  assert.equal(result.configured, true);
  assert.equal(manager.isConfigured(), true);
  assert.equal(manager.remoteUrl, 'git@github.com:example/skills-backup.git');

  const gitService = manager.createGitService();
  assert.equal(await gitService.isInitialized(), true);

  const marker = JSON.parse(
    await fs.readFile(
      path.join(tempHome, 'repos', 'skills-backup', '.self-skills-backup.json'),
      'utf8'
    )
  );
  assert.equal(marker.remoteUrl, 'git@github.com:example/skills-backup.git');
  assert.equal(marker.branch, 'main');
  assert.equal(marker.skillsDir, 'skills');
});

test('backup manager converts https repository URLs to ssh format', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-home-'));
  const manager = await BackupManager.load({ homeDir: tempHome });

  const result = await manager.initialize('https://github.com/example/skills-backup', 'main');

  assert.equal(result.remoteUrl, 'git@github.com:example/skills-backup.git');
  assert.equal(manager.remoteUrl, 'git@github.com:example/skills-backup.git');

  const config = JSON.parse(await fs.readFile(path.join(tempHome, 'config.json'), 'utf8'));
  assert.equal(config.backupRepo.remoteUrl, 'git@github.com:example/skills-backup.git');
});

test('backup manager restores config and recreates local skills directory from repository marker', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-home-'));
  const manager = await BackupManager.load({ homeDir: tempHome });

  await manager.initialize('https://github.com/example/skills-backup', 'main');

  await fs.rm(path.join(tempHome, 'config.json'), { force: true });
  await fs.rm(path.join(tempHome, 'repos', 'skills-backup', 'skills'), {
    recursive: true,
    force: true
  });

  const restored = await BackupManager.load({ homeDir: tempHome });

  assert.equal(restored.initialized, true);
  assert.equal(restored.remoteUrl, 'git@github.com:example/skills-backup.git');
  await fs.access(path.join(tempHome, 'repos', 'skills-backup', 'skills'));
});
