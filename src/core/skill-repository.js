import fs from 'node:fs/promises';
import path from 'node:path';

import {
  copyDirectory,
  ensureDir,
  expandHome,
  pathExists,
  readJson,
  walkSkillDirectories,
  writeJson
} from '../lib/fs-utils.js';
import { RepositorySkill } from './repository-skill.js';

const REPO_MARKER = '.self-skills-repo.json';

export class SkillRepository {
  constructor(rootDir, config, options = {}) {
    this.rootDir = rootDir;
    this.config = config;
    this.codexDir = expandHome(options.codexDir || process.env.CODEX_SKILLS_DIR || config.targets.codex);
    this.claudeDir = expandHome(options.claudeDir || process.env.CLAUDE_SKILLS_DIR || config.targets.claude);
  }

  static async discover(startDir) {
    let currentDir = path.resolve(startDir);

    while (true) {
      const markerPath = path.join(currentDir, REPO_MARKER);
      const config = await readJson(markerPath);
      if (config) {
        return new SkillRepository(currentDir, config);
      }

      const parentDir = path.dirname(currentDir);
      if (parentDir === currentDir) {
        throw new Error(`未找到 ${REPO_MARKER}`);
      }

      currentDir = parentDir;
    }
  }

  get repoId() {
    return this.config.repoId;
  }

  get skillsDir() {
    return path.join(this.rootDir, this.config.skillsDir);
  }

  getPlatformDir(platform) {
    if (platform === 'repo') {
      return this.skillsDir;
    }

    if (platform === 'codex') {
      return this.codexDir;
    }

    if (platform === 'claude') {
      return this.claudeDir;
    }

    throw new Error(`未知平台: ${platform}`);
  }

  async ensureInitialized() {
    await ensureDir(this.skillsDir);
  }

  async listSkills(platform = 'repo') {
    const baseDir = this.getPlatformDir(platform);
    const skillDirs = await walkSkillDirectories(baseDir);

    return Promise.all(
      skillDirs.map(async (skillDir) => {
        const relativePath = path.relative(baseDir, skillDir);
        const name = path.basename(skillDir);
        const manifest = (await readJson(path.join(skillDir, 'skill.json'), {})) || {};

        return new RepositorySkill({
          name,
          slug: relativePath.split(path.sep).join('/'),
          absolutePath: skillDir,
          relativePath,
          repositoryId: platform === 'repo' ? this.repoId : manifest.repositoryId || null,
          metadata: manifest,
          platform
        });
      })
    );
  }

  async getSkill(platform, slug) {
    const skills = await this.listSkills(platform);
    return skills.find((skill) => skill.slug === slug || skill.name === slug) || null;
  }

  buildLocalSkillPath(slug) {
    return path.join(this.skillsDir, slug);
  }

  buildPlatformSkillPath(platform, slug) {
    return path.join(this.getPlatformDir(platform), slug);
  }

  async ensureRepoMetadata(skillDir, skillName, sourcePlatform = 'repo') {
    const manifestPath = path.join(skillDir, 'skill.json');
    const existing = (await readJson(manifestPath, {})) || {};
    const nextManifest = {
      ...existing,
      title: existing.title || skillName,
      repositoryId: this.repoId,
      managedBy: 'self-skills-terminal',
      sourcePlatform: existing.sourcePlatform || sourcePlatform,
      updatedAt: new Date().toISOString()
    };

    await writeJson(manifestPath, nextManifest);
    return nextManifest;
  }

  async copySkill({ fromPlatform, toPlatform, slug }) {
    const sourceDir = this.buildPlatformSkillPath(fromPlatform, slug);
    const targetDir = this.buildPlatformSkillPath(toPlatform, slug);

    if (!(await pathExists(sourceDir))) {
      throw new Error(`技能不存在: ${fromPlatform}:${slug}`);
    }

    if (fromPlatform === 'repo') {
      await this.ensureRepoMetadata(sourceDir, path.basename(sourceDir), fromPlatform);
    }

    await ensureDir(path.dirname(targetDir));
    await copyDirectory(sourceDir, targetDir);

    if (toPlatform === 'repo') {
      await this.ensureRepoMetadata(targetDir, path.basename(targetDir), fromPlatform);
    }

    return targetDir;
  }

  async upsertLocalSkill(slug, content, metadata = {}) {
    const targetDir = this.buildLocalSkillPath(slug);
    await ensureDir(targetDir);
    await fs.writeFile(path.join(targetDir, 'SKILL.md'), content, 'utf8');
    await writeJson(path.join(targetDir, 'skill.json'), {
      title: metadata.title || slug,
      repositoryId: this.repoId,
      managedBy: 'self-skills-terminal',
      sourcePlatform: metadata.sourcePlatform || 'repo',
      updatedAt: new Date().toISOString()
    });
    return targetDir;
  }
}
