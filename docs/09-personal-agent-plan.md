# sample-text → 开源 Personal Agent（个人智能体）规划

> 目标：把「智能文本」从「编辑器 + AI 聊天」升级为「**本地优先、隐私可控、私有模型可自持的开源个人智能体**」——一个长在你电脑里的 AI，会读你、记你、替你干活，而不是只会聊天。
> 更新时间：2026-12 · 基线：v0.3.12（已有 AI 聊天/补全/设置、文件系统 IPC、设置存储、plugin.js 插件、Markdown 阅读）

---

## 0. 一句话愿景

> 让 sample-text 从一个「编辑器」变成一个「**Personal Agent**」：能**感知**（读你的文件/项目/剪贴板）、能**行动**（改文件、跑命令、搜索、执行多步任务）、能**记忆**（跨会话记住你与项目）、能**规划**（把目标拆成步骤自主执行）——全部跑在本机，模型可换（OpenAI 兼容 / Ollama / 国产），每一步对用户透明、可审批、可撤销。

---

## 1. Personal Agent 需要具备的 8 项核心能力

| # | 能力 | 内涵 | 对应现状 |
|---|------|------|---------|
| A | **Agent 循环** | ReAct：思考→调用工具→观察结果→再思考，直到目标达成或用户停止 | 现在只有单轮流式聊天 |
| B | **工具（Tools）** | 文件读写/多文件编辑、终端命令、项目搜索、git、网络、定时/通知、剪贴板、任务列表 | 无（只有 fs IPC，无 agent 工具协议） |
| C | **记忆（Memory）** | 短期=会话；长期=FACT 用户画像/偏好；向量=对你文件的 RAG 检索 | 无长期记忆 |
| D | **规划（Planning）** | 目标拆解、多步任务、失败重试、自我修正 | 无 |
| E | **上下文工程** | 自动带当前文件/选中/相关代码片段/项目结构 | 聊天已带「当前文件+选中」的雏形 |
| F | **权限与安全** | 工具执行审批（允许/拒绝/自动）、命令白名单、文件编辑 diff + 撤销、提示注入防御 | 无（只有默认拒绝权限请求） |
| G | **多模型可换** | OpenAI 兼容 + Ollama + 国产（DeepSeek/千问/豆包）+ 思考型模型 | 已有雏形 |
| H | **自主/后台** | 后台任务、定时执行、完成通知、跨会话延续 | 无 |

---

## 2. 架构设计（在现有 Electron 架构上增量）

```
┌─ Renderer (React) ─────────────────────────────────┐
│  AgentPanel(升级 AiChatPanel)  任务/步骤可视化        │
│  工具调用卡(diff 审批/命令确认)  记忆浏览器  设置      │
└──────────────┬──────────────────────────────────────┘
               │ IPC (新增 agent.* 通道)
┌──────────────▼─ Main Process (Node) ───────────────┐
│  AgentRuntime  ← 核心：agent 循环 + 上下文组装         │
│    ├─ ToolRegistry  (JSON Schema 工具定义)           │
│    ├─ ToolExecutor  (执行 + 审批门 + 超时/沙箱)         │
│    ├─ Planner       (目标拆解 / 步骤推进)              │
│    ├─ Memory        (FACT + 向量 RAG)                │
│    └─ Safety        (权限管理 / 提示注入过滤 / 撤销)      │
│  ModelAdapter  ← 统一 function-calling（OpenAI/Ollama） │
│  filesystem.ts / ai.ts / packages(plugin.js) 复用增强    │
└─────────────────────────────────────────────────────┘
```

**关键设计原则**：
- **模型无关**：用 OpenAI function-calling 协议做唯一工具接口，同时适配 Ollama 的 tools（二者 schema 近似，做一层 adapter）。
- **工具即插件**：每个工具是 `{ name, description, schema, handler, 危险等级 }`，复用现有 plugin.js 让社区也能注册工具（对齐「开源 personal agent」生态）。
- **安全内建**：所有「写/执行」类工具默认走审批门；文件编辑走 diff + 快照可撤销；命令执行走白名单/审批。
- **确定性优先**：Phase 0 只做只读工具，确保可控再渐进放开写/执行。

