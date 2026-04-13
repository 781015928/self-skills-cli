#!/usr/bin/env node
import process from 'node:process';

import { BackupManager } from './core/backup-manager.js';
import { InteractiveShell } from './services/interactive-shell.js';
import { SyncService } from './services/sync-service.js';

function normalizePlatform(platform) {
  const normalized = String(platform || '').trim().toLowerCase();
  if (normalized === 'cloud') {
    return 'claude';
  }

  return normalized;
}

function platformLabel(platform) {
  const normalized = normalizePlatform(platform);
  if (normalized === 'repo') {
    return 'backup';
  }

  if (normalized === 'codex') {
    return 'CodeX';
  }

  if (normalized === 'claude') {
    return 'Claude';
  }

  return platform;
}

function normalizeSyncMode(mode) {
  const normalized = String(mode || 'all').trim().toLowerCase();

  if (normalized === 'existing' || normalized === 'all' || normalized === 'selected') {
    return normalized;
  }

  throw new Error(`未知同步模式: ${mode}`);
}

function formatSkills(skills) {
  if (!skills.length) {
    return '无技能';
  }

  return skills
    .map((skill) => {
      const ownership = skill.belongsToRepository(skill.repositoryId || '') ? 'repo-owned' : 'external';
      return `- ${skill.slug} [${platformLabel(skill.platform)}] ${ownership}`;
    })
    .join('\n');
}

class SelfSkillsCli {
  constructor(manager) {
    this.manager = manager;
  }

  helpText() {
    return [
      'Self Skills Backup Terminal',
      '',
      '首次使用前必须执行 init <skills-git-remote-url> [branch]。',
      '仓库地址不能为空；如果传入 http/https 地址，会自动转换成 ssh 地址。',
      '',
      '命令:',
      '  help',
      '  init <skills-git-remote-url> [branch]',
      '  status',
      '  repo',
      '  guide',
      '  repl (guide 的兼容别名)',
      '  list repo|backup|codex|claude|all',
      '  sync codex|claude|all [skill-slug] [--all]',
      '  import codex|claude [skill-slug] [--all]',
      '  update codex|claude [skill-slug] [--all]',
      '  remote-sync codex|claude|cloud <existing|all|selected> [skill-slug]',
      '  platform-sync codex|claude|cloud <existing|all|selected> [skill-slug]',
      '  git status',
      '  git init <remote-url> [branch]',
      '  git pull [remote] [branch]',
      '  git push [remote] [branch] [commit-message]',
      '  publish [remote] [branch] [commit-message]'
    ].join('\n');
  }

  async getOperationalContext(commandName) {
    await this.manager.ensureOperational(commandName);

    const repository = this.manager.createRepository();
    await repository.ensureInitialized();

    return {
      repository,
      syncService: new SyncService(repository),
      gitService: this.manager.createGitService()
    };
  }

  async listSkillsForInteractive(platform) {
    const { repository } = await this.getOperationalContext(`list ${platformLabel(platform)}`);
    const normalized = normalizePlatform(platform);
    return await repository.listSkills(normalized === 'backup' ? 'repo' : normalized);
  }

