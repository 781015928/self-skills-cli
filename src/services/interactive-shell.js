import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { getUpdateNotice } from './update-checker.js';

function displayPlatformName(platform) {
  if (platform === 'repo') {
    return 'backup';
  }

  if (platform === 'codex') {
    return 'CodeX';
  }

  if (platform === 'claude') {
    return 'Claude';
  }

  return platform;
}

function formatSkillList(skills) {
  if (!skills.length) {
    return '  - 空';
  }

  return skills
    .map((skill, index) => `  ${index + 1}. ${skill.slug} (${displayPlatformName(skill.platform)})`)
    .join('\n');
}

export class InteractiveShell {
  constructor(cli) {
    this.cli = cli;
    this.rl = null;
  }

  async prompt(question, defaultValue = null) {
    const suffix = defaultValue ? ` [默认: ${defaultValue}]` : '';

    try {
      const answer = (await this.rl.question(`${question}${suffix}: `)).trim();
      if (!answer && defaultValue !== null) {
        return defaultValue;
      }

      return answer;
    } catch (error) {
      if (error.message === 'readline was closed') {
        return null;
      }

      throw error;
    }
  }

  async chooseMenu(title, options) {
    console.log(`\n${title}`);
    for (const option of options) {
      console.log(`  ${option.key}. ${option.label}`);
    }

    while (true) {
      const answer = await this.prompt('请选择操作');
      if (answer === null) {
        return null;
      }

      const selected = options.find((option) => option.key === answer);
      if (selected) {
        return selected.value;
      }

      console.log('无效选择，请重新输入菜单编号。');
    }
  }

  async chooseSkill(platform, actionLabel) {
    const skills = await this.cli.listSkillsForInteractive(platform);

    console.log(`\n${displayPlatformName(platform)} 技能列表:\n${formatSkillList(skills)}\n`);

    if (!skills.length) {
      return { includeAll: false, slug: null, empty: true };
    }

    const options = [
      { key: '1', label: '全部技能', value: { includeAll: true, slug: null, empty: false } },
      { key: '2', label: '按编号选择单个技能', value: 'by-index' },
      { key: '0', label: '返回上一级', value: { includeAll: false, slug: null, empty: false, cancelled: true } }
    ];

    const choice = await this.chooseMenu(`${actionLabel}方式`, options);
    if (choice === null) {
      return { includeAll: false, slug: null, empty: false, cancelled: true };
    }

    if (choice !== 'by-index') {
      return choice;
    }

    while (true) {
      const answer = await this.prompt('请输入技能编号');
      if (answer === null || answer === '' || answer === '0') {
        return { includeAll: false, slug: null, empty: false, cancelled: true };
      }

      const numericIndex = Number(answer);
      if (!Number.isNaN(numericIndex) && numericIndex >= 1 && numericIndex <= skills.length) {
        return {
          includeAll: false,
          slug: skills[numericIndex - 1].slug,
          empty: false,
          cancelled: false
        };
      }

      console.log('技能编号无效，请重新输入。');
    }
  }

  async chooseSyncMode(title) {
    const choice = await this.chooseMenu(title, [
      { key: '1', label: '只同步双方都存在的技能', value: 'existing' },
      { key: '2', label: '同步全部技能', value: 'all' },
      { key: '3', label: '按编号选择指定技能', value: 'selected' },
      { key: '0', label: '返回上一级', value: null }
    ]);

    return choice;
  }

  async runInitFlow() {
    console.log('\n初始化 / 配置备份仓库');
    console.log('说明: 仓库地址不能为空，支持输入 http/https 地址，保存时会自动转换成 ssh。');

    let remoteUrl = '';
    while (!remoteUrl) {
      const answer = await this.prompt('请输入 Skills Git 仓库地址');
      if (answer === null) {
        return false;
      }

      remoteUrl = answer.trim();
      if (!remoteUrl) {
        console.log('仓库地址不能为空，请重新输入。');
      }
    }

    const branch = await this.prompt('请输入分支名', this.cli.manager.branch);
    if (branch === null || !branch) {
      return false;
    }

    const result = await this.cli.executeTokens(['init', remoteUrl, branch]);
    console.log(`\n${result}`);
    return true;
  }

  async runListFlow() {
    const target = await this.chooseMenu('请选择要查看的技能来源', [
      { key: '1', label: '备份仓库', value: 'repo' },
      { key: '2', label: 'Codex', value: 'codex' },
      { key: '3', label: 'Claude', value: 'claude' },
      { key: '4', label: '全部', value: 'all' },
      { key: '0', label: '返回上一级', value: null }
    ]);

    if (!target) {
      return;
    }

    console.log(`\n${await this.cli.executeTokens(['list', target])}`);
  }

  async runRemoteToPlatformSyncFlow(platform) {
    const mode = await this.chooseSyncMode(`请选择从远端仓库同步到 ${displayPlatformName(platform)} 的方式`);
    if (!mode) {
      return;
    }

    if (mode === 'selected') {
      const choice = await this.chooseSkill('repo', `从远端仓库同步到 ${displayPlatformName(platform)}`);
      if (choice.empty) {
        console.log('\n当前备份仓库还没有技能，先执行从平台同步到远端。');
        return;
      }

      if (choice.cancelled) {
        return;
      }

      console.log(`\n${await this.cli.executeTokens(['remote-sync', platform, 'selected', choice.slug])}`);
      return;
    }

    console.log(`\n${await this.cli.executeTokens(['remote-sync', platform, mode])}`);
  }

