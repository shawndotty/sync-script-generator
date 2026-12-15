import type { Platform } from "../types/types";

export const SUPPORTED_PLATFORMS = [
	"Airtable", "Notion", "Feishu", "Ding", "Baserow", "Vika", "Lark", "NocoDB", "WPS",
] as const satisfies readonly Platform[];

export const EXECUTION_PLUGINS = {
	IOTO: "ioto-settings",
	obSyncWithMDB: "ob-sync-with-mdb",
} as const;

/**
 * 模板调用名里的平台段 → 平台 id。
 * WPS 的执行函数名是 ObSyncWps（调用名切片得到 Wps），但平台 id 保持大写 WPS，
 * 不把 SUPPORTED_PLATFORMS 改成 Wps——那会连锁影响 UI、预设、Root 映射与既有测试。
 */
export const PLATFORM_CALL_ALIASES = { Wps: "WPS" } as const;

export function normalizePlatformName(name: unknown): Platform | undefined {
	if (typeof name !== "string") return undefined;
	const normalized = (PLATFORM_CALL_ALIASES as Record<string, string>)[name] ?? name;
	return isSupportedPlatform(normalized) ? normalized : undefined;
}

/** 平台 id → 执行函数名；未列名的平台沿用 "ObSync" + 平台 id。 */
export const EXECUTION_METHOD_NAMES = { WPS: "ObSyncWps" } as const;

export function getExecutionMethodName(platform: Platform): string {
	return (EXECUTION_METHOD_NAMES as Record<string, string>)[platform] ?? "ObSync" + platform;
}

/** Root 引用的空值回退片段，按执行端设置键索引（wpsCliPath 可留空）。 */
export const ROOT_VALUE_FALLBACKS = { wpsCliPath: ' || ""' } as const;

export function getRootValueFallback(settingKey: string): string {
	return (ROOT_VALUE_FALLBACKS as Record<string, string>)[settingKey] ?? "";
}

/** 可选 Root 键：执行端不强制要求，不进入 getRequiredSettingKeys()。 */
const OPTIONAL_ROOT_SETTING_KEYS = new Set<string>(["wpsCliPath"]);

export function isSupportedPlatform(value: unknown): value is Platform {
	return typeof value === "string" && (SUPPORTED_PLATFORMS as readonly string[]).includes(value);
}