---

## 3. 关键技术选型（建议）

| 项 | 选型 | 理由 |
|----|------|------|
| Agent 循环 | **轻量自研 ReAct**（不引 LangChain） | 可控、无重依赖、与现有 ai.ts 流式天然契合；LangChain 过重且抽象多 |
| 工具协议 | OpenAI function-calling（JSON Schema） | 生态标准，OpenAI/Ollama/国产聚合都兼容 |
| 长期记忆 | SQLite（FACT 事实）+ 一组 JSON | 轻量、可迁移、单文件 |
| 向量检索 | 先用**本地 sqlite-vec / HNSW**，embedding 用本地 ONNX 或 API | 隐私优先；初期也可退化为关键词/线性 |
| 文件撤销 | 编辑前快照（或临时 git 镜像）/ diff 栈 | 让 agent 改文件「可回滚」 |
| 命令执行 | 主进程 exec + 审批门 + 可选白名单 | 安全第一 |
| 后台/定时 | 现有 schedule + Electron 主进程常驻 | 复用已有定时能力 |
| 多模态(可选) | 本地图片→base64 给视觉模型 / OCR | 后期 |

---

## 4. 分阶段路线图

### Phase 0 —— 「会看不会碰」（先跑通 agent 骨架，只读工具）
**目标**：让 chat 变成 agent 形态，能调用只读工具，但**不动文件、不跑命令**，绝对安全。

- [ ] `AgentRuntime`：ReAct 循环，streaming 逐步输出（复用 ai.ts 流式 + 思考）
- [ ] `ToolRegistry` + `ModelAdapter`：打通 OpenAI/Ollama 的 function-calling
- [ ] 3 个只读工具：`read_file`（读文件）、`search_files`（项目内检索）、`list_dir`/`outline`（结构）
- [ ] 上下文组装：自动带 当前文件/选中/项目结构
- [ ] UI：工具调用卡（展示「我叫了什么工具、返回什么」）
- 验收：能问「这个项目里 XX 逻辑在哪」并正确读文件回答。

### Phase 1 —— 「能替你干活」（对标 Cursor Composer 的写能力）
**目标**：多文件编辑 + 终端命令，全程审批、可撤销。

- [ ] 写工具：`edit_file`（精确替换）、`create_file`、`delete_file`、`multi_edit`（多文件批改）
- [ ] 文件编辑 → **diff 审批 UI** + 快照撤销（undo 栈）
- [ ] `run_command`（终端）：审批门（允许/拒绝/永远允许/白名单）+ 流式输出
- [ ] git 工具：`git_status`/`git_diff`（只读先行）
- [ ] 任务步骤可视化（目标→步骤→进行中/完成/失败）
- 验收：「把项目里所有 TODO 注释按优先级整理成文档」「重命名这个函数并更新所有调用点」。

### Phase 2 —— 「记得住你」（长期记忆 + 检索）
**目标**：跨会话记忆 + 对本地文件的知识库检索。

- [ ] `Memory`：FACT 记忆库（用户画像/偏好/项目决策），复用现有 memory 机制
- [ ] 向量 RAG：把用户指定目录/笔记索引成向量，agent 自动召回相关片段
- [ ] 记忆工具：`remember`/`recall`/`search_memory`
- [ ] 记忆浏览器 UI（用户可看/改/删 agent 记住了什么）
- 验收：新会话它也「认识你」（记得你的技术栈、命名习惯、常用模型）。

### Phase 3 —— 「自主执行」（规划 + 后台）
**目标**：从「单次对话」到「持续为你做事」。

- [ ] `Planner`：目标拆解 + 多步执行 + 失败重试 + 自我修正
- [ ] 后台任务队列 + 定时任务（复用 schedule）
- [ ] 完成通知（系统通知/摘要）
- [ ] 「委派」：一句话目标持续跑，可中途接管/暂停
- 验收：「每天早上把昨天的改动整理成 changelog 发给我」「盯着这个目录有新文件就总结」。

