import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { SkillRepository } from '../src/core/skill-repository.js';
import { SyncService } from '../src/services/sync-service.js';

async function createSyncFixture() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-sync-'));
  const backupRoot = path.join(tempRoot, 'backup');
  const codexRoot = path.join(tempRoot, 'codex');
  const claudeRoot = path.join(tempRoot, 'claude');

  await fs.mkdir(path.join(backupRoot, 'skills', 'writer'), { recursive: true });
  await fs.mkdir(path.join(backupRoot, 'skills', 'shared-skill'), { recursive: true });
  await fs.mkdir(codexRoot, { recursive: true });
  await fs.mkdir(claudeRoot, { recursive: true });

  await fs.writeFile(path.join(backupRoot, 'skills', 'writer', 'SKILL.md'), '# writer\n', 'utf8');
  await fs.writeFile(
    path.join(backupRoot, 'skills', 'shared-skill', 'SKILL.md'),
    '# shared\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(backupRoot, 'skills', 'writer', 'skill.json'),
    JSON.stringify({ title: 'writer', repositoryId: 'sync-repo' }, null, 2),
    'utf8'
  );
  await fs.writeFile(
    path.join(backupRoot, 'skills', 'shared-skill', 'skill.json'),
    JSON.stringify({ title: 'shared-skill', repositoryId: 'sync-repo' }, null, 2),
    'utf8'
  );
  await fs.mkdir(path.join(codexRoot, 'shared-skill'), { recursive: true });
  await fs.writeFile(path.join(codexRoot, 'shared-skill', 'SKILL.md'), '# old shared\n', 'utf8');

  return { backupRoot, codexRoot, claudeRoot };
}

test('syncRepoToPlatform copies backup-repository skills to codex and claude', async () => {
  const fixture = await createSyncFixture();
  const repository = new SkillRepository(fixture.backupRoot, {
    repoId: 'sync-repo',
    skillsDir: 'skills',
    targets: {
      codex: fixture.codexRoot,
      claude: fixture.claudeRoot
    }
  });
  const syncService = new SyncService(repository);

  const codexSynced = await syncService.syncRepoToPlatform('codex', null, true);
  const claudeSynced = await syncService.syncRepoToPlatform('claude', null, true);

  assert.deepEqual(codexSynced, ['shared-skill', 'writer']);
  assert.deepEqual(claudeSynced, ['shared-skill', 'writer']);
  assert.match(
    await fs.readFile(path.join(fixture.codexRoot, 'writer', 'SKILL.md'), 'utf8'),
    /writer/
  );
  assert.match(
    await fs.readFile(path.join(fixture.claudeRoot, 'writer', 'SKILL.md'), 'utf8'),
    /writer/
  );
});

test('existing mode only syncs skills that already exist on both sides', async () => {
  const fixture = await createSyncFixture();
  const repository = new SkillRepository(fixture.backupRoot, {
    repoId: 'sync-repo',
    skillsDir: 'skills',
    targets: {
      codex: fixture.codexRoot,
      claude: fixture.claudeRoot
    }
  });
  const syncService = new SyncService(repository);

  const codexSynced = await syncService.syncRepoToPlatformByMode('codex', 'existing');
  const imported = await syncService.importPlatformToRepoByMode('codex', 'existing');

  assert.deepEqual(codexSynced, ['shared-skill']);
  assert.deepEqual(imported, ['shared-skill']);
  assert.equal(
    await fs.readFile(path.join(fixture.codexRoot, 'shared-skill', 'SKILL.md'), 'utf8'),
    '# shared\n'
  );
  await assert.rejects(
    fs.access(path.join(fixture.codexRoot, 'writer', 'skill.json')),
    /ENOENT/
  );
});

test('selected mode syncs only the chosen skill', async () => {
  const fixture = await createSyncFixture();
  const repository = new SkillRepository(fixture.backupRoot, {
    repoId: 'sync-repo',
    skillsDir: 'skills',
    targets: {
      codex: fixture.codexRoot,
      claude: fixture.claudeRoot
    }
  });
  const syncService = new SyncService(repository);

  const codexSynced = await syncService.syncRepoToPlatformByMode('codex', 'selected', 'writer');
  const imported = await syncService.importPlatformToRepoByMode('codex', 'selected', 'shared-skill');

  assert.deepEqual(codexSynced, ['writer']);
  assert.deepEqual(imported, ['shared-skill']);
});
