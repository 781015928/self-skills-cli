#!/usr/bin/env node

import { execFile } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const { stdout } = await execFileAsync('npm', ['pack', '--dry-run', '--json'], {
  cwd: process.cwd(),
  maxBuffer: 10 * 1024 * 1024
});

const result = JSON.parse(stdout)[0];
const entries = result.files.map((file) => file.path).sort();
const blockedPatterns = [/^\.omx\//, /^test\//, /^\.github\//, /^scripts\//, /^skills\//];
const blockedFiles = entries.filter((entry) =>
  blockedPatterns.some((pattern) => pattern.test(entry))
);

if (blockedFiles.length > 0) {
  throw new Error(`npm pack --dry-run 包含了不应发布的文件: ${blockedFiles.join(', ')}`);
}

const requiredEntries = ['LICENSE', 'README.md', 'package.json', 'src/cli.js', 'src/index.js'];
for (const entry of requiredEntries) {
  if (!entries.includes(entry)) {
    throw new Error(`npm pack --dry-run 缺少必要发布文件: ${entry}`);
  }
}

process.stdout.write(
  [
    `Pack check completed: ${result.filename}`,
    `package size: ${result.size} bytes`,
    `unpacked size: ${result.unpackedSize} bytes`,
    `published files: ${entries.join(', ')}`
  ].join('\n') + '\n'
);
