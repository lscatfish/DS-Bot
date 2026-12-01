# 本 fork 的改动说明

本仓库是 [Fei-Craft/DS-Bot](https://github.com/Fei-Craft/DS-Bot) 的 fork，在这里独立维护。本文档说明我们相对上游改了什么、为什么改、涉及哪些文件，以及合并上游更新时该注意什么。

- 上游远端：`upstream`（Fei-Craft/DS-Bot）
- 我们自己的远端：`origin`（lscatfish/DS-Bot）

分支的分工：

| 分支 | 内容 | 规矩 |
|---|---|---|
| `main` | 和上游的 `main` 完全相同 | 只用来跟上上游，不在这里提交 |
| `fork` | 上游的 `main` 加上我们的改动（也是 GitHub 上的默认分支） | 所有改动都在这里；功能分支从它分出来，做完合回来 |
| `feat/*`、`fix/*` | 从 `fork` 分出来的单个功能 | 合回 `fork` 后删除 |

首个版本是 `v0.4.2-fork.1`，基于上游 `main` 的 v0.4.2（`4a31316b`）；`v0.4.3-fork.1` 起基于上游 v0.4.3（`5a9dc8d3`），当前是 `v0.4.3-fork.2`。对应的 DSH 版本：0.2.2-rc.5。

与上游设计文档的出入：上游在 `docs/vision.md` 第 1 条和 `docs/plans/2026-10-09-context-and-memory.md` 里写明“不提供手动新会话入口”，并在 v0.3.10 删除了相关界面和接口（上游 PR #2039、#2042；同类请求 Issue #2040 被以 won't do 关闭）。本 fork 有意恢复并扩展了这部分，上游文档保持原样，没有改。

## 功能一：换段和压缩由用户决定

背景：一个 Bot 的聊天由多个“段”组成，每段是一个 DSH Session。上游只在上下文超过检查线（默认窗口的 80%）后才由系统判断压缩还是换段，用户没有手动入口。

现在的行为，入口在每个 Bot 的详情面板「上下文」一栏：

| 操作 | Bot 空闲时 | Bot 忙时 |
|---|---|---|
| 新会话（New session） | 先让模型写一份交接说明（一次模型调用，通常十几秒），再换到新的一段，开头是说明加交接页（最近的消息、工具记录）；说明写不出来时照样换段，只带交接页 | 不执行，给两个选择：「转到后台并换新段」或「等它做完」 |
| 空白会话（Blank session） | 立刻换到新的一段，什么都不带 | 同上 |
| 立即压缩（Condense now） | 现在在当前段写检查点，留在当前段，调一次模型 | 按钮禁用 |

`fork.1` 的新会话和 v0.3.9 一样不调模型。`fork.2` 改成先写说明：没有说明的交接只有一堆消息，接手的 Bot 分不清哪些做完了、哪些卡着；自动换段带模型写的说明（目标、约束、进展、阻塞），内容完整得多。现在两者走同一条路。

规则：

- “忙”指有回合在跑、有子代理、有等你批的操作、有后台命令。这是 v0.3.9 的规则。
- 「转到后台并换新段」是现有的“将当前工作转到后台”再加一次换段：正在跑的活变成后台任务，之后照常向主聊天汇报，不会丢；新的一段是干净的。
- 旧段归档，往上翻仍然看得到。
- 一段开出来以后没有新消息进来，就不能再开（`fork.3` 起）。Bot 回的那句交接确认、压缩后的检查点、DS Bot 自己放进来的通知（群的开场白、目标帖、转后台的通知）都不算新消息；用户或其他 Bot 的消息、群里的一轮、定时提醒才算。宿主拒绝时返回 `bot/fresh`，界面提示“这段会话已经是新的”。
- 按钮会自己变灰（`fork.4` 起）：「新会话」「空白会话」在它所在那段已经是新的时候、成员行上的「新会话」在该成员在本群的会话已经是新的时候、「全部开新会话」在所有成员的本群会话都已经是新的时候，按钮置灰、不能点，鼠标悬停显示“这段会话已经是新的”。界面通过 `fresh-parts` 端点读这个判断，回合开始或结束时重新读一次；刚点完的一瞬间可能还没变灰，宿主仍然会拒绝。
- 群详情的成员行上有「新会话」按钮：该成员在这个群里空闲时，把它在这个群的会话换到新的一段（带交接）；按钮旁的 ▾ 里可以改开空白的一段（见功能七）。
- 没有恢复：会话列表、切回旧段、Bot 忙时开并行会话、“交给管家判断”。

为什么这样做：这是 v0.3.9 已有的行为（空闲时带交接换段），空白换段是 v0.3.9 之后在上游 dev 上加的；“立即压缩”是新增的。

## 功能三：技能不重复加载

背景：DSH 的 `skill` 工具要求“任务匹配某个技能就先加载”，加载过的正文留在上下文里，但工具不去重。实际使用里一个负责派工的 Bot 在群会话里调了 120 次 `skill`，留在上下文里的 39 次占 4.2 万 token，接近全部工具结果的一半；反复加载的是同几个派工、提交流程技能。

现在的行为：DS Bot 给每个 Bot 的系统提示词里多一条规则：本会话已经加载过的技能仍在上下文里，照做即可，不要再调 `skill`；只有检查点或交接说明把它替换掉了才重新加载。

这是提示词层面的约束，靠模型自觉，效果是大幅减少而不是归零。DSH 没有给插件提供拦截工具调用的接口，工具层去重只能顶替 DSH 的 `skill` 工具并重写它的技能目录，违反“不改 DSH”的规矩，没有做。项目自己的 `AGENTS.md` 里如果有“必须先调用某技能”的硬规定，建议在后面补上同一句。

## 功能四：群里一次给所有成员开新会话

背景：一个群的活干完以后，想让每个成员在这个群里的会话都换新的一段。原来只能在每个成员的行上逐个点。

现在的行为：群详情里成员列表的标题旁多了一个「全部开新会话」（New session for all）。点一下，给每个成员在本群的会话都换新的一段，带交接说明，和成员行上的按钮一样；它旁的 ▾ 里可以改开空白的一段（见功能七）。点完在列表上方写三行结果：

- 已为几个成员开新会话；
- 几个成员的会话本来就是新的，没有动（见功能一的最后一条规则，这些成员不会被重复开）；
- 哪几个成员没有换（例如还在这个群里干活）。

每个被换的成员各调一次模型写交接说明，成员多的群要等一会儿。

## 功能五：后台命令跟着 Bot 的会话走

背景：Bot 把一条慢命令放到后台（`run_in_background`，或等够了自动转后台）后，命令变成 DSH 的后台 job，归**启动它的那个 DSH 会话**所有，别的会话读不了。Bot 的聊天一换段就是换 DSH 会话。原来的处理有两个毛病：换段时旧段被归档，还在跑的 job 跟着被杀；就算 job 刚好在归档前跑完，完成通知也会转到新段，但通知里只写“用 `job_output` 去读”，新段里读必然报 “job belongs to another session”，输出超过 2048 字节时（DSH 不把它塞进通知）Bot 就拿不到。

现在的行为（`fork.4` 起）：

- 换段时旧段还有 job 在跑，就先不归档这段；它自己不再调模型，只等 job。
- `job_list` 在新段里能看到这些 job；`job_output`（含 `wait` 阻塞等待、超时、截断）和 `job_kill` 在新段里也能用。做法是以 job 所属的那段的身份调用 DSH 自己的这三个工具，等待、读取、截断都是 DSH 原生行为，DS Bot 只做转发。
- job 结束后的完成通知转到新段，并带上输出（超过 32K 字节只带末尾，前面注明省略了多少字节）；这条通知照样叫醒新段一轮。
- 输出交到新段、job 都结束以后，才归档旧段。
- Bot 自己的聊天、群里 Bot 的会话、`task_start` 的任务会话，三种都按这套走；停止一个任务时，它留在早先段里的 job 也一起停。
- 手动「新会话」仍然在 Bot 有活时（含早先段里的 job）提示“Bot 在忙”，不放行；自动换段不受影响，到了该换时 job 不会再被杀。

范围与已知限制：

- DSH 重启后 job 就没了（DSH 原生如此），新段里读会提示 job 不存在。
- 子代理是另一套归属，这次没动；`task_start` 的后台任务机制不变。

## 功能六：看得到当前会话用了多少上下文

背景：上游界面的上下文占用条（输入框下面那个小圆圈加百分比，点开有系统的、工具的、消息的拆分）DS Bot 原来整行藏掉了，只在 Bot 详情的运行统计里显示一个“Context N%”，看不到具体用量。

现在的行为（`fork.4` 起）：直接复用 DSH 自己的上下文占用条，显示在 Bot 聊天输入框下面，和原生界面一致：悬停/点开看已用 token / 窗口大小和拆分。群聊界面不是 DSH 的对话界面，没有这个条。

## 功能七：群里也能开空白会话

背景：Bot 自己的聊天里早就有「空白会话」，群里只能带交接换段（每个成员要调一次模型写说明，等十几秒）。一个群的活干完、上下文不需要带到下一轮时，只想清空。

现在的行为（`0.4.3-fork.1` 起）：

- 成员行上的「新会话」和标题旁的「全部开新会话」都变成“分裂按钮”：按钮本身还是原来的动作（带交接）；旁边的 ▾ 弹出菜单，里面是「带交接说明」和「空白会话」两项。
- 空白换段：立刻换到新的一段，什么都不带，也不调模型。该成员在这个群里要到下一轮才有内容。
- 规则和带交接的一样：成员在这个群里忙的时候不给开；会话已经是新的不开（按钮和 ▾ 一起置灰）；「全部」的结果三行照旧，只是第一行写“已为 N 个成员开空白会话”。
- 之所以用 ▾ 而不是并排两个按钮：详情栏最窄只有 320px，并排放两个完整按钮会把成员名挤没。

做成一个 ▾ 的代价是空白这一项要多点一下；带交接的常用路径没有变。

## 功能二：后台任务结束后可以续跑

背景：上游的后台任务是一次性的，结束（完成、停止、失败、被重启打断）之后就不能再发消息。任务被误停或断网打断后，它积累的上下文就够不着了。

现在的行为：

- 在任务阅读器里，已结束的任务也有输入框，发消息后任务在原来的会话里、带着原来的上下文接着跑，跑完再向主聊天汇报一次。
- Bot 自己的 `task_send` 工具同样可以给已结束的任务发“继续”。
- 两种情况不续：上一次的报告还没被主聊天读到；任务的会话已经在清理（被淘汰）。

## 功能八：Bot 之间的派工不排队

背景：上游 0.4.3 换了新的协调库，加了“同一个文件夹同时只跑一个会写它的工作”的锁；同时把 Bot 之间的每次派工都记成“写”模式，目录取接活 Bot 的工作目录，没有就用团队目录。于是一个目录里的派工只能一个一个来：前一个不停，后一个不启动，界面上看就是活派不出去、必须中止一个才能启动下一个。0.4.2 没有这把锁。

现在的行为（`0.4.3-fork.2` 起）：

- Bot 之间的派工（`delegate_work`、`send` 这类）记成 `isolated`，不占文件夹锁，同一个目录里的几个 Bot 同时干活。
- 锁只留给明确指定了工作目录的后台任务（`task_start` 那类）：同一个目录里的两个后台任务仍然不同时跑，这是上游原本的用意。
- `coordination-db.js` 里的锁本身没动，上游对它的测试照旧。

## 改了哪些文件

### 宿主侧（`ds-bot/src/host/`）

| 文件 | 改动 |
|---|---|
| `parts.js` | `startSwitch` 增加 `manual`、`blank` 两个选项；`moveOn` 里：`manual` 和自动换段一样让模型写交接笔记（原因换成“用户开了新会话”，写不出来时照样换段），`blank` 不写笔记、不生成交接页、不标记 `handoffPending`；`handoffPackage` 增加 `manual` 的原因文案；新增 `newPart(sessionId, { blank })` 和 `compactNow(sessionId)`，并挂到 `rt` 上；`newPart` 里用 `partHasArrived` 拒绝还没有新消息的一段（`bot/fresh`），判断用 `OPENING_ROLES` 排除 DS Bot 自己的开场消息。`fork.4` 起：`partHasArrived` 改成接收会话 id；新增 `rt.partIsFresh`（给按钮判灰）、`jobParts`/`keepForJobs`/`closeJobPart`/`adoptJobParts`/`rt.jobSettledIn`/`rt.jobPartsOf`/`rt.jobsOf`（换段时旧段还有 job 就不归档，等它结束并交完后才归档），`forward` 增加 `{ from }` 并给完成通知补输出，`runSwitch`/`handOnHeld` 里的归档改成“有 job 先留着”；`0.4.3-fork.1` 起 `newPart` 不再拒绝群成员的空白换段 |
| `steer.js` | `fork.4` 起：新增 `rt.withJobOutput`（把 DSH 完成通知里那段“用 job_output 读”换成真正的输出）和 `jobToolsExecute`（`job_output`/`job_kill`/`job_list` 以 job 所属那段的身份调用 DSH 自己的工具，跨段可用），并订阅 job 结算事件去收尾旧段 |
| `jobs.js` | `fork.4` 起：`job-list`/`job-read`/`job-kill` 通过 `ownerOf` 找 job 所属的那一段（当前段或早先留下的段），不再只认当前会话 |
| `channel.js` | `new-part` 端点增加 `manual: true` 模式（支持 `blank`、`roomId`，群成员也可以带 `blank`）；不带 `manual` 时仍是原来的溢出恢复；新增 `compact-now` 端点；`fork.4` 起新增 `fresh-parts` 端点（给按钮判灰，返回每个会话是不是已经是新的） |
| `bot-tasks.js` | 新增 `resumeTask(bot, task)`；`deliverToTask` 遇到已结束的任务先调用它再投递；`task_send` 工具不再拒绝已结束的任务；`fork.4` 起 `stopTask` 和任务回合结束的判断把早先段里的 job 也算上 |
| `handoffs.js` | `0.4.3-fork.2` 起：`createCall` 里 Bot 之间派工的 `workspaceMode` 默认从 `write` 改成 `isolated`（不占文件夹锁，见功能八） |
| `../shared/remote-endpoints.js` | `compact-now`、`fresh-parts` 加入 `TEAM_ENDPOINTS`（每个端点都必须归类，否则 `test/phone.test.js` 失败；没归类的端点在配对手机上会被拒绝） |

### 客户端（`ds-bot/src/client/`）

| 文件 | 改动 |
|---|---|
| `team-core/actions.js` | 新增 `startNewPart`、`condenseNow`；`fork.4` 起新增 `freshParts`。0.4.2 时这些写在 `team-actions.js` 里，上游 0.4.3 把动作搬到了 `team-core/actions.js`，`team-actions.js` 只剩一行转出 |
| `details-drawer.js` | 新增 `ContextRow`（「上下文」栏和三个按钮，忙时的两个选择）；成员列表的标题栏改用 `MembersHead`；`MemberRow` 里渲染 `NewMemberPart`；`fork.4` 起新增 `useFreshParts`，三个换段按钮在会话已经是新的时候置灰；`0.4.3-fork.1` 起群详情的判断还跟着群的段列表重读，空白换段不跑回合，靠它按钮才会变灰 |
| `member-status.js` | 新增 `NewMemberPart`（群成员行上的「新会话」）；新增 `MembersHead`（成员列表的标题栏：「全部开新会话」、停止全部、结果三行）和它用的 `startNewParts`、`newPartsResultLines`；`fork.4` 起两者都按 `fresh`/`isFresh` 置灰；`0.4.3-fork.1` 起两者都用 `SessionStart`（按钮加 ▾ 的分裂控件，▾ 的菜单 `SessionWaysMenu` 用 portal 挂到页面上，位置由 `useAnchoredMenu` 算），可以开空白的 |
| `styles-dsh.js`（0.4.2 时在 `styles.js`） | 去掉把输入框下面整行藏掉的 `[data-composer-dock]{display:none!important}`，`fork.4` 起让 DSH 自己的上下文占用条显示出来。上游 0.4.3 把 DSH 相关的样式搬到了 `styles-dsh.js` |
| `api.js` | `bot/fresh` 算作用户看得懂的拒绝，不记成客户端错误 |
| `bot-tasks.js` | `TaskReaderView` 增加输入框；`TASKS_CSS` 增加 `.bt-tread-reply` |
| `locales/zh.js`、`ja.js`、`ko.js`、`es.js`、`fr.js`、`de.js` | 各加 25 个词条（见下）。0.4.2 时简体词条在 `i18n.js` 里，上游 0.4.3 把它搬到了 `locales/zh.js` |
| `client.js` | 重新生成的产物，不要手改 |

新增的词条（每个语言文件都要有，`test/i18n.test.js` 会检查）：
`Context`、`Blank session`、`Condense now`、`A new part with a handoff note and the latest messages`、`A new part that starts empty`、`Write a checkpoint and stay in this part`、`The Bot is working; wait for it to finish or stop it first`、`The new session did not start; the Bot stays in its current one`、`This conversation cannot be condensed here`、`This Bot has no session in this group yet`、`Start a new session for {name} in this group`、`Started`、`{name} is working`、`Move to background and start anew`、`Wait`、`Continue this task…`、`This conversation is already new: nothing has arrived in it since it started`、`New session for all`、`Start a new session in this group for every member`、`New session started for {count} members`、`{count} members were already new`、`{names} kept their conversation`、`With a handoff note`、`Ways to start a new session`、`Blank session started for {count} members`。繁体中文由 `zh` 自动转换。词条必须写成 `t('...')` 里的字面量，测试用正则从源码里收集。

### 测试（`ds-bot/test/`）

| 文件 | 改动 |
|---|---|
| `manual-parts.test.js` | 新增：换段（模型写了说明、说明写不出来两种）、还没有新消息的一段不能再开、空白换段、忙时拒绝、群成员（带交接和空白两种）、立即压缩；`fork.4` 起补“早先段还有 job 时拒绝换段”和“判断会话是不是新的 / 会话的 job 合起来算” |
| `member-status.test.js` | 新增“全部开新会话”：每个成员都发起，在干活的和本来就是新的分别计数；`fork.4` 起补“全都会话都是新的时按钮置灰”；`0.4.3-fork.1` 起补成员行的分裂按钮、空白那一项，以及置灰时按钮和 ▾ 一起灰 |
| `jobs.test.js` | `fork.4` 起新增：`job-list`/`job-read`/`job-kill` 能读到会话早先段里的 job |
| `bot-tasks.test.js` | 新增“续跑已结束的任务”的用例 |
| `bot-call-return.test.js` | `0.4.3-fork.2` 起新增：同一个工作目录的两个 Bot，两次派工同时到达，第二个不等第一个结束 |
| `parallel-parts.test.js` | 改写两条：旧端点仍不存在；`new-part`、`compact-now` 把什么交给宿主（群成员的 `blank` 也在内） |
| `right-panel.test.js` | 改写一条：每个 Bot 都显示「上下文」栏，没有 Sessions 列表 |
| `bot-agent-preset.test.js`、`local-agents.test.js` | 删掉“`rt.newPart` 必须不存在”的过时断言 |
| `diagnostics.test.js` | 诊断报告里 DS Bot 版本号的正则放宽到带预发布后缀，接受 `0.4.3-fork.1` 这样的版本 |

## 合并上游更新时注意

同步上游三步：

1. `git fetch upstream`，把 `main` 快进到 `upstream/main`（两个应该永远没有分叉，所以总是快进）。
2. 切到 `fork`，`git merge main`。
3. 解冲突，跑下面的验证命令，按“安装和更新”里的约定改版本号，发一个新的 Release。

上游的开发分支是 `dev`，发版时才合进 `main`。只跟 `main`：那上面都是发过版的代码，和 Release 标签对得上。下面几处最容易冲突。

1. **`ds-bot/src/host/parts.js` 的 `moveOn`**：上游常改换段和交接的流程。合并后确认这三处还在：
   - 写交接笔记的条件里有 `!job.blank`（`manual` 要写笔记，条件里不能重新出现 `!job.manual`）；
   - `readLines` 对 `job.blank` 返回空；
   - 交付交接页的那段包在 `if (!job.blank)` 里，设置 `handoffPending` 的那段有 `!job.blank &&`。

   如果上游新增了“换段时一定要做的事”，想一下空白换段要不要做。`newPart` 里 `partHasArrived` 那段拒绝（还没有新消息的一段不再开）也要还在。
   - `fork.4` 的 job 跟随也在 `parts.js`：`runSwitch` 和 `handOnHeld` 里归档旧段前要判断 `runningJobs(...)`，有 job 就 `keepForJobs` 而不是 `archiveSession`；`forward` 的第四个参数 `{ from }` 和 `withJobOutput` 要还在；`adoptJobParts` 的开机调用在 `ctx.effect` 那段 `RESUME_DELAY_MS` 计时器里。上游若重写了归档或 `forward`，按这个意图重新接上。
   - `steer.js` 的 `jobToolsExecute`（`shadowShells` 里挂了第二个 `tools/execute` 监听）和 `rt.withJobOutput` 是新增的独立部分，冲突时两边都留。
2. **`ds-bot/src/host/prompt.js`**：`TEAM_RULES` 里我们加了一条“已加载的技能不重复加载”。上游也常改这份规则，冲突时两边都留，只确认这一条还在。
3. **`ds-bot/src/client/member-status.js`**：群详情成员列表的标题栏（人数、「全部开新会话」、停止全部）在我们加的 `MembersHead` 里，`details-drawer.js` 的 `GroupOverview` 不再自己画这一行。上游动了成员列表时注意这一点。
4. **`ds-bot/client.js`**：这是生成物。冲突时取上游的版本，然后在 `ds-bot/` 运行 `npm run build` 重新生成。
5. **输入框下面那一行的样式**：我们删掉了原来把整行藏掉的 `[data-composer-dock]{display:none!important}`（`fork.4` 起显示 DSH 的上下文占用条）。0.4.2 时它在 `styles.js`，上游 0.4.3 把 DSH 相关的样式搬到了 `styles-dsh.js` 的 `DSH_CONVERSATION_CSS` 里，现在要看的是那里：`[data-composer-dock]:has(.bt-btw)` 这条不能带 `display:flex!important`，上面也不能有单独的 `[data-composer-dock]{display:none!important}`。上游若重新加了藏起来的规则，要按我们的意图删掉。
6. **语言文件**（`locales/` 下的 `zh.js`、`ja.js`、`ko.js`、`es.js`、`fr.js`、`de.js`）：上游也会加词条。冲突时两边都保留；`test/i18n.test.js` 会指出缺哪个。0.4.2 时简体词条在 `i18n.js` 里，所以旧的合并记录里写的是“`i18n.js` 冲突”。
7. **`details-drawer.js`、`bot-tasks.js`、`member-status.js`**：上游界面改动频繁。我们的新增都是独立的组件或独立的一段，冲突时把两边都留下。
8. **上游会搬家**。0.4.3 就搬了两处：`team-actions.js` 的内容去了 `team-core/actions.js`（我们的 `startNewPart`、`condenseNow`、`freshParts` 要跟着搬过去），`i18n.js` 的词典去了 `locales/zh.js`（我们的简体词条要跟着搬）。遇到“上游那边是空的、我们这边一大块”的冲突，多半就是这种情况：取上游的版本，再到新位置把我们的加回去。
9. **上游可能再次删掉相关代码或测试**。合并后跑一遍和改动相关的测试（见下），看 `manual-parts.test.js`、`member-status.test.js` 和 `bot-tasks.test.js` 里新增的用例是否还通过。
10. **`ds-bot/package.json` 和 `package-lock.json` 的 `version`**。上游每次发版都会改这一行，我们也改了。冲突时按下面“安装和更新”里的约定，写成新的 fork 版本号。
11. **`test/phone.test.js` 会扫 `channel.js` 里的每个端点**，没在 `remote-endpoints.js` 里归类的就失败（`fork.4` 的 `fresh-parts` 就是这样漏掉的，到 `0.4.3-fork.1` 才补上）。以后加端点，两处一起改。
12. **`ds-bot/src/host/handoffs.js` 的 `createCall`**：`workspaceMode: workspaceMode ?? 'isolated'` 这一行要还在（见功能八）。上游若把派工的 `workspaceMode` 改回按目录推算 `write`，同一个目录里的派工又会排队；`bot-call-return.test.js` 里“share a working folder”那条会失败。

验证命令（在 `ds-bot/` 下运行）：

```sh
npm run build && node scripts/build-client.mjs --check
npm run test:windows   # Windows；其他系统用 npm test
npm run lint
```

整套测试有 380 多个文件，全跑一遍要很久。平时只跑和改动相关的文件，一个文件一个进程、带超时地跑；合并上游之后至少跑 `manual-parts`、`member-status`、`jobs`、`bot-tasks`、`parallel-parts`、`right-panel`、`steer`、`i18n`、`styles`、`phone`、`diagnostics` 这几个。

## 安装和更新

- 安装：`github:lscatfish/DS-Bot#v0.4.3-fork.2&path:/ds-bot`。在 DSH Desktop 的 Settings → Plugins → Add 里填这一个地址；或用 `dsh plugin --profile <profile> add <同样的地址>`。卸载和重装只动 profile 里的插件包，不动 `~/.dsh/bot/` 和 `~/.dsh/sessions/` 里的数据。
- `#` 后面要用版本标签，不要用分支名。DS Bot 的更新检查只认版本号形式的引用，用分支名装上后永远不会检查更新。
- 版本号的约定：`<上游版本>-fork.N`。写在 `ds-bot/package.json` 的 `version` 和 `package-lock.json` 的两处，Release 的标签同名（前面加 `v`），并且不勾选 pre-release（GitHub 的 `releases/latest` 不返回预发布）。这样应用内的更新提示在 fork 自己的版本之间能用：`0.4.2-fork.1` 到 `0.4.2-fork.2`，合并上游 0.4.3 之后是 `0.4.3-fork.1`。
- 应用内的更新提示只认安装来源：从我们自己的仓库装的，查的是我们仓库的 Release，上游发新版不会覆盖。要同步上游的新功能，走上面“合并上游更新”的路子，再发一个新的 Release。
- 开发时用本地目录链接（`link:<路径>/ds-bot`），改完重启 DSH 生效；这种方式永远不会提示更新。
