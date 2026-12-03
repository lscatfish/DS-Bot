# 本 fork 的改动

本仓库是 [Fei-Craft/DS-Bot](https://github.com/Fei-Craft/DS-Bot) 的 fork，在这里独立维护。这个文件夹说明我们相对上游改了什么：每项差异一篇短文，写实际行为、相对上游的不同和为什么需要。

- 上游远端：`upstream`（Fei-Craft/DS-Bot）；我们自己的远端：`origin`（lscatfish/DS-Bot）。
- 当前基线：上游 v0.4.6（`5af851bb6`）。当前版本：`0.4.6-fork.2`。对应的 DSH 版本：0.2.2-rc.5。
- 更早的版本依次基于上游 v0.4.2（`4a31316b`）和 v0.4.3（`5a9dc8d3`）。

## 与上游的不同

| 差异 | 一句话说明 |
|---|---|
| [手动换段与压缩](manual-session-switch.md) | 详情面板「上下文」一栏：「新会话」「空白会话」「立即压缩」，换不换段由用户决定 |
| [群里换段](group-session-switch.md) | 成员行上的「新会话」和「全部开新会话」，带交接或空白 |
| [技能不重复加载](skill-once.md) | 提示词里加一条：已经加载过的技能不再调 `skill` |
| [后台命令跨段跟随](jobs-follow-the-chat.md) | 换段后旧段的后台命令不被杀，新段里能读、能停 |
| [上下文占用条](context-meter.md) | Bot 聊天输入框下面显示 DSH 自己的上下文占用条 |
| [不按工作目录排队](no-folder-lock.md) | 去掉“同一个文件夹同时只跑一个会写它的工作”的锁 |

上游 0.4.5 取消了每个 Bot 的后台任务（`task_*` 工具）和前台转后台，本 fork 采用上游的做法，升级后旧任务记录只读归档。

上游在 `docs/vision.md` 第 1 条和 `docs/plans/2026-10-09-context-and-memory.md` 里写明“不提供手动新会话入口”，并在 v0.3.10 删除了相关界面和接口（上游 PR #2039、#2042；同类请求 Issue #2040 被以 won't do 关闭）。本 fork 有意恢复并扩展了这部分，上游文档保持原样，没有改。

## 分支

| 分支 | 内容 | 规矩 |
|---|---|---|
| `main` | 和上游的 `main` 完全相同 | 只用来跟上上游，不在这里提交 |
| `fork` | 上游的 `main` 加上我们的改动（也是 GitHub 上的默认分支） | 所有改动都在这里；功能分支从它分出来，做完合回来 |
| `feat/*`、`fix/*` | 从 `fork` 分出来的单个功能 | 合回 `fork` 后删除 |

## 同步上游

1. `git fetch upstream`，把 `main` 快进到 `upstream/main`（两个应该永远没有分叉，所以总是快进）。
2. 切到 `fork`，`git merge main`。
3. 解冲突，跑下面的验证，按“安装和更新”里的约定改版本号，发一个新的 Release。

上游的开发分支是 `dev`，发版时才合进 `main`。只跟 `main`：那上面都是发过版的代码，和 Release 标签对得上。

最容易冲突的几处（各篇短文里有各自的入口）：

- `ds-bot/client.js` 是生成物。冲突时取上游的版本，然后在 `ds-bot/` 运行 `npm run build` 重新生成。
- 语言文件（`ds-bot/src/client/locales/` 下的 `zh.js`、`ja.js`、`ko.js`、`es.js`、`fr.js`、`de.js`）：冲突时两边都保留，`test/i18n.test.js` 会指出缺哪个。
- 上游会搬家。遇到“上游那边是空的、我们这边一大块”的冲突，多半是上游把文件挪了位置：取上游的版本，再到新位置把我们的加回去。
- `ds-bot/package.json` 和 `package-lock.json` 的 `version`：写成新的 fork 版本号。

## 验证

在 `ds-bot/` 下运行：

```sh
npm run build && node scripts/build-client.mjs --check
npm run test:windows   # Windows；其他系统用 npm test
npm run lint
```

整套测试有 430 多个文件，全跑一遍要很久。平时只跑和改动相关的文件，一个文件一个进程、带超时地跑；合并上游之后至少跑 `manual-parts`、`member-status`、`jobs`、`bot-call-return`、`parallel-parts`、`right-panel`、`steer`、`i18n`、`styles`、`phone`、`diagnostics`。

## 安装和更新

- 安装：`github:lscatfish/DS-Bot#v0.4.6-fork.2&path:/ds-bot`。在 DSH Desktop 的 Settings → Plugins → Add 里填这一个地址；或用 `dsh plugin --profile <profile> add <同样的地址>`。卸载和重装只动 profile 里的插件包，不动 `~/.dsh/bot/` 和 `~/.dsh/sessions/` 里的数据。
- `#` 后面要用版本标签，不要用分支名。DS Bot 的更新检查只认版本号形式的引用，用分支名装上后永远不会检查更新。
- 版本号的约定：`<上游版本>-fork.N`。写在 `ds-bot/package.json` 的 `version` 和 `package-lock.json` 的两处，Release 的标签同名（前面加 `v`），并且不勾选 pre-release（GitHub 的 `releases/latest` 不返回预发布）。这样应用内的更新提示在 fork 自己的版本之间能用。合并上游的新版本之后，`N` 重新从 1 数。
- 应用内的更新提示只认安装来源：从我们自己的仓库装的，查的是我们仓库的 Release，上游发新版不会覆盖。要同步上游的新功能，走上面“同步上游”的路子，再发一个新的 Release。
- 开发时用本地目录链接（`link:<路径>/ds-bot`），改完重启 DSH 生效；这种方式永远不会提示更新。