### Phase 4 —— 「开源生态」（可扩展 + 差异化护城河）
- [ ] **Tool/Skill 市场**：社区可发布工具（复用 plugin.js + 包系统），形成「个人 agent 工具生态」
- [ ] 多模态（图片/截图理解、OCR）
- [ ] 记忆/配置可选云端加密同步（仍本地优先）
- [ ] 模型路由（本地小模型→云端强模型自动降级）

---

## 5. 需要做的具体事情（汇总清单）

**基础与协议**
1. 定义 agent 消息协议（system/user/assistant/tool_result）与 OpenAI function-calling 对齐
2. `ModelAdapter`：统一 OpenAI 兼容 + Ollama 的 tools 调用、流式、思考
3. `AgentRuntime` 循环：提示词模板、上下文装配、token 预算、终止条件

**工具层**
4. `ToolRegistry` 框架（schema/description/handler/危险等级/审批策略）
5. 只读工具集（read_file/search_files/list_dir/outline/git_diff）
6. 写工具集 + 撤销（edit/create/delete/multi_edit + 快照 diff 栈）
7. 命令/系统工具（run_command/notify/clipboard/task/schedule）

**记忆层**
8. FACT 记忆存储（SQLite）
9. 向量索引 + embedding 适配（本地优先）
10. 记忆工具 + 记忆 UI

**规划/自主**
11. Planner 目标拆解 + 步骤状态机
12. 后台任务队列 + 定时 + 通知

**安全**
13. 权限管理器（审批策略：问/自动允许/白名单/拒绝）
14. 提示注入过滤（工具返回内容视为不可信数据）
15. 危险操作确认 + 撤销能力

**UI/体验**
16. AgentPanel 升级（工具调用卡、步骤列表、diff 审批、命令确认、记忆浏览）
17. 设置项（模型、审批策略、记忆开关、后台权限）

**测试/发布**
18. 每阶段 typecheck + build + 无头自检（agent 只读工具冒烟）+ GitHub 发布 + 官网同步

---

## 6. 风险与对策

| 风险 | 对策 |
|------|------|
| 本地小模型 agentic 能力弱（不会稳定调工具） | 强制 function-calling 模型兜底；允许一键切云端强模型；Phase 0 工具少而稳 |
| 工具执行安全（改坏文件/危险命令） | 默认审批 + diff + 可撤销 + 命令白名单；只读先行 |
| 提示注入（读入的恶意文件内容劫持 agent） | 工具返回一律当「数据」不进指令；敏感操作强制二次确认 |
| 上下文超长 | token 预算 + 记忆 + 检索裁剪；会话摘要 |
| 各家 function-calling 兼容差异 | 单点 `ModelAdapter` 屏蔽差异，逐模型灰测 |

---

## 7. 为什么这会是一个「有差异化的开源 Personal Agent」

- **真本地 + 隐私**：文件、记忆、模型（Ollama）都可不出本机，无账号/无遥测强制——海外 Cursor/Copilot 是订阅+云；国内语雀/飞书是云文档。
- **模型可换自持**：OpenAI 兼容 + Ollama + 国产模型，Key 只存本地，不锁定某一家。
- **透明可控**：每一步工具调用可见、可审批、可撤销——这恰是当前 AI「黑箱」的反面，符合「个人智能体」的信任诉求。
- **可扩展**：工具/记忆用同一套插件协议，社区能造「个人 agent 技能」，这是 Cursor/VS Code 插件生态的老路，但聚焦在「个人 agent 工具」这个新品类。

---

## 8. 建议的启动顺序（马上可做）

1. **Phase 0 的 `AgentRuntime` + 只读工具**：改动集中在 `src/main/services/agent.ts`（新）+ `ai.ts` 增强 + `AgentPanel` 升级，约 1–2 周，风险低、可立即验证「agent 骨架」。
2. 并行补一个 **国产大模型一键接入**（DeepSeek/千问/豆包预置，几十行）——因为 agent 的 tool-calling 对模型质量敏感，先把「好用的国产强模型」一键接通，Phase 0 才有好体验。

---

> 关联：`docs/05-ai-plan-research.md`（AI 方案）、`docs/07-gap-analysis.md`（功能差距）、`docs/08-competitive-analysis.md`（海内外定位）。