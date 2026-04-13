import path from 'node:path';

import { ensureDir, expandHome, readJson, writeJson } from '../lib/fs-utils.js';
import { GitService } from '../services/git-service.js';
import { SkillRepository } from './skill-repository.js';

const DEFAULT_MANAGER_HOME = '~/.self-skills-cli';
const CONFIG_FILENAME = 'config.json';
const BACKUP_MARKER_FILENAME = '.self-skills-backup.json';

function buildDefaultConfig(homeDir) {
  const backupRepoDir = path.join(homeDir, 'repos', 'skills-backup');

  return {
    managerVersion: 1,
    backupRepo: {
      repositoryId: 'skills-backup',
      rootDir: backupRepoDir,
      skillsDir: 'skills',
      remoteUrl: null,
      branch: 'main',
      configured: false
    },
    targets: {
      codex: '~/.codex/skills',
      claude: '~/.claude/skills'
    }
  };
}

function normalizeRemoteUrl(remoteUrl) {
  const normalized = String(remoteUrl || '').trim();
  if (!normalized) {
    throw new Error('Skills Git 仓库地址不能为空，第一次使用前必须设置仓库');
  }

  if (normalized.startsWith('git@')) {
    return normalized;
  }

  const match = /^(https?):\/\/([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(normalized);
  if (!match) {
    return normalized;
  }

  const [, , host, repoPath] = match;
  return `git@${host}:${repoPath}.git`;
}

function applyRepositoryMarker(config, marker) {
  if (!marker) {
    return config;
  }

  return {
    ...config,
    backupRepo: {
      ...config.backupRepo,
      repositoryId: marker.repositoryId || config.backupRepo.repositoryId,
      skillsDir: marker.skillsDir || config.backupRepo.skillsDir,
      remoteUrl: marker.remoteUrl || config.backupRepo.remoteUrl,
      branch: marker.branch || config.backupRepo.branch,
      configured: Boolean(marker.remoteUrl || config.backupRepo.remoteUrl)
    }
  };
}

export class BackupManager {
  constructor(homeDir, config, initialized = false) {
    this.homeDir = homeDir;
    this.config = config;
    this.initialized = initialized;
  }

  static async load(options = {}) {
    const homeDir = expandHome(options.homeDir || process.env.SELF_SKILLS_HOME || DEFAULT_MANAGER_HOME);
    const configPath = path.join(homeDir, CONFIG_FILENAME);
    const defaultConfig = buildDefaultConfig(homeDir);
    const storedConfig = await readJson(configPath);
    const markerPath = path.join(defaultConfig.backupRepo.rootDir, BACKUP_MARKER_FILENAME);
    const marker = await readJson(markerPath);
    const config = applyRepositoryMarker(storedConfig || defaultConfig, marker);
    const initialized = Boolean(storedConfig || marker);
    const manager = new BackupManager(homeDir, config, initialized);

    if (marker) {
      await ensureDir(manager.backupRepoDir);
      await ensureDir(path.join(manager.backupRepoDir, manager.backupRepo.skillsDir));
      await manager.save();
    }

    return manager;
  }

  get configPath() {
    return path.join(this.homeDir, CONFIG_FILENAME);
  }

  get backupRepo() {
    return this.config.backupRepo;
  }

  get backupRepoDir() {
    return this.backupRepo.rootDir;
  }

  get remoteUrl() {
    return this.backupRepo.remoteUrl || null;
  }

  get branch() {
    return this.backupRepo.branch || 'main';
  }

  isConfigured() {
    return Boolean(this.backupRepo.configured && this.remoteUrl);
  }

  async save() {
    await ensureDir(this.homeDir);
    await writeJson(this.configPath, this.config);
  }

  buildRepositoryMarker() {
    return {
      repositoryId: this.backupRepo.repositoryId,
      managedBy: 'self-skills-cli',
      remoteUrl: this.remoteUrl,
      branch: this.branch,
      skillsDir: this.backupRepo.skillsDir,
      updatedAt: new Date().toISOString()
    };
  }

  async writeRepositoryMarker() {
    await writeJson(path.join(this.backupRepoDir, BACKUP_MARKER_FILENAME), this.buildRepositoryMarker());
  }

  async initialize(remoteUrl, branch = this.branch) {
    const effectiveRemoteUrl = normalizeRemoteUrl(remoteUrl);

    this.config.backupRepo.branch = branch || 'main';
    this.config.backupRepo.remoteUrl = effectiveRemoteUrl;
    this.config.backupRepo.configured = true;
    this.initialized = true;

    await ensureDir(this.homeDir);
    await ensureDir(this.backupRepoDir);
    await this.save();
    await this.writeRepositoryMarker();

    const repository = this.createRepository();
    await repository.ensureInitialized();

    const gitService = this.createGitService();
    await gitService.init(effectiveRemoteUrl, this.branch);

    return {
      initialized: this.initialized,
      configured: this.isConfigured(),
      remoteUrl: this.remoteUrl,
      branch: this.branch,
      backupRepoDir: this.backupRepoDir
    };
  }

  async ensureOperational(commandName) {
    if (!this.initialized) {
      throw new Error(
        `尚未初始化备份管理器，先执行 init <skills-git-remote-url> [branch]，${commandName} 当前不可用`
      );
    }

    if (!this.isConfigured()) {
      throw new Error(
        `Skills Git 仓库尚未配置，先执行 init <skills-git-remote-url> [branch]，${commandName} 当前不可用`
      );
    }
  }

  createRepository() {
    return new SkillRepository(this.backupRepoDir, {
      repoId: this.backupRepo.repositoryId,
      skillsDir: this.backupRepo.skillsDir,
      targets: this.config.targets
    });
  }

  createGitService() {
    return new GitService(this.backupRepoDir);
  }

  describe() {
    return [
      `initialized: ${this.initialized}`,
      `configured: ${this.isConfigured()}`,
      `managerHome: ${this.homeDir}`,
      `configPath: ${this.configPath}`,
      `backupRepoDir: ${this.backupRepoDir}`,
      `backupSkillsDir: ${path.join(this.backupRepoDir, this.backupRepo.skillsDir)}`,
      `remoteUrl: ${this.remoteUrl || '(not configured)'}`,
      `branch: ${this.branch}`,
      `codexDir: ${expandHome(this.config.targets.codex)}`,
      `claudeDir: ${expandHome(this.config.targets.claude)}`
    ].join('\n');
  }
}
