import { runCommand } from '../lib/process-utils.js';

function defaultLoreCommitMessage() {
  return [
    'Publish managed skills from the local repository',
    '',
    'This commit was created by the self-skills terminal to publish',
    'the current managed skill set and repository metadata.',
    '',
    'Confidence: medium',
    'Scope-risk: moderate',
    'Reversibility: clean',
    'Directive: Review synced skills before pushing cross-platform changes',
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
    const result = await runCommand('git', ['pull', remote, branch], {
      cwd: this.rootDir
    });

    if (!result.ok) {
      throw new Error(result.stderr || 'git pull 失败');
    }

    return result.stdout || 'pull 完成';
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
