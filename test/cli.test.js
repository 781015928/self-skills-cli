import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const cliPath = fileURLToPath(new URL('../src/cli.js', import.meta.url));

test('cli rejects empty init repository arguments', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-cli-home-'));

  await assert.rejects(
    execFileAsync('node', [cliPath, 'init'], {
      env: {
        ...process.env,
        SELF_SKILLS_HOME: tempHome
      }
    }),
    /Skills Git 仓库地址不能为空/
  );
});

test('cli starts guided interactive mode by default and exits when choosing 0', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-cli-home-'));

  await execFileAsync('node', [cliPath, 'init', 'https://github.com/example/skills-backup', 'main'], {
    env: {
      ...process.env,
      SELF_SKILLS_HOME: tempHome,
      SELF_SKILLS_DISABLE_UPDATE_CHECK: '1'
    }
  });

  const result = await new Promise((resolve, reject) => {
    const child = spawn('node', [cliPath], {
      env: {
        ...process.env,
        SELF_SKILLS_HOME: tempHome,
        SELF_SKILLS_DISABLE_UPDATE_CHECK: '1'
      },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));

    child.stdin.write('0\n');
    child.stdin.end();
  });

  assert.equal(result.code, 0);
  assert.match(result.stdout, /已进入交互式引导模式/);
  assert.match(result.stdout, /主菜单/);
  assert.equal(result.stderr, '');
});

test('cli blocks repo inspection until the skills git repository is configured', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-cli-home-'));

  await assert.rejects(
    execFileAsync('node', [cliPath, 'repo'], {
      env: {
        ...process.env,
        SELF_SKILLS_HOME: tempHome,
        SELF_SKILLS_DISABLE_UPDATE_CHECK: '1'
      }
    }),
    /尚未初始化备份管理器/
  );
});

test('cli forces repository setup before showing the main menu on first use', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'self-skills-cli-home-'));

  const result = await new Promise((resolve, reject) => {
    const child = spawn('node', [cliPath], {
      env: {
        ...process.env,
        SELF_SKILLS_HOME: tempHome,
        SELF_SKILLS_DISABLE_UPDATE_CHECK: '1'
      },
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));

    child.stdin.end();
  });

  assert.equal(result.code, 0);
  assert.match(result.stdout, /首次使用前必须先设置 Skills Git 仓库/);
  assert.match(result.stdout, /请输入 Skills Git 仓库地址/);
  assert.equal(result.stderr, '');
});
