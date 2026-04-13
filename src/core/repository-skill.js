import path from 'node:path';

export class RepositorySkill {
  constructor({
    name,
    slug,
    absolutePath,
    relativePath,
    repositoryId,
    metadata = {},
    platform = 'repo'
  }) {
    this.name = name;
    this.slug = slug;
    this.absolutePath = absolutePath;
    this.relativePath = relativePath;
    this.repositoryId = repositoryId;
    this.metadata = metadata;
    this.platform = platform;
  }

  get skillFilePath() {
    return path.join(this.absolutePath, 'SKILL.md');
  }

  get manifestPath() {
    return path.join(this.absolutePath, 'skill.json');
  }

  get title() {
    return this.metadata.title || this.name;
  }

  belongsToRepository(repoId) {
    const metadataRepoId = this.metadata.repositoryId;
    return this.repositoryId === repoId || metadataRepoId === repoId;
  }

  toJSON() {
    return {
      name: this.name,
      slug: this.slug,
      relativePath: this.relativePath,
      repositoryId: this.repositoryId,
      platform: this.platform,
      belongsToCurrentRepo: this.belongsToRepository(this.repositoryId)
    };
  }
}
