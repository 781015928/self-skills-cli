import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { SkillRepository } from '../src/core/skill-repository.js';
import { SyncService } from '../src/services/sync-service.js';

async function createSyncFixture() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-sync-'));
  const repoRoot = path.join(tempRoot, 'repo');
  const codexRoot = path.join(tempRoot, 'codex');
  const claudeRoot = path.join(tempRoot, 'claude');

  await fs.mkdir(path.join(repoRoot, 'skills', 'writer'), { recursive: true });
  await fs.mkdir(codexRoot, { recursive: true });
  await fs.mkdir(claudeRoot, { recursive: true });

  await fs.writeFile(
    path.join(repoRoot, '.self-skills-repo.json'),
    JSON.stringify(
      {
        repoId: 'sync-repo',
        name: 'Sync Repo',
        skillsDir: 'skills',
        targets: {
          codex: codexRoot,
          claude: claudeRoot
        }
      },
      null,
      2
    ),
    'utf8'
  );

  await fs.writeFile(path.join(repoRoot, 'skills', 'writer', 'SKILL.md'), '# writer\n', 'utf8');
  await fs.writeFile(
    path.join(repoRoot, 'skills', 'writer', 'skill.json'),
    JSON.stringify({ title: 'writer', repositoryId: 'sync-repo' }, null, 2),
    'utf8'
  );

  return { repoRoot, codexRoot, claudeRoot };
}

test('syncRepoToPlatform copies local skills to codex and claude', async () => {
  const fixture = await createSyncFixture();
  const repository = await SkillRepository.discover(fixture.repoRoot);
  const syncService = new SyncService(repository);

  const codexSynced = await syncService.syncRepoToPlatform('codex', null, true);
  const claudeSynced = await syncService.syncRepoToPlatform('claude', null, true);

  assert.deepEqual(codexSynced, ['writer']);
  assert.deepEqual(claudeSynced, ['writer']);
  assert.match(
    await fs.readFile(path.join(fixture.codexRoot, 'writer', 'SKILL.md'), 'utf8'),
    /writer/
  );
  assert.match(
    await fs.readFile(path.join(fixture.claudeRoot, 'writer', 'SKILL.md'), 'utf8'),
    /writer/
  );
});