  async executeTokens(tokens) {
    const [command = 'guide', ...rest] = tokens;

    switch (command) {
      case 'help':
        return this.helpText();
      case 'init': {
        const remoteUrl = rest[0];
        const branch = rest[1] || this.manager.branch;
        const result = await this.manager.initialize(remoteUrl, branch);
        return [
          '已初始化备份管理目录并配置 Skills Git 仓库',
          `backupRepoDir: ${result.backupRepoDir}`,
          `remoteUrl: ${result.remoteUrl}`,
          `branch: ${result.branch}`
        ].join('\n');
      }
      case 'status':
      case 'repo': {
        await this.manager.ensureOperational(command);
        return this.manager.describe();
      }
      case 'guide':
      case 'repl': {
        const shell = new InteractiveShell(this);
        await shell.start();
        return '';
      }
      case 'list': {
        const target = normalizePlatform(rest[0] || 'repo');
        const normalizedTarget = target === 'backup' ? 'repo' : target;
        const { repository, syncService } = await this.getOperationalContext(`list ${target}`);

        if (target === 'all') {
          const summary = await syncService.listSummary();
          return [
            '[backup]',
            formatSkills(summary.repo),
            '',
            '[codex]',
            formatSkills(summary.codex),
            '',
            '[claude]',
            formatSkills(summary.claude)
          ].join('\n');
        }

        const skills = await repository.listSkills(normalizedTarget);
        return formatSkills(skills);
      }
      case 'sync': {
        const rawPlatform = rest[0];
        const platform = normalizePlatform(rawPlatform);
        const includeAll = rest.includes('--all');
        const slug = rest.find((item) => item && !item.startsWith('--') && item !== rawPlatform);
        const { syncService } = await this.getOperationalContext(`sync ${platform}`);

        if (platform === 'all') {
          const syncAllTargets = includeAll || !slug;
          const codexSynced = await syncService.syncRepoToPlatform('codex', slug, syncAllTargets);
          const claudeSynced = await syncService.syncRepoToPlatform(
            'claude',
            slug,
            syncAllTargets
          );
          return [
            `已同步到 codex: ${codexSynced.join(', ') || '0 个'}`,
            `已同步到 claude: ${claudeSynced.join(', ') || '0 个'}`
          ].join('\n');
        }

        const synced = await syncService.syncRepoToPlatform(platform, slug, includeAll || !slug);
        return `已同步到 ${platform}: ${synced.join(', ')}`;
      }
      case 'import':
      case 'update': {
        const rawPlatform = rest[0];
        const platform = normalizePlatform(rawPlatform);
        const includeAll = rest.includes('--all');
        const slug = rest.find((item) => item && !item.startsWith('--') && item !== rawPlatform);
        const { syncService } = await this.getOperationalContext(`${command} ${platform}`);
        const imported = await syncService.importPlatformToRepo(
          platform,
          slug,
          includeAll || !slug
        );
        return `已导入到备份仓库: ${imported.join(', ')}`;
      }
      case 'remote-sync': {
        const platform = normalizePlatform(rest[0]);
        const mode = normalizeSyncMode(rest[1]);
        const slug = rest[2] || null;
        const { syncService, gitService } = await this.getOperationalContext(`remote-sync ${platform}`);
        const pullResult = await gitService.pullIfRemoteBranchExists('origin', this.manager.branch);

        if (!pullResult.pulled) {
          throw new Error(`远端仓库当前没有 ${this.manager.branch} 分支，无法同步到 ${platformLabel(platform)}`);
        }

        const synced = await syncService.syncRepoToPlatformByMode(platform, mode, slug);
        return [
          pullResult.output,
          `已从远端仓库同步到 ${platformLabel(platform)}: ${synced.join(', ')}`
        ].join('\n');
      }
      case 'platform-sync': {
        const platform = normalizePlatform(rest[0]);
        const mode = normalizeSyncMode(rest[1]);
        const slug = rest[2] || null;
        const { syncService, gitService } = await this.getOperationalContext(`platform-sync ${platform}`);
        const pullResult = await gitService.pullIfRemoteBranchExists('origin', this.manager.branch);
        const imported = await syncService.importPlatformToRepoByMode(platform, mode, slug);
        const pushResult = await gitService.push('origin', this.manager.branch);

        return [
          pullResult.output,
          `已从 ${platformLabel(platform)} 同步到远端仓库: ${imported.join(', ')}`,
          pushResult
        ].filter(Boolean).join('\n');
      }
      case 'git': {
        const subcommand = rest[0] || 'status';
        if (subcommand === 'init') {
          return await this.executeTokens(['init', ...rest.slice(1)]);
        }

        const { gitService } = await this.getOperationalContext(`git ${subcommand}`);

        if (subcommand === 'status') {
          const status = await gitService.status();
          return status.output;
        }

        if (subcommand === 'pull') {
          const remote = rest[1] || 'origin';
          const branch = rest[2] || this.manager.branch;
          return await gitService.pull(remote, branch);
        }

        if (subcommand === 'push') {
          const remote = rest[1] || 'origin';
          const branch = rest[2] || this.manager.branch;
          const commitMessage = rest.slice(3).join(' ') || undefined;
          return await gitService.push(remote, branch, commitMessage);
        }

        throw new Error(`未知 git 子命令: ${subcommand}`);
      }
      case 'publish': {
        const { gitService } = await this.getOperationalContext('publish');
        const remote = rest[0] || 'origin';
        const branch = rest[1] || this.manager.branch;
        const commitMessage = rest.slice(2).join(' ') || undefined;
        return await gitService.push(remote, branch, commitMessage);
      }
      default:
        throw new Error(`未知命令: ${command}`);
    }
  }
}

async function main() {
  const manager = await BackupManager.load();
  const cli = new SelfSkillsCli(manager);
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
