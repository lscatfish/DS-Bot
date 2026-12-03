# 后台命令跨段跟随

## 相对上游的不同

上游换段时直接归档旧段，旧段里的后台命令跟着被杀。本 fork 让后台命令跟着 Bot 的会话走。

## 实际行为

- 换段时旧段还有 job 在跑，就先不归档这段；它自己不再调模型，只等 job。
- `job_list` 在新段里能看到这些 job；`job_output`（含 `wait` 阻塞等待、超时、截断）和 `job_kill` 在新段里也能用。做法是以 job 所属的那段的身份调用 DSH 自己的这三个工具，DS Bot 只做转发，等待、读取、截断都是 DSH 原生行为。
- job 结束后的完成通知转到新段，并带上输出（超过 32K 字节只带末尾，前面注明省略了多少字节）；这条通知照样叫醒新段一轮。
- 输出交到新段、job 都结束以后，才归档旧段。
- Bot 自己的聊天和群里 Bot 的会话都按这套走。
- 手动「新会话」在 Bot 有活时（含早先段里的 job）不放行；自动换段不受影响，到了该换时 job 不会再被杀。

范围与已知限制：

- DSH 重启后 job 就没了（DSH 原生如此），新段里读会提示 job 不存在。
- 子代理是另一套归属，这次没动。

## 为什么需要

Bot 把一条慢命令放到后台（`run_in_background`，或等够了自动转后台）后，命令变成 DSH 的后台 job，归启动它的那个 DSH 会话所有，别的会话读不了；Bot 的聊天一换段就是换 DSH 会话。原来的处理有两个毛病：换段时旧段被归档，还在跑的 job 跟着被杀；就算 job 刚好在归档前跑完，完成通知也会转到新段，但通知里只写“用 `job_output` 去读”，新段里读必然报 “job belongs to another session”，输出超过 2048 字节时（DSH 不把它塞进通知）Bot 就拿不到。

## 合并上游时

上游若重写了归档或 `forward`，按上面的意图重新接上：

- `ds-bot/src/host/parts.js`：`runSwitch` 和 `handOnHeld` 里归档旧段前判断 `runningJobs(...)`，有 job 就留着（`keepForJobs`）；`forward` 的第四个参数里的 `from` 要还在。
- `ds-bot/src/host/steer.js` 的 `jobToolsExecute` 和 `rt.withJobOutput` 是新增的独立部分，冲突时两边都留；`ds-bot/src/host/jobs.js` 通过 `ownerOf` 找 job 所属的那一段。
