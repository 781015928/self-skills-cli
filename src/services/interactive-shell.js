import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

function formatSkillList(skills) {
  if (!skills.length) {
    return '  - 空';
  }

  return skills
    .map((skill, index) => `  ${index + 1}. ${skill.slug} (${skill.platform})`)
    .join('\n');
}

export class InteractiveShell {
  constructor(cli) {
    this.cli = cli;
    this.rl = null;
  }

  async chooseSkill(platform, actionLabel) {
    const skills = await this.cli.syncService.repository.listSkills(platform);

    console.log(`\n${platform} 技能列表:\n${formatSkillList(skills)}\n`);

    if (!skills.length) {
      return { includeAll: false, slug: null, empty: true };
    }

    let answer;
    try {
      answer = await this.rl.question(`${actionLabel} 输入编号、技能名、slug，或者输入 all: `);
    } catch (error) {
      if (error.message === 'readline was closed') {
        return { includeAll: false, slug: null, empty: true };
      }

      throw error;
    }

    const value = answer.trim();
    if (!value) {
      return { includeAll: false, slug: null, empty: false };
    }

    if (value.toLowerCase() === 'all') {
      return { includeAll: true, slug: null, empty: false };
    }

    const numericIndex = Number(value);
    if (!Number.isNaN(numericIndex) && numericIndex >= 1 && numericIndex <= skills.length) {
      return { includeAll: false, slug: skills[numericIndex - 1].slug, empty: false };
    }

    return { includeAll: false, slug: value, empty: false };
  }

  async start() {
    this.rl = readline.createInterface({ input, output });

    console.log('Self Skills Terminal');
    console.log('输入 help 查看命令，输入 exit 退出。\n');

    while (true) {
      let line;
      try {
        line = (await this.rl.question('skills> ')).trim();
      } catch (error) {
        if (error.message === 'readline was closed') {
          break;
        }

        throw error;
      }

      if (!line) {
        continue;
      }

      if (line === 'exit' || line === 'quit') {
        break;
      }

      try {
        if (line === 'sync codex' || line === 'sync claude') {
          const platform = line.endsWith('codex') ? 'codex' : 'claude';
          const choice = await this.chooseSkill('repo', '同步到目标平台');
          if (choice.empty) {
            console.log('当前仓库还没有技能，先执行 import 或手动添加技能。');
            continue;
          }
          const result = await this.cli.executeTokens([
            'sync',
            platform,
            ...(choice.includeAll ? ['--all'] : choice.slug ? [choice.slug] : [])
          ]);
          console.log(result);
          continue;
        }

        if (line === 'import codex' || line === 'import claude') {
          const platform = line.endsWith('codex') ? 'codex' : 'claude';
          const choice = await this.chooseSkill(platform, '导入到当前仓库');
          if (choice.empty) {
            console.log(`${platform} 中没有可导入的技能。`);
            continue;
          }
          const result = await this.cli.executeTokens([
            'import',
            platform,
            ...(choice.includeAll ? ['--all'] : choice.slug ? [choice.slug] : [])
          ]);
          console.log(result);
          continue;
        }

        const tokens = line.split(/\s+/);
        const result = await this.cli.executeTokens(tokens);
        console.log(result);
      } catch (error) {
        console.error(`错误: ${error.message}`);
      }
    }

    this.rl.close();
  }
}
