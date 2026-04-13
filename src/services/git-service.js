import { runCommand } from '../lib/process-utils.js';

function defaultLoreCommitMessage() {
  return [
    'Publish backed up skills from the managed home repository',
    '',
    'This commit was created by the self-skills terminal to publish',
    'the current skills backup set from the managed home repository.',
    '',
    'Confidence: medium',
    'Scope-risk: moderate',
    'Reversibility: clean',
    'Directive: Review imported skills before pushing backup updates',
    'Tested: CLI-driven publish flow',
    'Not-tested: Remote authentication and branch protection policies'
  ].join('\n');
}

export class GitService {
  constructor(rootDir) {
    this.rootDir = rootDir;
  }

  async isInitialized() {
    const result = await runCommand('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd: this.rootDir
    });

    return result.ok && result.stdout === 'true';
  }

  async status() {
    const initialized = await this.isInitialized();
    if (!initialized) {
      return {
        initialized: false,
        clean: false,
        output: 'Git 尚未初始化'
      };
    }

    const result = await runCommand('git', ['status', '--short', '--branch'], {
      cwd: this.rootDir
    });

    return {
      initialized: true,
      clean: !result.stdout
        .split('\n')
        .filter(Boolean)
        .some((line) => !line.startsWith('##')),
      output: result.stdout || '工作区干净'
    };
  }

  async init(remoteUrl, branch = 'main') {
    let result = await runCommand('git', ['init', '-b', branch], {
      cwd: this.rootDir
    });
    if (!result.ok && !result.stderr.includes('re-init')) {
      throw new Error(result.stderr || 'git init 失败');
    }

    if (remoteUrl) {
      const remoteCheck = await runCommand('git', ['remote', 'get-url', 'origin'], {
        cwd: this.rootDir
      });

      if (remoteCheck.ok) {
        result = await runCommand('git', ['remote', 'set-url', 'origin', remoteUrl], {
          cwd: this.rootDir
        });
      } else {
        result = await runCommand('git', ['remote', 'add', 'origin', remoteUrl], {
          cwd: this.rootDir
        });
      }

      if (!result.ok) {
        throw new Error(result.stderr || '设置远程仓库失败');
      }
    }

    return true;
  }

  async pull(remote = 'origin', branch = 'main') {
    let result = await runCommand('git', ['fetch', remote, branch], {
      cwd: this.rootDir
    });

    if (!result.ok) {
      throw new Error(result.stderr || 'git fetch 失败');
    }

    result = await runCommand('git', ['clean', '-fd'], {
      cwd: this.rootDir
    });
    if (!result.ok) {
      throw new Error(result.stderr || 'git clean 失败');
    }

    result = await runCommand('git', ['reset', '--hard', `${remote}/${branch}`], {
      cwd: this.rootDir
    });
    if (!result.ok) {
      throw new Error(result.stderr || 'git reset --hard 失败');
    }

    result = await runCommand('git', ['clean', '-fd'], {
      cwd: this.rootDir
    });
    if (!result.ok) {
      throw new Error(result.stderr || 'git clean 失败');
    }

    return `已强制同步 ${remote}/${branch}`;
  }

  async remoteBranchExists(remote = 'origin', branch = 'main') {
    const result = await runCommand('git', ['ls-remote', '--heads', remote, branch], {
      cwd: this.rootDir
    });

    if (!result.ok) {
      throw new Error(result.stderr || '检查远端分支失败');
    }

    return Boolean(result.stdout);
  }

  async pullIfRemoteBranchExists(remote = 'origin', branch = 'main') {
    const exists = await this.remoteBranchExists(remote, branch);
    if (!exists) {
      return {
        pulled: false,
        output: `远端分支 ${remote}/${branch} 不存在，跳过 pull`
      };
    }

    return {
      pulled: true,
      output: await this.pull(remote, branch)
    };
  }

  async push(remote = 'origin', branch = 'main', commitMessage = defaultLoreCommitMessage()) {
    let result = await runCommand('git', ['add', '.'], {
      cwd: this.rootDir
    });
    if (!result.ok) {
      throw new Error(result.stderr || 'git add 失败');
    }

    result = await runCommand('git', ['status', '--porcelain'], {
      cwd: this.rootDir
    });
    if (!result.ok) {
      throw new Error(result.stderr || 'git status 失败');
    }

    if (result.stdout) {
      const commitResult = await runCommand('git', ['commit', '-m', commitMessage], {
        cwd: this.rootDir
      });

      if (!commitResult.ok && !commitResult.stderr.includes('nothing to commit')) {
        throw new Error(commitResult.stderr || 'git commit 失败');
      }
    }

    const pushResult = await runCommand('git', ['push', remote, branch], {
      cwd: this.rootDir
    });

    if (!pushResult.ok) {
      const upstreamResult = await runCommand('git', ['push', '--set-upstream', remote, branch], {
        cwd: this.rootDir
      });

      if (!upstreamResult.ok) {
        throw new Error(upstreamResult.stderr || pushResult.stderr || 'git push 失败');
      }

      return upstreamResult.stdout || 'push 完成';
    }

    return pushResult.stdout || 'push 完成';
  }
}
