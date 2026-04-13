#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const rootDir = process.cwd();
const queue = [rootDir];
let hasTypeScriptSources = false;

while (queue.length > 0) {
  const currentDir = queue.pop();
  const entries = await fs.readdir(currentDir, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.omx') {
      continue;
    }

    const absolutePath = path.join(currentDir, entry.name);

    if (entry.isDirectory()) {
      queue.push(absolutePath);
      continue;
    }

    if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      hasTypeScriptSources = true;
    }
  }
}

if (hasTypeScriptSources) {
  throw new Error('检测到 TypeScript 源文件，但当前项目未配置 TypeScript 类型检查流程');
}

process.stdout.write('Typecheck skipped: no TypeScript sources detected in this package.\n');
