#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const rootDir = process.cwd();
const packageJsonPath = path.join(rootDir, 'package.json');
const packageJson = JSON.parse(await fs.readFile(packageJsonPath, 'utf8'));

const requiredFiles = [
  packageJson.main,
  packageJson.bin?.['self-skills'],
  packageJson.exports?.['.']
].filter(Boolean);

for (const relativePath of requiredFiles) {
  const absolutePath = path.join(rootDir, relativePath);
  await fs.access(absolutePath);
}

await fs.chmod(path.join(rootDir, packageJson.bin['self-skills']), 0o755);

process.stdout.write(
  'Build check completed: source-published ESM package entrypoints are present and executable.\n'
);
