import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import { SkillRepository } from '../src/core/skill-repository.js';

async function createRepoFixture() {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-repo-'));
  const backupRoot = path.join(tempRoot, 'backup');
  const codexRoot = path.join(tempRoot, 'codex');
  const claudeRoot = path.join(tempRoot, 'claude');

  await fs.mkdir(path.join(backupRoot, 'skills', 'demo-skill'), { recursive: true });
  await fs.mkdir(path.join(codexRoot, 'external-skill'), { recursive: true });
  await fs.mkdir(path.join(claudeRoot, 'claude-skill'), { recursive: true });

  await fs.writeFile(
    path.join(backupRoot, 'skills', 'demo-skill', 'SKILL.md'),
    ['---', 'name: demo-skill', 'description: demo description', '---', '', '# demo'].join('\n'),
    'utf8'
  );
  await fs.writeFile(
    path.join(codexRoot, 'external-skill', 'SKILL.md'),
    ['---', 'name: external-skill', 'description: external description', '---', '', '# external'].join('\n'),
    'utf8'
  );
  await fs.writeFile(
    path.join(claudeRoot, 'claude-skill', 'SKILL.md'),
    ['---', 'name: claude-skill', 'description: claude description', 'user-invocable: true', '---', '', '# claude'].join('\n'),
    'utf8'
  );

  return { backupRoot, codexRoot, claudeRoot };
}

test('lists skills from the managed backup repository', async () => {
  const fixture = await createRepoFixture();
  const repository = new SkillRepository(fixture.backupRoot, {
    repoId: 'repo-under-test',
    skillsDir: 'skills',
    targets: {
      codex: fixture.codexRoot,
      claude: fixture.claudeRoot
    }
  });
  const skills = await repository.listSkills('repo');

  assert.equal(repository.repoId, 'repo-under-test');
  assert.equal(skills.length, 1);
  assert.equal(skills[0].slug, 'demo-skill');
  assert.equal(skills[0].belongsToRepository(repository.repoId), true);
});

test('generateRepositoryReadme builds a linked skill index from SKILL.md headers', async () => {
  const fixture = await createRepoFixture();
  const repository = new SkillRepository(fixture.backupRoot, {
    repoId: 'repo-under-test',
    skillsDir: 'skills',
    targets: {
      codex: fixture.codexRoot,
      claude: fixture.claudeRoot
    }
  });

  await repository.ensureInitialized();

  const readme = await fs.readFile(path.join(fixture.backupRoot, 'README.md'), 'utf8');
  assert.match(readme, /# Skills Catalog/);
  assert.match(readme, /\[demo-skill\]\(\.\/skills\/demo-skill\/SKILL\.md\)/);
  assert.match(readme, /description: demo description/);
});

test('copySkill imports a claude skill into the local repository and stamps repository metadata', async () => {
  const fixture = await createRepoFixture();
  const repository = new SkillRepository(fixture.backupRoot, {
    repoId: 'repo-under-test',
    skillsDir: 'skills',
    targets: {
      codex: fixture.codexRoot,
      claude: fixture.claudeRoot
    }
  });

  await repository.copySkill({
    fromPlatform: 'claude',
    toPlatform: 'repo',
    slug: 'claude-skill'
  });

  const manifest = JSON.parse(
    await fs.readFile(path.join(fixture.backupRoot, 'skills', 'claude-skill', 'skill.json'), 'utf8')
  );
  const readme = await fs.readFile(path.join(fixture.backupRoot, 'README.md'), 'utf8');

  assert.equal(manifest.repositoryId, 'repo-under-test');
  assert.equal(manifest.sourcePlatform, 'claude');
  assert.match(readme, /\[claude-skill\]\(\.\/skills\/claude-skill\/SKILL\.md\)/);
  assert.match(readme, /description: claude description/);
  assert.match(readme, /user-invocable: true/);
});
