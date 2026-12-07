import type { AttachmentField } from "../models/attachment-settings";

export type AttachmentLocaleKey = `attachment.${AttachmentField}.${"vault" | "folder"}.${"title" | "desc"}` | `attachment.${AttachmentField}.example`;

const fields = {
	attachmentSync: {
		"zh-cn": ["同步附件记录", "上传 Obsidian 附件到目标多维表。", "attachmentSync: true"],
		"zh-tw": ["同步附件記錄", "上傳 Obsidian 附件到目標多維表。", "attachmentSync: true"],
		en: ["Sync attachment records", "Upload Obsidian attachments to the target base.", "attachmentSync: true"],
	},
	attachmentFieldName: {
		"zh-cn": ["附件列名", "目标平台附件本体列名。留空则省略，由执行端按界面语言选择默认列名。", 'attachmentFieldName: "附件"'],
		"zh-tw": ["附件欄位名", "目標平台附件本體欄位名。留空則省略，由執行端依介面語言選擇預設欄位名。", 'attachmentFieldName: "附件"'],
		en: ["Attachment column", "Attachment body column on the target platform. Leave empty to use the executor's language-specific default.", 'attachmentFieldName: "Attachment"'],
	},
	attachmentExtensions: {
		"zh-cn": ["附件扩展名", "仅同步这些扩展名；统一小写、去重点号并去重。", 'attachmentExtensions: ["pdf", "png"]'],
		"zh-tw": ["附件副檔名", "僅同步這些副檔名；統一小寫、移除句點並去重。", 'attachmentExtensions: ["pdf", "png"]'],
		en: ["Attachment extensions", "Only sync these extensions; lowercased, dots removed and deduplicated.", 'attachmentExtensions: ["pdf", "png"]'],
	},
	chunkSize: {
		"zh-cn": ["分片大小（字节）", "附件分片字节数：Airtable 默认 3600000；Feishu 默认 19922944，单次上传上限 20971520。", "chunkSize: 19922944"],
		"zh-tw": ["分片大小（位元組）", "附件分片位元組數：Airtable 預設 3600000；Feishu 預設 19922944，單次上傳上限 20971520。", "chunkSize: 19922944"],
		en: ["Chunk size (bytes)", "Bytes per attachment chunk: Airtable defaults to 3600000; Feishu defaults to 19922944 with a 20971520 per-upload limit.", "chunkSize: 19922944"],
	},
	maxAttachmentChunks: {
		"zh-cn": ["最大附件分片数", "正整数，默认 30；非法值不会写入生成结果。", "maxAttachmentChunks: 30"],
		"zh-tw": ["最大附件分片數", "正整數，預設 30；非法值不會寫入產生結果。", "maxAttachmentChunks: 30"],
		en: ["Maximum attachment chunks", "Positive integer; default 30. Invalid values are omitted.", "maxAttachmentChunks: 30"],
	},
	skipAttachmentDownload: {
		"zh-cn": ["跳过附件下载", "仅跳过附件字节，不跳过记录处理。", "skipAttachmentDownload: false"],
		"zh-tw": ["略過附件下載", "僅略過附件位元組，不略過記錄處理。", "skipAttachmentDownload: false"],
		en: ["Skip attachment download", "Skip attachment bytes only, not record processing.", "skipAttachmentDownload: false"],
	},
	batchDelayMs: {
		"zh-cn": ["批量延迟（毫秒）", "可选毫秒数，默认 0；也会影响普通笔记批量同步。", "batchDelayMs: 100"],
		"zh-tw": ["批次延遲（毫秒）", "可選毫秒數，預設 0；也會影響一般筆記批次同步。", "batchDelayMs: 100"],
		en: ["Batch delay (ms)", "Optional milliseconds; default 0. Also affects ordinary note batch sync.", "batchDelayMs: 100"],
	},
} as const;

type Locale = keyof typeof fields.attachmentSync;
const sourceText: Record<Locale, [string, string]> = {
	en: ["Follow IOTO settings", "Use custom value"],
	"zh-cn": ["跟随 IOTO 设置", "使用自定义值"],
	"zh-tw": ["跟隨 IOTO 設定", "使用自訂值"],
};

function build(locale: Locale) {
	const vaultSuffix = locale === "en" ? "Applies at Vault level." : locale === "zh-cn" ? "在 Vault 层生效。" : "於 Vault 層生效。";
	const folderSuffix = locale === "en" ? "Folder overrides the closest matching directory and its descendants." : locale === "zh-cn" ? "Folder 覆盖最近匹配目录及其子目录。" : "Folder 覆蓋最近符合目錄及其子目錄。";
	return {
		...Object.fromEntries(Object.entries(fields).flatMap(([name, translations]) => {
			const [title, desc, example] = translations[locale];
			return [
				[`attachment.${name}.vault.title`, `${title} (Vault)`], [`attachment.${name}.vault.desc`, `${desc} ${vaultSuffix}`],
				[`attachment.${name}.folder.title`, `${title} (Folder)`], [`attachment.${name}.folder.desc`, `${desc} ${folderSuffix}`],
				[`attachment.${name}.example`, example],
			];
		})),
		"attachment.group": locale === "en" ? "Attachments" : locale === "zh-cn" ? "附件记录" : "附件記錄",
		"attachment.fieldsNames.hint": locale === "en" ? 'Attachment metadata columns use fieldsNames: { attachmentChunks: "AttachmentChunks", attachmentSize: "AttachmentSize", attachmentHash: "AttachmentHash" }. The attachment body column belongs to attachmentFieldName, not fieldsNames.' : locale === "zh-cn" ? '附件元数据三列使用 fieldsNames：{ attachmentChunks: "AttachmentChunks", attachmentSize: "AttachmentSize", attachmentHash: "AttachmentHash" }。附件本体列由 attachmentFieldName 控制，不放入 fieldsNames。' : '附件中繼資料三欄使用 fieldsNames：{ attachmentChunks: "AttachmentChunks", attachmentSize: "AttachmentSize", attachmentHash: "AttachmentHash" }。附件本體欄位由 attachmentFieldName 控制，不放入 fieldsNames。',
		"attachment.source.global": sourceText[locale][0],
		"attachment.source.custom": sourceText[locale][1],
	} as Record<AttachmentLocaleKey | "attachment.group" | "attachment.fieldsNames.hint" | "attachment.source.global" | "attachment.source.custom", string>;
}

export const attachmentLocales = { en: build("en"), "zh-cn": build("zh-cn"), "zh-tw": build("zh-tw") };
