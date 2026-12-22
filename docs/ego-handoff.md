# Ego Lite 原页交接验证

适用于 [#25](https://github.com/zerone-agents/opencli-backend-ego/issues/25)。验证对象是 [ego-opencli Skill](../skills/ego-opencli/SKILL.md) 的原生 Ego CLI 路径。OpenCLI Adapter 不接管用户标签页。

## 准备

在 macOS 上运行 `ego-browser --version` 和 `ego-browser skill`，记录版本。准备一个无私人内容的独立 Space，放入本地草稿页和一个无关的对照页。草稿页可用下面的 HTML，在本机回环地址提供服务。页面只在内存里记录测试基线。

```html
<!doctype html>
<meta charset="utf-8">
<title>交接测试</title>
<style>body { padding-top: 100px }</style>
<button id="prepare">准备草稿</button>
<textarea id="draft" rows="5"></textarea>
<div style="height:150vh"></div>
<script>
const field = document.querySelector('#draft')
document.querySelector('#prepare').onclick = () => {
  field.value = '未提交草稿：等待接手。'
  field.focus()
  field.setSelectionRange(6, 10)
  scrollTo(0, 70)
  window.baseline = { time: performance.timeOrigin, y: scrollY,
    start: field.selectionStart, end: field.selectionEnd }
}
</script>
```

## 人工验收

1. 用户选中草稿页，点击准备按钮，保持选区，向 Agent 明确交付指定 Space。重复名称或找不到目标时应停止。用户明确限定单页时只在该页操作。不得自动新建同名 Space。
2. 只输出本地检查得到的布尔值、计数和归属状态。过滤 CLI 两个输出流的末行和错误原文。用本机 `listTaskSpaces()` 匹配唯一目标，按 ID 执行 `claimTaskSpace`，立即取 `userPage()`。当用户指定当前页时，故意选错活动页应停止并归还，不搜索其他页。
3. 核对文档时间起点、目标 ID、未提交文字、滚动位置与选区。仅当全部符合预期且仍有控制时，用 `page.keyboard.insertText('已接手')` 替换选中文字，验证只有目标文字变化。选区变化时必须暂停。
4. 临时交还用 `handOff()`，等待用户明确交还再用 `takeOverTaskSpace(id)`，核对新的活动页。最终用 `finish({keep:"all"})`，确认用户能继续编辑，其他标签保留。
5. 单独验证用户主动收回。让 Agent 等待，用户从浏览器收回并续写。只检查归属，一旦失去控制便停止，不向旧页面发送探测动作。用离线测试检查旧引用失效，避免用真人页面试写。

## 同一 Space 内的多页任务

在自建 Space 中另开参考页（正文为 25）和无关对照页。以草稿页为活动页，准备选区。要求根据参考页续写。用 `task.tabs()` 在本地按已知参考页地址匹配唯一目标，只读取参考页正文。通过原标签引用回到草稿，先核对目标 ID、文档、选区和滚动位置，再输入“参考25”。确认仅选中文字被替换、对照页仍在。不输出其他标签信息，也不进入其他 Space。记录返回时与输入后的滚动位置，浏览器可能为显示光标自动滚动。

## 超时与断连

只在自建的一次性 Space 中运行。等待一个不存在的元素，设定短超时。在另一次测试中，让独立 CLI 子进程连接测试页并发出就绪信号，然后只终止该子进程。分别从新进程检查原 Space 归属，禁止自动重放可能已执行的动作。自建页使用 `finish({keep:[]})` 清理，用户交付的 Space 保留所有页面。

## 原生边界

[接管接口](https://github.com/citrolabs/ego-lite/blob/2240a0a7920fd185bbd79394d5c7a804c9892349/package/ego-browser/src/helpers.ts#L469-L498) 接受 Space 名称或 ID。[活动页捕获](https://github.com/citrolabs/ego-lite/blob/2240a0a7920fd185bbd79394d5c7a804c9892349/package/ego-browser/src/page-model.ts#L1309-L1353) 发生在 Space 接管之后。[默认状态输出](https://github.com/citrolabs/ego-lite/blob/2240a0a7920fd185bbd79394d5c7a804c9892349/package/ego-browser/src/round-status.ts#L198-L206) 可能含其他页标题。

Space 是本次交接范围，单标签权限隔离不作为验收条件。用户收回后必须停止后续操作，已派发动作无法撤销。正常 CLI 进程结束后可以跨轮继续任务。异常退出后的自动归还列为 P3 非阻塞观察项，仍需按归属确认和人工恢复流程处理。

## 本轮证据

macOS、Ego Lite 0.6.5.39、内置 Node 26.13.0，原生指南 2.3.1。公开 SDK 源码取自 `citrolabs/ego-lite@2240a0a`，构建的指南与本机一致。离线测试和本机实测分别记录。

| 场景 | 观察结果 |
|---|---|
| 真人交付 | 用户在专用 Space 选中目标页。接管时 `userPage()` 的来源为 `unknown`。预设选区 6–10 与滚动位置 70 匹配。原生键盘直接替换选中文字，文档与目标 ID 未变。 |
| 活动页不符 | 之前一轮接管得到浏览器内部页，原地停止并保留全部页面归还，关闭数为 0。 |
| 超时与异常断连 | 自建测试页等待不存在的元素 250 ms 超时。独立 CLI 进程连上该页后被强制终止。两种情况下 Space 仍归 Agent 所有。新进程核对页面身份与草稿后清理自建 Space。 |
| 旧引用 | 上游 `helpers`、`page-model`、`native-gate`、`round-status` 四组离线测试共 327 项通过。另用上游测试夹具模拟用户页，归还前键盘输入成功，归还后使用同一引用输入被拒，底层输入总次数仍为 1，原页仍在。 |
| 真人主动撤回 | 用户从浏览器收回控制。只读等待脚本观察到 `agentDelegatedToUser` 后退出，没有重取控制或再操作页面。用户确认可在原页续写。没有在撤回后向真人页面试发旧键盘输入。 |
| 自建 Space 多页复测 | 从草稿定位同一 Space 的参考页，读回 25 后返回原稿，文档、选区、滚动基线均匹配。输入结果符合预期，对照页仍在，测试后已清理。初版布局在输入后触发浏览器滚动，增加顶部留白后复测通过。跨轮延迟句柄可能没有目标 ID，须用当前标签元数据核对。 |
