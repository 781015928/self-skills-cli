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

export class SkillRepository {
  constructor(rootDir, config, options = {}) {
    this.rootDir = rootDir;
    this.config = config;
    this.codexDir = expandHome(options.codexDir || process.env.CODEX_SKILLS_DIR || config.targets.codex);
    this.claudeDir = expandHome(options.claudeDir || process.env.CLAUDE_SKILLS_DIR || config.targets.claude);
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
    await ensureDir(this.rootDir);
    await ensureDir(this.skillsDir);
    await this.generateRepositoryReadme();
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

  async readSkillHeader(skillFilePath) {
    const content = await fs.readFile(skillFilePath, 'utf8');
    const lines = content.split(/\r?\n/);

    if (lines[0]?.trim() !== '---') {
      return {};
    }

    const header = {};
    for (let index = 1; index < lines.length; index += 1) {
      const line = lines[index];
      if (line.trim() === '---') {
        break;
      }

      const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
      if (!match) {
        continue;
      }

      const [, key, value] = match;
      header[key] = value.trim().replace(/^['"]|['"]$/g, '');
    }

    return header;
  }

  async generateRepositoryReadme() {
    const skills = await this.listSkills('repo');
    const lines = [
      '# Skills Catalog',
      '',
      'This repository stores backed up skills managed by `self-skills-cli`.',
      ''
    ];

    if (!skills.length) {
      lines.push('当前还没有已备份的 Skills。', '');
      await fs.writeFile(path.join(this.rootDir, 'README.md'), `${lines.join('\n')}\n`, 'utf8');
      return;
    }

    lines.push('## Index', '');

    for (const skill of skills) {
      const header = await this.readSkillHeader(skill.skillFilePath);
      const title = header.name || skill.title || skill.slug;
      const description = header.description || skill.metadata.description || 'No description';
      const invocable = header['user-invocable'];
      const linkPath = `./${this.config.skillsDir}/${skill.slug.split(path.sep).join('/')}/SKILL.md`;

      lines.push(`- [${title}](${linkPath})`);
      lines.push(`  - slug: \`${skill.slug}\``);
      lines.push(`  - description: ${description}`);
      if (invocable) {
        lines.push(`  - user-invocable: ${invocable}`);
      }
      lines.push('');
    }

    await fs.writeFile(path.join(this.rootDir, 'README.md'), `${lines.join('\n')}\n`, 'utf8');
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
      await this.generateRepositoryReadme();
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
    await this.generateRepositoryReadme();
    return targetDir;
  }
}
