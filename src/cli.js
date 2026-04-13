#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';

import { SkillRepository } from './core/skill-repository.js';
import { GitService } from './services/git-service.js';
import { InteractiveShell } from './services/interactive-shell.js';
import { SyncService } from './services/sync-service.js';

function formatSkills(skills) {
  if (!skills.length) {
    return '无技能';
  }

  return skills
    .map((skill) => {
      const ownership = skill.belongsToRepository(skill.repositoryId || '') ? 'repo-owned' : 'external';
      return `- ${skill.slug} [${skill.platform}] ${ownership}`;
    })
    .join('\n');
}

class SelfSkillsCli {
  constructor(repository, syncService, gitService) {
    this.repository = repository;
    this.syncService = syncService;
    this.gitService = gitService;
  }

  helpText() {
    return [
      'Self Skills Terminal',
      '',
      '命令:',
      '  help',
      '  repo',
      '  repl',
      '  list repo|codex|claude|all',
      '  sync codex|claude|all [skill-slug] [--all]',
      '  import codex|claude [skill-slug] [--all]',
      '  update codex|claude [skill-slug] [--all]',
      '  git status',
      '  git init [remote-url] [branch]',
      '  git pull [remote] [branch]',
      '  git push [remote] [branch] [commit-message]',
      '  publish [remote] [branch] [commit-message]'
    ].join('\n');
  }

  async executeTokens(tokens) {
    const [command = 'repl', ...rest] = tokens;

    switch (command) {
      case 'help':
        return this.helpText();
      case 'repo': {
        return [
          `repoId: ${this.repository.repoId}`,
          `root: ${this.repository.rootDir}`,
          `skillsDir: ${this.repository.skillsDir}`,
          `codexDir: ${this.repository.codexDir}`,
          `claudeDir: ${this.repository.claudeDir}`
        ].join('\n');
      }
      case 'repl': {
        const shell = new InteractiveShell(this);
        await shell.start();
        return '';
      }
      case 'list': {
        const target = rest[0] || 'repo';
        if (target === 'all') {
          const summary = await this.syncService.listSummary();
          return [
            '[repo]',
            formatSkills(summary.repo),
            '',
            '[codex]',
            formatSkills(summary.codex),
            '',
            '[claude]',
            formatSkills(summary.claude)
          ].join('\n');
        }

        const skills = await this.repository.listSkills(target);
        return formatSkills(skills);
      }
      case 'sync': {
        const platform = rest[0];
        const includeAll = rest.includes('--all');
        const slug = rest.find((item) => item && !item.startsWith('--') && item !== platform);

        if (platform === 'all') {
          const syncAllTargets = includeAll || !slug;
          const codexSynced = await this.syncService.syncRepoToPlatform('codex', slug, syncAllTargets);
          const claudeSynced = await this.syncService.syncRepoToPlatform(
            'claude',
            slug,
            syncAllTargets
          );
          return [
            `已同步到 codex: ${codexSynced.join(', ') || '0 个'}`,
            `已同步到 claude: ${claudeSynced.join(', ') || '0 个'}`
          ].join('\n');
        }

        const synced = await this.syncService.syncRepoToPlatform(platform, slug, includeAll || !slug);
        return `已同步到 ${platform}: ${synced.join(', ')}`;
      }
      case 'import':
      case 'update': {
        const platform = rest[0];
        const includeAll = rest.includes('--all');
        const slug = rest.find((item) => item && !item.startsWith('--') && item !== platform);
        const imported = await this.syncService.importPlatformToRepo(
          platform,
          slug,
          includeAll || !slug
        );
        return `已导入到当前仓库: ${imported.join(', ')}`;
      }
      case 'git': {
        const subcommand = rest[0] || 'status';
        if (subcommand === 'status') {
          const status = await this.gitService.status();
          return status.output;
        }

        if (subcommand === 'init') {
          const remoteUrl = rest[1];
          const branch = rest[2] || 'main';
          await this.gitService.init(remoteUrl, branch);
          return `Git 已初始化${remoteUrl ? `，origin=${remoteUrl}` : ''}`;
        }

        if (subcommand === 'pull') {
          const remote = rest[1] || 'origin';
          const branch = rest[2] || 'main';
          return await this.gitService.pull(remote, branch);
        }

        if (subcommand === 'push') {
          const remote = rest[1] || 'origin';
          const branch = rest[2] || 'main';
          const commitMessage = rest.slice(3).join(' ') || undefined;
          return await this.gitService.push(remote, branch, commitMessage);
        }

        throw new Error(`未知 git 子命令: ${subcommand}`);
      }
      case 'publish': {
        const remote = rest[0] || 'origin';
        const branch = rest[1] || 'main';
        const commitMessage = rest.slice(2).join(' ') || undefined;
        return await this.gitService.push(remote, branch, commitMessage);
      }
      default:
        throw new Error(`未知命令: ${command}`);
    }
  }
}

async function main() {
  const repository = await SkillRepository.discover(process.cwd());
  await repository.ensureInitialized();

  const syncService = new SyncService(repository);
  const gitService = new GitService(repository.rootDir);
  const cli = new SelfSkillsCli(repository, syncService, gitService);
  const tokens = process.argv.slice(2);
  const result = await cli.executeTokens(tokens.length ? tokens : ['repl']);
  if (result) {
    process.stdout.write(`${result}\n`);
  }
}

main().catch((error) => {
  const prefix = error && error.code === 'ENOENT' ? '缺少文件或目录' : '执行失败';
  process.stderr.write(`${prefix}: ${error.message}\n`);
  process.exit(1);
});
