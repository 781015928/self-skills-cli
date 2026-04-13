#!/usr/bin/env node

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const rootDir = process.cwd();
const targetDirs = ['src', 'scripts', 'test'];

async function collectJavaScriptFiles(currentPath) {
  const entries = await fs.readdir(currentPath, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const absolutePath = path.join(currentPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectJavaScriptFiles(absolutePath)));
      continue;
    }

    if (entry.isFile() && /\.(?:js|mjs)$/.test(entry.name)) {
      files.push(absolutePath);
    }
  }

  return files;
}

const files = [];
for (const dir of targetDirs) {
  const absoluteDir = path.join(rootDir, dir);
  try {
    await fs.access(absoluteDir);
    files.push(...(await collectJavaScriptFiles(absoluteDir)));
  } catch {
    continue;
  }
}

for (const file of files) {
  await execFileAsync(process.execPath, ['--check', file], { cwd: rootDir });
}

process.stdout.write(`Lint check completed: ${files.length} JavaScript files passed node --check.\n`);