/** Root 字段 → 执行端设置键。声明和引用必须共用此表。 */
export const ROOT_SETTING_KEYS = {
	Sync: {
		Airtable: { apiKey: "airtableAPIKeyForSync", defaultBaseID: "airtableBaseIDForSync", defaultTableID: "airtableTableIDForSync" },
		Notion: { apiKey: "notionAPIKeyForSync", defaultDataSourceID: "notionDataSourceIDForSync" },
		Feishu: { appID: "feishuAppIDForSync", appSecret: "feishuAppSecretForSync", defaultAppToken: "feishuBaseIDForSync", defaultTableID: "feishuTableIDForSync" },
		Ding: { appID: "dingAppIDForSync", appSecret: "dingAppSecretForSync", defaultBaseID: "dingBaseIDForSync", defaultTableID: "dingTableIDForSync", defaultSheetID: "dingTableIDForSync", defaultViewID: "dingViewIDForSync", userID: "dingUserIDForSync" },
		Baserow: { apiKey: "baserowAPIKeyForSync", defaultBaseID: "baserowBaseIDForSync", defaultTableID: "baserowTableIDForSync", email: "baserowUserEmailForSync", password: "baserowUserPasswordForSync" },
		Vika: { apiKey: "vikaAPIKeyForSync", defaultTableID: "vikaTableIDForSync" },
		Lark: { appID: "larkAppIDForSync", appSecret: "larkAppSecretForSync", defaultAppToken: "larkBaseIDForSync", defaultTableID: "larkTableIDForSync" },
		NocoDB: { apiKey: "nocodbAPIKeyForSync", defaultWorkspaceID: "nocodbWorkspaceIDForSync", defaultBaseID: "nocodbBaseIDForSync", defaultTableID: "nocodbTableIDForSync" },
		WPS: { appID: "wpsAppIDForSync", appKey: "wpsAppSecretForSync", defaultFileID: "wpsBaseIDForSync", defaultSheetID: "wpsTableIDForSync", wpsCliPath: "wpsCliPath" },
	},
	Fetch: {
		Airtable: { apiKey: "airtableAPIKeyForFetch", defaultBaseID: "airtableBaseIDForFetch", defaultTableID: "airtableTableIDForFetch" },
		Notion: { apiKey: "notionAPIKeyForFetch", defaultDataSourceID: "notionDataSourceIDForFetch" },
		Feishu: { appID: "feishuAppIDForFetch", appSecret: "feishuAppSecretForFetch", defaultAppToken: "feishuBaseIDForFetch", defaultTableID: "feishuTableIDForFetch" },
		Ding: { appID: "dingAppIDForFetch", appSecret: "dingAppSecretForFetch", defaultBaseID: "dingBaseIDForFetch", defaultTableID: "dingTableIDForFetch", defaultSheetID: "dingTableIDForFetch", defaultViewID: "dingViewIDForFetch", userID: "dingUserIDForFetch" },
		Baserow: { apiKey: "baserowAPIKeyForFetch", defaultBaseID: "baserowBaseIDForFetch", defaultTableID: "baserowTableIDForFetch" },
		Vika: { apiKey: "vikaAPIKeyForFetch", defaultTableID: "vikaTableIDForFetch" },
		Lark: { appID: "larkAppIDForFetch", appSecret: "larkAppSecretForFetch", defaultAppToken: "larkBaseIDForFetch", defaultTableID: "larkTableIDForFetch" },
		NocoDB: { apiKey: "nocodbAPIKeyForFetch", defaultBaseID: "nocodbBaseIDForFetch", defaultTableID: "nocodbTableIDForFetch" },
		WPS: { appID: "wpsAppIDForFetch", appKey: "wpsAppSecretForFetch", defaultFileID: "wpsBaseIDForFetch", defaultSheetID: "wpsTableIDForFetch", wpsCliPath: "wpsCliPath" },
	},
} as const satisfies Record<"Sync" | "Fetch", Record<Platform, Record<string, string>>>;

export function getRootSettingKeys(type: "Sync" | "Fetch", platform: Platform): Record<string, string> {
	return ROOT_SETTING_KEYS[type][platform];
}

/** 附件能力平台白名单；Airtable / Feishu 七项，WPS / Ding / Vika / Baserow / Notion 五项（整文件不分片）。 */
export const ATTACHMENT_PLATFORMS = ["Airtable", "Feishu", "WPS", "Ding", "Vika", "Baserow", "Notion"] as const;
export type AttachmentPlatform = (typeof ATTACHMENT_PLATFORMS)[number];

export function isAttachmentPlatform(value: unknown): value is AttachmentPlatform {
	return typeof value === "string" && (ATTACHMENT_PLATFORMS as readonly string[]).includes(value);
}

/** 三个可选全局引用键按平台绑定；Root 必填凭据集合不引用本表。 */
export const ATTACHMENT_GLOBAL_KEYS = {
	Airtable: {
		attachmentSync: "attachmentSyncForAirtable",
		attachmentFieldName: "attachmentFieldNameForAirtable",
		attachmentExtensions: "attachmentExtensionsForAirtable",
	},
	Feishu: {
		attachmentSync: "attachmentSyncForFeishu",
		attachmentFieldName: "attachmentFieldNameForFeishu",
		attachmentExtensions: "attachmentExtensionsForFeishu",
	},
	WPS: {
		attachmentSync: "attachmentSyncForWps",
		attachmentFieldName: "attachmentFieldNameForWps",
		attachmentExtensions: "attachmentExtensionsForWps",
	},
	Ding: {
		attachmentSync: "attachmentSyncForDing",
		attachmentFieldName: "attachmentFieldNameForDing",
		attachmentExtensions: "attachmentExtensionsForDing",
	},
	Vika: {
		attachmentSync: "attachmentSyncForVika",
		attachmentFieldName: "attachmentFieldNameForVika",
		attachmentExtensions: "attachmentExtensionsForVika",
	},
	Baserow: {
		attachmentSync: "attachmentSyncForBaserow",
		attachmentFieldName: "attachmentFieldNameForBaserow",
		attachmentExtensions: "attachmentExtensionsForBaserow",
	},
	Notion: {
		attachmentSync: "attachmentSyncForNotion",
		attachmentFieldName: "attachmentFieldNameForNotion",
		attachmentExtensions: "attachmentExtensionsForNotion",
	},
} as const satisfies Record<AttachmentPlatform, Record<"attachmentSync" | "attachmentFieldName" | "attachmentExtensions", string>>;

