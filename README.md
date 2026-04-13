# Self Skills Terminal

一个零依赖的本地技能仓库终端，支持：

- 将当前仓库中的技能同步到 `CodeX` 和 `Claude`
- 从 `CodeX` 或 `Claude` 把技能更新回当前仓库
- 通过仓库标识和技能类判断技能是否属于当前仓库
- 交互式命令终端
- 直接命令模式
- Git 初始化、状态查看、拉取、发布
- GitHub Actions CI

## 目录

```text
skills/              当前仓库管理的技能
src/                 CLI 与同步逻辑
test/                Node 内置测试
.self-skills-repo.json
```

## 使用

```bash
npm start
node src/cli.js help
node src/cli.js list repo
node src/cli.js sync codex --all
node src/cli.js import claude
node src/cli.js git init git@github.com:you/self-skills.git main
node src/cli.js git push origin main "Publish skills"
```

## 推送到 GitHub

如果你要推到 `git@github.com:781015928/self-skills-cli.git`，先初始化本地仓库：

```bash
node src/cli.js git init git@github.com:781015928/self-skills-cli.git main
```

然后检查状态并发布：

```bash
node src/cli.js git status
node src/cli.js publish origin main
```

如果出现 `Permission denied (publickey)`，说明当前机器的 SSH 公钥还没有加到 GitHub 账号。
这时需要把 `~/.ssh/id_rsa.pub` 添加到 GitHub SSH Keys，再重新执行 `publish`。

## CI

仓库内置 GitHub Actions 工作流 [ci.yml](/Users/mac/code/self-skills/.github/workflows/ci.yml)，会在 `push` 和 `pull_request` 时运行：

- `npm run ci`
- `node src/cli.js repo`
- `node src/cli.js list repo`

## 交互式命令

```text
help
repo
list repo
list codex
list claude
sync codex
sync claude
sync all
import codex
import claude
git status
git init <remote-url> [branch]
git pull [remote] [branch]
git push [remote] [branch] [commit-message]
publish [remote] [branch] [commit-message]
exit
```

## 技能归属

本仓库通过两个层面识别“属于当前仓库”的技能：

1. 根目录标识文件 `.self-skills-repo.json`
2. 代码中的 `RepositorySkill` 类

当技能位于本仓库 `skills/` 目录下，或其 `skill.json` 的 `repositoryId` 匹配当前仓库 `repoId` 时，会被视为当前仓库管理的技能。
