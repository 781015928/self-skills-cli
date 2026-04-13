# self-skills-cli

`self-skills-cli` 是一个面向 `Codex` 和 `Claude` 技能目录的备份管理 CLI。
它不会把当前源码仓库当成 Skills 仓库，而是在用户目录下创建并管理一个专门的 Skills 备份 Git 仓库，然后负责：

- 将远端备份仓库中的技能同步到本机 `Codex` 或 `Claude`
- 将本机 `Codex` 或 `Claude` 技能同步回远端备份仓库
- 用 Git 管理 Skills 备份仓库的 `init`、`pull`、`push`、`publish`

包格式说明：

- CLI 项目
- ESM-only
- Node.js `>=20`
- 默认命令名：`self-skills`
- 默认交互方式：菜单式引导，不要求进入 CLI 后再手敲子命令

如果你在首次发布前要确认 npm 包名是否可用，请手工检查：

```bash
npm view self-skills-cli name
```

不要在未确认包名可用前假设它一定能发布成功。

## 安装方式

全局安装后直接使用 `self-skills` 命令：

```bash
npm install -g self-skills-cli
```

```bash
pnpm add -g self-skills-cli
```

```bash
yarn global add self-skills-cli
```

如果你只想临时在本地源码目录里运行，也可以：

```bash
npm install
npm start
```

## 使用方式

### 最小可运行示例

1. 直接启动交互式引导：

```bash
self-skills
```

2. 在菜单中选择“初始化 / 配置备份仓库”，绑定一个 Skills 备份 Git 仓库。
仓库地址必填，分支可留空，默认 `main`。
如果输入的是 `http/https` 地址，程序会自动转换成 SSH 地址：

```bash
self-skills init git@github.com:your-name/skills-backup.git main
```

3. 在菜单中选择同步方向和同步方式，或直接使用子命令执行远端感知同步：

```bash
self-skills remote-sync codex all
self-skills platform-sync codex all
```

4. 查看备份仓库状态：

```bash
self-skills repo
self-skills list repo
self-skills git status
```

5. 将备份推送到 Git 远端：

```bash
self-skills publish origin main
```

### 初始化规则

第一次使用前必须先设置 Skills Git 仓库。
仓库地址不能为空，否则除了 `help` 和引导式初始化本身之外，其它功能都不可用。

推荐的正式初始化方式：

```bash
self-skills init git@github.com:your-name/skills-backup.git main
```

也可以直接传 `https` 地址，例如：

```bash
self-skills init https://github.com/your-name/skills-backup main
```

它会被自动规范成：

```bash
git@github.com:your-name/skills-backup.git
```

### 主要 CLI 用法

查看帮助：

```bash
self-skills help
```

交互式终端：

```bash
self-skills
```

启动后会进入编号菜单，例如：

```text
1. 初始化 / 配置备份仓库
2. 查看当前状态
3. 查看技能列表
4. 将远端仓库同步到 CodeX
5. 将远端仓库同步到 Claude
6. 将 CodeX 同步到远端仓库
7. 将 Claude 同步到远端仓库
8. 查看备份仓库 Git 状态
9. 拉取备份仓库 Git 更新
10. 发布备份仓库到远端
0. 退出
```

也就是说，默认用法是“菜单引导式操作”。
只有在你需要脚本化或自动化时，才建议直接使用下面这些子命令。

### 同步方式

无论是“远端仓库 -> CodeX / Claude”，还是“CodeX / Claude -> 远端仓库”，都支持三种方式：

1. 只同步双方都存在的技能
2. 同步全部技能
3. 按编号选择指定技能

说明：

- 远端 -> 本机平台：会先检查并拉取远端备份仓库，再执行同步
- 本机平台 -> 远端：会先尝试拉取远端已有分支，再导入本机技能并自动推送
- `cloud` 是 `claude` 的命令别名

查看当前配置和备份仓库位置：

```bash
self-skills repo
self-skills status
```

注意：这两个命令也要求你已经完成首次仓库配置。

列出备份仓库、本机 Codex、本机 Claude 中的技能：

```bash
self-skills list repo
self-skills list codex
self-skills list claude
self-skills list all
```

从远端仓库同步到本机平台：

```bash
self-skills remote-sync codex existing
self-skills remote-sync codex all
self-skills remote-sync claude selected some-skill
```

从本机平台同步到远端仓库：