  async runPlatformToRemoteSyncFlow(platform) {
    const mode = await this.chooseSyncMode(`请选择从 ${displayPlatformName(platform)} 同步到远端仓库的方式`);
    if (!mode) {
      return;
    }

    if (mode === 'selected') {
      const choice = await this.chooseSkill(platform, `从 ${displayPlatformName(platform)} 同步到远端仓库`);
      if (choice.empty) {
        console.log(`\n${displayPlatformName(platform)} 中没有可同步的技能。`);
        return;
      }

      if (choice.cancelled) {
        return;
      }

      console.log(`\n${await this.cli.executeTokens(['platform-sync', platform, 'selected', choice.slug])}`);
      return;
    }

    console.log(`\n${await this.cli.executeTokens(['platform-sync', platform, mode])}`);
  }

  async runGitPullFlow() {
    const remote = await this.prompt('请输入远程名', 'origin');
    if (remote === null) {
      return;
    }

    const branch = await this.prompt('请输入分支名', this.cli.manager.branch);
    if (branch === null) {
      return;
    }

    console.log(`\n${await this.cli.executeTokens(['git', 'pull', remote, branch])}`);
  }

  async runPublishFlow() {
    const remote = await this.prompt('请输入远程名', 'origin');
    if (remote === null) {
      return;
    }

    const branch = await this.prompt('请输入分支名', this.cli.manager.branch);
    if (branch === null) {
      return;
    }

    const commitMessage = await this.prompt('请输入提交信息，可留空使用默认 Lore 提交', '');
    if (commitMessage === null) {
      return;
    }

    const tokens = ['publish', remote, branch];
    if (commitMessage) {
      tokens.push(commitMessage);
    }

    console.log(`\n${await this.cli.executeTokens(tokens)}`);
  }

  async runStep(action) {
    switch (action) {
      case 'init':
        await this.runInitFlow();
        return true;
      case 'status':
        console.log(`\n${await this.cli.executeTokens(['repo'])}`);
        return true;
      case 'list':
        await this.runListFlow();
        return true;
      case 'remote-sync-codex':
        await this.runRemoteToPlatformSyncFlow('codex');
        return true;
      case 'remote-sync-claude':
        await this.runRemoteToPlatformSyncFlow('claude');
        return true;
      case 'platform-sync-codex':
        await this.runPlatformToRemoteSyncFlow('codex');
        return true;
      case 'platform-sync-claude':
        await this.runPlatformToRemoteSyncFlow('claude');
        return true;
      case 'git-status':
        console.log(`\n${await this.cli.executeTokens(['git', 'status'])}`);
        return true;
      case 'git-pull':
        await this.runGitPullFlow();
        return true;
      case 'publish':
        await this.runPublishFlow();
        return true;
      case 'help':
        console.log(`\n${this.cli.helpText()}`);
        return true;
      case 'exit':
        return false;
      default:
        console.log('\n未识别的交互式操作。');
        return true;
    }
  }

  async start() {
    this.rl = readline.createInterface({ input, output });

    console.log('Self Skills Backup Terminal');
    console.log('已进入交互式引导模式。按菜单编号操作，不需要手动输入 CLI 子命令。');

    const updateNotice = await getUpdateNotice();
    if (updateNotice) {
      console.log(`\n${updateNotice}`);
    }

    if (!this.cli.manager.isConfigured()) {
      console.log('\n首次使用前必须先设置 Skills Git 仓库，否则所有功能都不可用。');
      const initialized = await this.runInitFlow();
      if (!initialized) {
        this.rl.close();
        return;
      }
    }

    let keepRunning = true;
    while (keepRunning) {
      const action = await this.chooseMenu('主菜单', [
        { key: '1', label: '初始化 / 配置备份仓库', value: 'init' },
        { key: '2', label: '查看当前状态', value: 'status' },
        { key: '3', label: '查看技能列表', value: 'list' },
        { key: '4', label: '将远端仓库同步到 CodeX', value: 'remote-sync-codex' },
        { key: '5', label: '将远端仓库同步到 Claude', value: 'remote-sync-claude' },
        { key: '6', label: '将 CodeX 同步到远端仓库', value: 'platform-sync-codex' },
        { key: '7', label: '将 Claude 同步到远端仓库', value: 'platform-sync-claude' },
        { key: '8', label: '查看备份仓库 Git 状态', value: 'git-status' },
        { key: '9', label: '拉取备份仓库 Git 更新', value: 'git-pull' },
        { key: '10', label: '发布备份仓库到远端', value: 'publish' },
        { key: '11', label: '查看帮助', value: 'help' },
        { key: '0', label: '退出', value: 'exit' }
      ]);

      if (action === null) {
        break;
      }

      try {
        keepRunning = await this.runStep(action);
      } catch (error) {
        console.error(`\n错误: ${error.message}`);
      }
    }

    this.rl.close();
  }
}
