export class SyncService {
  constructor(repository) {
    this.repository = repository;
  }

  async selectSkills(fromPlatform, mode = 'all', slug = null, counterpartPlatform = null) {
    const sourceSkills = await this.repository.listSkills(fromPlatform);

    if (mode === 'all') {
      if (!sourceSkills.length) {
        throw new Error(`${fromPlatform} 中没有可同步的技能`);
      }

      return sourceSkills;
    }

    if (mode === 'selected') {
      const selected = sourceSkills.filter((skill) => skill.slug === slug || skill.name === slug);
      if (!selected.length) {
        throw new Error(`在 ${fromPlatform} 中没有找到匹配技能`);
      }

      return selected;
    }

    if (mode === 'existing') {
      if (!counterpartPlatform) {
        throw new Error('existing 模式必须提供对端平台');
      }

      const counterpartSkills = await this.repository.listSkills(counterpartPlatform);
      const counterpartSlugs = new Set(counterpartSkills.map((skill) => skill.slug));
      const selected = sourceSkills.filter((skill) => counterpartSlugs.has(skill.slug));

      if (!selected.length) {
        throw new Error(`${fromPlatform} 与 ${counterpartPlatform} 当前没有同名技能可同步`);
      }

      return selected;
    }

    throw new Error(`未知同步模式: ${mode}`);
  }

  async copySkills(fromPlatform, toPlatform, skills) {
    const copied = [];

    for (const skill of skills) {
      await this.repository.copySkill({
        fromPlatform,
        toPlatform,
        slug: skill.slug
      });
      copied.push(skill.slug);
    }

    return copied;
  }

  async listSummary() {
    const [repoSkills, codexSkills, claudeSkills] = await Promise.all([
      this.repository.listSkills('repo'),
      this.repository.listSkills('codex'),
      this.repository.listSkills('claude')
    ]);

    return {
      repo: repoSkills,
      codex: codexSkills,
      claude: claudeSkills
    };
  }

  async syncRepoToPlatform(platform, slug, includeAll = false) {
    const repoSkills = await this.repository.listSkills('repo');
    const selected = includeAll
      ? repoSkills
      : repoSkills.filter((skill) => skill.slug === slug || skill.name === slug);

    if (!selected.length) {
      throw new Error('当前仓库没有可同步的技能');
    }

    const copied = [];
    for (const skill of selected) {
      await this.repository.copySkill({
        fromPlatform: 'repo',
        toPlatform: platform,
        slug: skill.slug
      });
      copied.push(skill.slug);
    }

    return copied;
  }

  async syncRepoToPlatformByMode(platform, mode = 'all', slug = null) {
    const selected = await this.selectSkills('repo', mode, slug, platform);
    return await this.copySkills('repo', platform, selected);
  }

  async importPlatformToRepo(platform, slug, includeAll = false) {
    const remoteSkills = await this.repository.listSkills(platform);
    const selected = includeAll
      ? remoteSkills
      : remoteSkills.filter((skill) => skill.slug === slug || skill.name === slug);

    if (!selected.length) {
      throw new Error(`在 ${platform} 中没有找到匹配技能`);
    }

    const copied = [];
    for (const skill of selected) {
      await this.repository.copySkill({
        fromPlatform: platform,
        toPlatform: 'repo',
        slug: skill.slug
      });
      copied.push(skill.slug);
    }

    return copied;
  }

  async importPlatformToRepoByMode(platform, mode = 'all', slug = null) {
    const selected = await this.selectSkills(platform, mode, slug, 'repo');
    return await this.copySkills(platform, 'repo', selected);
  }
}