```bash
self-skills platform-sync codex existing
self-skills platform-sync codex all
self-skills platform-sync cloud selected some-skill
```

如果你仍然需要低层命令，也可以直接使用：

```bash
self-skills import codex --all
self-skills sync claude --all
```

但推荐优先使用 `remote-sync` / `platform-sync`，因为它们会自动处理远端仓库的 `pull` / `push` 流程。

管理备份 Git 仓库：

```bash
self-skills git status
self-skills git pull origin main
self-skills git push origin main
self-skills publish origin main
```

### 最小程序化示例

这个包同时暴露了最小 ESM API，可用于读取配置或嵌入你自己的脚本：

```js
import { BackupManager } from 'self-skills-cli';

const manager = await BackupManager.load();
console.log(manager.describe());
```

当前导出的真实 API 只有这些：

- `BackupManager`
- `RepositorySkill`
- `SkillRepository`
- `SyncService`
- `GitService`

## 配置说明

这个项目默认不自动读取 `.env` 文件。
如果你想通过环境变量覆盖默认路径，请在 shell 中导出，或参考仓库里的 [.env.example](./.env.example)。

### 环境变量

| 变量名 | 用途 | 默认值 | 示例 |
| --- | --- | --- | --- |
| `SELF_SKILLS_HOME` | 备份管理目录根路径 | `~/.self-skills-cli` | `SELF_SKILLS_HOME=~/work/self-skills-home` |
| `CODEX_SKILLS_DIR` | 本机 Codex 技能目录 | `~/.codex/skills` | `CODEX_SKILLS_DIR=~/.codex/skills` |
| `CLAUDE_SKILLS_DIR` | 本机 Claude 技能目录 | `~/.claude/skills` | `CLAUDE_SKILLS_DIR=~/.claude/skills` |

### 默认目录结构

```text
~/.self-skills-cli/
  config.json
  repos/
    skills-backup/
      .git/
      .self-skills-backup.json
      skills/
```

说明：

- `config.json` 保存备份仓库路径、远程地址、分支和平台路径
- `repos/skills-backup` 是实际的 Skills 备份 Git 仓库
- `skills/` 存放导入后的 Skills 内容

## 开发说明

### 本地安装

```bash
npm install
```

### 本地运行

交互式运行：

```bash
npm start
```

监听模式：

```bash
npm run dev
```

### 构建命令

这个包是 source-published ESM CLI，没有 `dist/` 产物目录。
`build` 的职责是检查发布入口是否存在并确保 CLI 文件可执行：

```bash
npm run build
```

### 测试命令

```bash
npm test
```

### 其它校验命令

```bash
npm run lint
npm run typecheck
npm run pack:check
npm run release:check
```

说明：

- `lint` 使用 `node --check` 校验源码语法
- `typecheck` 会明确报告当前项目没有 TypeScript 源文件
- `pack:check` 会执行 `npm pack --dry-run --json`，并检查最终发布内容
- `release:check` 会串起发布前的全部必要校验

## 发布说明

### 发布前本地检查

建议按这个顺序执行：

```bash
npm install
npm run release:check
```

如果你只想看 npm 最终会打包哪些文件：

```bash
npm pack --dry-run
```

### 正式发布到 npm

1. 登录 npm：

```bash
npm login
```

2. 运行发布前校验：

```bash
npm run release:check
```

3. 发布：

```bash
npm publish
```

如果你把包名改成 scoped 包，例如 `@your-scope/self-skills-cli`，首次发布需要：

```bash
npm publish --access public
```

### GitHub Actions 自动发布

仓库内置发布工作流 [publish.yml](./.github/workflows/publish.yml)，采用 npm trusted publishing 方案：

- 触发方式：`workflow_dispatch` 或 GitHub Release `published`
- 权限：`id-token: write`
- 不写死长期 npm token

工作流会执行：

1. `npm install`
2. `npm run release:check`
3. `npm publish`

如果你要启用 trusted publishing，需要先在 npm 平台把这个 GitHub 仓库绑定为可信发布者。

建议在 npm 后台按下面的信息建立绑定：

- package name: 你最终实际发布的包名
- GitHub repository: `781015928/self-skills-cli`
- workflow file: `.github/workflows/publish.yml`
- GitHub Actions environment: `npm-publish`
- environment: 不需要额外 npm token

## License

本项目使用 [MIT License](./LICENSE)。
