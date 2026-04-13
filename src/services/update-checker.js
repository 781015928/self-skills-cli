import fs from 'node:fs/promises';

function parseSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version || '').trim());
  if (!match) {
    return null;
  }

  return match.slice(1).map(Number);
}

function compareSemver(left, right) {
  const leftParts = parseSemver(left);
  const rightParts = parseSemver(right);

  if (!leftParts || !rightParts) {
    return 0;
  }

  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] > rightParts[index]) {
      return 1;
    }

    if (leftParts[index] < rightParts[index]) {
      return -1;
    }
  }

  return 0;
}

async function readPackageMetadata() {
  const packageJson = JSON.parse(
    await fs.readFile(new URL('../../package.json', import.meta.url), 'utf8')
  );

  return {
    name: packageJson.name,
    version: packageJson.version
  };
}

export async function getUpdateNotice(options = {}) {
  if (process.env.SELF_SKILLS_DISABLE_UPDATE_CHECK === '1') {
    return null;
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return null;
  }

  const metadata = options.packageMetadata || (await readPackageMetadata());
  const timeoutMs = options.timeoutMs ?? 1200;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(
      `https://registry.npmjs.org/${encodeURIComponent(metadata.name).replace('%40', '@')}/latest`,
      {
        method: 'GET',
        signal: controller.signal,
        headers: {
          accept: 'application/json'
        }
      }
    );

    if (!response.ok) {
      return null;
    }

    const payload = await response.json();
    const latestVersion = payload.version;
    if (compareSemver(latestVersion, metadata.version) <= 0) {
      return null;
    }

    return [
      `发现新版本 ${latestVersion}，当前版本是 ${metadata.version}。`,
      `可执行更新命令: npm install -g ${metadata.name}@latest`
    ].join('\n');
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

export { compareSemver };
