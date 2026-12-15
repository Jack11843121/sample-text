# sample-text（智能文本）差距分析 — 对标 Sublime Text / VS Code

> 版本基线：v0.3.11 · 已注册命令 156 个 · 功能模块 11 个（ai/bookmarks/completions/diagnostics/gitGutter/markdown/prompt/rename/resources/themes/vim）
> 更新时间：2026-12

## 0. 结论速览

sample-text 已经是一个「功能相当全」的编辑器：Sublime Text 的**高频编辑与交互能力基本齐了**。现在的差距不在「缺功能的数量」，而在**第二层深度能力**——尤其是三块：

1. **真实代码智能（LSP/IntelliSense）**：goto definition / rename / 类型补全 / 多语言诊断，目前是「启发式 + Monaco 词法」级别，没有真 LSP。
2. **集成终端**：完全没有。
3. **Git 深度操作**：只有 gutter 展示 + status，没有内联 diff / 暂存 / 提交 / 分支。

外加几个「Sublime 老用户会立刻发现」的小缺口：片段 tab stop、拼写检查多语言、最近文件列表。

---

## 1. 已有能力一览（对照 Sublime 覆盖率很高）

**编辑核心**：多光标（逐个/上下加/矩形列选）、扩选（词/标签/作用域/整行）、大小写转换、排序/去重/反序、移动行、复制/删除行、缩进（转空格/tab）、注释（行/块/hash）、换行折叠、转置、软撤销……

**导航**：Goto Anything（文件/符号/行号，`:` `@` `#` 操作符）、命令面板（模糊）、定义跳转、Peek、编辑点历史、导航历史（Ctrl+-/→）、书签、最近关闭重开……

**界面**：分屏（1/2/3 列 + 2 行）、多标签（拖拽/Pin/双击改名/批量关闭）、目录树（新建/重命名/删除 + VS Code 风格图标）、Minimap、折叠、状态栏、面包屑、大纲面板、Sticky Scroll、括号对参考线+着色、深浅主题、配色切换……

**工程**：多目录项目、`.sublime-project` 打开/保存、构建系统 + 报错跳转、Git 全局状态 + 行级 diff gutter……

**配置与扩展**：分层设置（Default→User→项目）、自定义键位（二段和弦）、XML 片段、宏录制/运行/保存、Vim 模式、插件 API（plugin.js 注册命令/订阅事件）、包系统（channel / git / zip 安装 / 移除）、会话记忆（记住上次打开的文件夹+文件）……

**AI（独有优势）**：选中改写/翻译/解释/总结/修复、内联补全（ghost text）、AI 聊天面板（多轮+上下文）、思考过程展示+动效、可视化设置面板、多模型（OpenAI 兼容/Ollama）、Markdown 阅读模式（含本地图片预览）、文件关联（mac/win 系统「打开方式」）……

---

## 2. 对标 Sublime Text 的剩余差距

| # | 差距 | 现状 | 难度 | 价值 |
|---|------|------|------|------|
| 1 | **片段 tab stop / 占位符**（`$1`、`${1:default}`、`$0`）| 无，片段只有纯文本插入 | 低 | 高 |
| 2 | **拼写检查多语言/自定义词典** | 仅英文（Chromium 原生 en-US），不可配语言、无 hunspell | 中 | 中 |
| 3 | **真实 goto definition / 符号索引** | 启发式文字匹配，无语言感知、跨文件跳不准 | 高 | 高 |
| 4 | **Recent Files 最近文件列表** | 仅能重开「上一个」，无列表 | 低 | 中 |
| 5 | **包系统默认可选仓库** | 有 channel/git/zip，但无内置推荐目录、无依赖解析 | 中 | 中 |
| 6 | **语法专属设置 UI** | 只能「打开即建 syntax-<lang>.json 文件」，无面板 | 低 | 低 |
| 7 | **Python 插件 API** | 用 plugin.js 替代（不追求 1:1）| — | — |

> 说明：Sublime 的 Python 插件生态是它独特壁垒；sample-text 用受限于沙箱的 plugin.js，是**有意取舍**，不列为必须补的差距。

---

## 3. 对标 VS Code 的剩余差距（真正的「深度」差距）

| # | 差距 | 现状 | 难度 | 价值 |
|---|------|------|------|------|
| 1 | **真实 IntelliSense / LSP**（类型补全、精确 goto def/rename/find refs、多语言诊断+快速修复）| 无 LSP 客户端，仅 Monaco 词法/词库补全 + JSON 诊断 | 高 | ★最高 |
| 2 | **集成终端** | 无 | 高 | 高 |
| 3 | **Git 深度操作**（内联 diff、暂存/提交、分支切换、历史）| 仅 gutter + status | 高 | 高 |
| 4 | **Tasks / 多任务构建** | 仅 build system 单任务 | 中 | 中 |
| 5 | **Emmet** | 无 | 中 | 中 |
| 6 | **设置的搜索 UI** | 无（有设置面板，不可搜索）| 中 | 中 |
| 7 | **键位可视化编辑器** | 无（只能改 JSON）| 中 | 中 |
| 8 | **拖拽分屏 / 标签拖到新组** | 手动布局，无拖拽 | 中 | 低 |
| 9 | **Debug 调试器** | 无 | 高 | 低（编辑器可暂不做）|

---

## 4. 通用文本处理差距

| 项 | 现状 |
|----|------|
| 编码检测/转换（GBK / Shift-JIS / GB18030…）| 部分（有 Encoding 类型，无启发式检测）|
| 大文件性能 | Monaco 表现可接受 |
| 正则替换 + 分组预览 | 有 |
| 打印 / 导出 PDF | 无（低频）|
| 多语言拼写 | 无（仅英文）|

---

## 5. 建议优先级路线

**P0（高价值 + 相对可控，先做）**
1. **LSP 客户端**：先接 Monaco 自带 TS/JS/JSON worker（零额外依赖，立刻拿到类型补全 + 精确 goto def + 诊断），再抽象通用 LSP（stdio）接 Python/Go/Rust 等。这是对「真实 IDE 能力」提升最大的一步。
2. **片段 tab stop**：补 `$1/$2/${1:default}/$0` 解析 + Tab 跳位，Sublime 老用户最直观的体感提升。

**P1（做强体验）**
3. 键位可视化编辑器（Preferences→Key Bindings 页面）。
4. Git 内联 diff + 暂存/提交（只读 diff 先行，commit 其次）。
5. Emmet。

**P2（补齐细节）**
6. 拼写多语言 + 自定义词典。
7. Recent Files 列表。
8. 语法专属设置面板。
9. 编码自动检测。

**按产品定位的建议取舍**：如果「智能文本」主打「文本 + AI」，那 **LSP 和集成终端可以排在 AI 增强之后**（AI 已有、且是差异化优势）；如果要对标「Sublime/VS Code 的码字体验」，则 **P0 的 LSP + 片段**优先做。

---

> 关联文档：`docs/01-sublime-feature-research.md`（Sublime 全功能清单）、`docs/06-vscode-gap.md`（VS Code 差距，早期版本）、`docs/05-ai-plan-research.md`（AI 方案）。