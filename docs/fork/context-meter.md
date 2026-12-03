# 上下文占用条

## 相对上游的不同

DSH 原生界面在输入框下面有一个上下文占用条（小圆圈加百分比，点开有系统的、工具的、消息的拆分）。上游的 DS Bot 把这一行整行藏掉了，只在 Bot 详情的运行统计里显示一个“Context N%”，看不到具体用量。本 fork 把它显示回来。

## 实际行为

Bot 聊天输入框下面直接显示 DSH 自己的上下文占用条，和原生界面一致：悬停或点开看已用 token、窗口大小和拆分。群聊界面不是 DSH 的对话界面，没有这个条。

## 为什么需要

只有一个百分比看不出具体用量；有了拆分，能看出是系统的、工具的还是消息的内容占了上下文。

## 合并上游时

样式在 `ds-bot/src/client/styles-dsh.js` 的 `DSH_CONVERSATION_CSS`：不能有单独的 `[data-composer-dock]{display:none!important}`，`[data-composer-dock]:has(.bt-btw)` 这条也不能带 `display:flex!important`。上游若重新加了藏起来的规则，要按我们的意图删掉。
