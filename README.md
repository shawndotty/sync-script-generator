# Sync Script Generator

Obsidian 内的 IOTO / OB Sync With MDB 同步与拉取脚本生成器。它生成的是 **Templater 模板**，不是同步引擎；真正执行网络请求的是 `ioto-settings` 或 `ob-sync-with-mdb`。

## 支持范围

- 平台：Airtable、Notion、Feishu、Ding、Baserow、Vika、Lark、NocoDB、WPS。
- 类型：Sync（同步）与 Fetch（拉取）。Fetch 使用 `ObSync<平台>` 的 `{fetchOnly: true}` 形态。
- 执行端：`ioto-settings`、`ob-sync-with-mdb`。两套执行端的 Root 设置键分别校验。

## 安装与最小使用

1. 将 `main.js`、`manifest.json`、`styles.css` 复制到库的插件目录（目录名须为 `sync-script-generator`）。
2. 在 Obsidian 中启用本插件、Templater，以及至少一个执行端插件。
3. 打开 **Sync Generator** 或 **Fetch Generator** 视图，选择平台。
4. 填写 Root / Vault / Folder 配置，点击生成并预览。
5. 将模板保存到 Templater 模板目录，之后通过 Templater 命令或模板热键执行。

首次启动时，若已安装执行端，会尝试推导默认模板目录；也可在设置中手动修改。

## Root / Vault / Folder

- **Root**：服务商凭据和根级标识，如 API Key、App ID、Base ID、Table ID。
- **Vault**：本次同步的库级行为，保存在配置对象的 `syncSettings` 中。
- **Folder**：每个目标文件夹一条 `tables` 配置；Sync 使用 `folderName`，Fetch 使用 `targetFolderPath`。

Root 留空表示引用执行端设置。生成器只输出变量引用，不读取或打印凭据值。手填非默认值会写入模板，请按凭据敏感级别保管模板。

## 导入与更新

- 导入列表默认显示设置的模板目录；点击“搜索全库 Markdown”可搜索其他目录。
- 文件名不再决定能否导入，平台和类型由模板内容判定。
- 仅导入可信模板。解析器静态读取字面量、对象、数组和不含插值的模板字符串，不执行函数调用、属性访问、`new`、展开等表达式。
- 含 `${...}` 的值按外部运行时引用保留。含动态表达式的旧模板不能作为可编辑配置导入。
- 导入失败时不会清空当前表单，也不会把失败文件设为更新目标。
- 新模板在配置块外包含 `// SSG:BEGIN CONFIG` / `// SSG:END CONFIG` 托管标记。更新只替换托管块，块外内容逐字保留。
- 更新前检测外部改动，并在模板目录的 `.ssg-backups` 隐藏目录创建备份；备份失败或检测到冲突时停止写入。
- 无标记旧模板、无法可靠分区或含未知字段的模板会自动改为“另存副本”，不会直接覆盖全文。
- 连续更新会刷新来源快照，不会误报自身写入造成的冲突。

## 预设与草稿

- 保存预设时平台锁定为当前平台，不能通过下拉框把 A 平台配置改名成 B 平台。
- 跨平台使用“迁移预设”：先查看字段映射，再创建新预设；Root 凭据不会跨服务商搬运，原预设不变。
- 旧 Fetch 预设缺少 Vault 配置时按空对象恢复，不沿用当前视图的旧值。
- 表单自动保存到插件数据的 `syncDraft` / `fetchDraft`，重载、关闭标签或新窗口可恢复。
- 来源模板被外部修改后，只恢复表单，不恢复更新目标。
- 平台切换、导入和加载预设前会确认未保存编辑；“丢弃草稿”可清除当前视图对应草稿。

## 关系图与热键

- 生成器可根据 Root / Folder 配置查看关系图并导出 Mermaid 文件。
- Templater 和热键接口均做能力检测。API 缺失、保存失败或命令未注册时会明确提示，并尽量恢复原配置。
- 自动绑定失败不影响模板文件保存；可按提示在 Obsidian 设置 → 快捷键中搜索 `templater-obsidian:<模板路径>` 手动绑定。

## 数据存储

- 设置、预设和草稿：Obsidian 插件数据 `data.json`。
- 模板备份：模板目录下的 `.ssg-backups`，不会出现在导入候选中。
- 插件不记录凭据日志，也不把模板内容发送到外部解析服务。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 提示执行插件缺失 | 安装并启用 `ioto-settings` 或 `ob-sync-with-mdb` |
| 提示设置键或方法缺失 | 升级执行端；确认要继续生成脱离当前环境的脚本，或补齐执行端 |
| 提示不是 Fetch / Sync 模板 | 在对应视图导入，两类脚本不能混用 |
| 动态表达式无法导入 | 将配置改为数据字面量；原文件可保留并通过另存副本继续使用 |
| 更新提示外部修改 | 重新导入最新文件后合并，或另存副本 |
| Templater 命令未注册 | 重启 Templater，再通过命令面板手动绑定 |
| 热键冲突 | 在快捷键设置中更换组合键 |

## 已知限制

- 不承诺任意 JavaScript 模板的双向编辑；静态解析仅支持配置数据子集。
- 托管标记之外的模板逻辑不会自动重新生成，更新时原样保留。
- 跨平台预设迁移是显式、保守的字段映射，不是自动转换器。
- Templater 和 Obsidian 内部接口可能随上游升级变化；失败时会降级并给出手动路径。

## 开发

```bash
npm install
npm run dev        # 监听构建
npm run build      # 类型检查 + 生产构建
npm test           # Node 内置测试器
npm run lint       # ESLint
```

主要目录：

```text
src/models/          平台注册表、字段常量、预设规范化、关系图
src/processors/      两套生成引擎与共享静态解析器
src/services/        执行端检查、Templater、热键、草稿
src/modals/          导入、预览、保全、预设与迁移
src/views/           Sync / Fetch 表单视图
tests/               纯函数与 Obsidian 边界桩测试
```

新增平台时：更新 `Platform` 与 `ROOT_SETTING_KEYS` 的两套映射、字段常量的 `platforms`、默认模板路径设置，并确认执行端实际设置键；运行 9 平台生成与往返测试。

发版前需保证 `npm test`、`npm run build`、`npm run lint` 通过，并完成 Obsidian 真机验收。发版附件为 `main.js`、`manifest.json`、`styles.css`，tag 使用不带 `v` 前缀的版本号。