export type AttachmentGlobalField = keyof typeof ATTACHMENT_GLOBAL_KEYS.Airtable;

/** 兼容旧调用点的扁平视图；唯一事实来源是 ATTACHMENT_GLOBAL_KEYS.Airtable。 */
export const GLOBAL_ATTACHMENT_SETTING_KEYS = ATTACHMENT_GLOBAL_KEYS.Airtable;

export function getAttachmentKeys(platform: AttachmentPlatform): (typeof ATTACHMENT_GLOBAL_KEYS)[AttachmentPlatform] {
	return ATTACHMENT_GLOBAL_KEYS[platform];
}

export function getAttachmentKey(platform: AttachmentPlatform, field: AttachmentGlobalField): string {
	return ATTACHMENT_GLOBAL_KEYS[platform][field];
}

const FULL_ATTACHMENT_FIELDS = [
	"attachmentSync", "attachmentFieldName", "attachmentExtensions",
	"chunkSize", "maxAttachmentChunks", "skipAttachmentDownload", "batchDelayMs",
] as const;

/** WPS / Ding / Vika / Baserow / Notion 无分片，chunkSize / maxAttachmentChunks 是死配置，不产出。 */
const WHOLE_FILE_ATTACHMENT_FIELDS = [
	"attachmentSync", "attachmentFieldName", "attachmentExtensions",
	"skipAttachmentDownload", "batchDelayMs",
] as const;

export const ATTACHMENT_FIELDS_BY_PLATFORM = {
	Airtable: FULL_ATTACHMENT_FIELDS,
	Feishu: FULL_ATTACHMENT_FIELDS,
	WPS: WHOLE_FILE_ATTACHMENT_FIELDS,
	Ding: WHOLE_FILE_ATTACHMENT_FIELDS,
	Vika: WHOLE_FILE_ATTACHMENT_FIELDS,
	Baserow: WHOLE_FILE_ATTACHMENT_FIELDS,
	Notion: WHOLE_FILE_ATTACHMENT_FIELDS,
} as const satisfies Record<AttachmentPlatform, readonly string[]>;

export function getAttachmentFields(platform: AttachmentPlatform): readonly string[] {
	return ATTACHMENT_FIELDS_BY_PLATFORM[platform];
}

/**
 * chunkSize 默认值按平台：Airtable 3,600,000；Feishu 19,922,944。
 * 后者来自 IOTOFeishuDB.js:45-56 的 attachmentSyncDefaults() 覆盖（19 MiB 留 1 MiB 余量）。
 * 20,971,520 是 IOTOFeishuSyncer.js:11 的上传硬上限，不是默认值，也不新增用户配置项。
 * WPS / Ding / Vika / Baserow / Notion 无分片，不收录；仅当误传时回退 0，正常路径不会调用。
 */
export const ATTACHMENT_CHUNK_SIZE_DEFAULTS = { Airtable: 3600000, Feishu: 19922944 } as const satisfies Partial<Record<AttachmentPlatform, number>>;

export function getAttachmentChunkSizeDefault(platform: AttachmentPlatform): number {
	return ATTACHMENT_CHUNK_SIZE_DEFAULTS[platform as keyof typeof ATTACHMENT_CHUNK_SIZE_DEFAULTS] ?? 0;
}

export function getRequiredSettingKeys(type: "Sync" | "Fetch", platform: Platform): string[] {
	const keys = Object.values(getRootSettingKeys(type, platform));
	return [...new Set(keys.filter((key) => !OPTIONAL_ROOT_SETTING_KEYS.has(key)))];
}
