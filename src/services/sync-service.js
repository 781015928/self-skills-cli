export class SyncService {
  constructor(repository) {
    this.repository = repository;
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
}
