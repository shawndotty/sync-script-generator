import type { Platform } from "../types/types";

export const SUPPORTED_PLATFORMS = [
	"Airtable", "Notion", "Feishu", "Ding", "Baserow", "Vika", "Lark", "NocoDB", "WPS",
] as const satisfies readonly Platform[];

export const EXECUTION_PLUGINS = {
	IOTO: "ioto-settings",
	obSyncWithMDB: "ob-sync-with-mdb",
} as const;

export function isSupportedPlatform(value: unknown): value is Platform {
	return typeof value === "string" && (SUPPORTED_PLATFORMS as readonly string[]).includes(value);
}

/** Root 字段 → 执行端设置键。声明和引用必须共用此表。 */
export const ROOT_SETTING_KEYS = {
	Sync: {
		Airtable: { apiKey: "airtableAPIKeyForSync", defaultBaseID: "airtableBaseIDForSync", defaultTableID: "airtableTableIDForSync" },
		Notion: { apiKey: "notionAPIKeyForSync", defaultDataSourceID: "notionDataSourceIDForSync" },
		Feishu: { appID: "feishuAppIDForSync", appSecret: "feishuAppSecretForSync", defaultAppToken: "feishuBaseIDForSync", defaultTableID: "feishuTableIDForSync" },
		Ding: { appID: "dingAppIDForSync", appSecret: "dingAppSecretForSync", defaultBaseID: "dingBaseIDForSync", defaultTableID: "dingTableIDForSync", defaultViewID: "dingViewIDForSync", userID: "dingUserIDForSync" },
		Baserow: { apiKey: "baserowAPIKeyForSync", defaultBaseID: "baserowBaseIDForSync", defaultTableID: "baserowTableIDForSync", email: "baserowUserEmailForSync", password: "baserowUserPasswordForSync" },
		Vika: { apiKey: "vikaAPIKeyForSync", defaultTableID: "vikaTableIDForSync" },
		Lark: { appID: "larkAppIDForSync", appSecret: "larkAppSecretForSync", defaultAppToken: "larkBaseIDForSync", defaultTableID: "larkTableIDForSync" },
		NocoDB: { apiKey: "nocodbAPIKeyForSync", defaultWorkspaceID: "nocodbWorkspaceIDForSync", defaultBaseID: "nocodbBaseIDForSync", defaultTableID: "nocodbTableIDForSync" },
		WPS: { appID: "wpsAppIDForSync", appSecret: "wpsAppSecretForSync", appKey: "wpsAppSecretForSync", accessToken: "wpsUserTokenForSync", defaultFileID: "wpsBaseIDForSync", defaultSheetID: "wpsTableIDForSync" },
	},
	Fetch: {
		Airtable: { apiKey: "airtableAPIKeyForFetch", defaultBaseID: "airtableBaseIDForFetch", defaultTableID: "airtableTableIDForFetch" },
		Notion: { apiKey: "notionAPIKeyForFetch", defaultDataSourceID: "notionDataSourceIDForFetch" },
		Feishu: { appID: "feishuAppIDForFetch", appSecret: "feishuAppSecretForFetch", defaultAppToken: "feishuBaseIDForFetch", defaultTableID: "feishuTableIDForFetch" },
		Ding: { appID: "dingAppIDForFetch", appSecret: "dingAppSecretForFetch", defaultBaseID: "dingBaseIDForFetch", defaultTableID: "dingTableIDForFetch", defaultViewID: "dingViewIDForFetch", userID: "dingUserIDForFetch" },
		Baserow: { apiKey: "baserowAPIKeyForFetch", defaultBaseID: "baserowBaseIDForFetch", defaultTableID: "baserowTableIDForFetch" },
		Vika: { apiKey: "vikaAPIKeyForFetch", defaultTableID: "vikaTableIDForFetch" },
		Lark: { appID: "larkAppIDForFetch", appSecret: "larkAppSecretForFetch", defaultAppToken: "larkBaseIDForFetch", defaultTableID: "larkTableIDForFetch" },
		NocoDB: { apiKey: "nocodbAPIKeyForFetch", defaultBaseID: "nocodbBaseIDForFetch", defaultTableID: "nocodbTableIDForFetch" },
		WPS: { appID: "wpsAppIDForFetch", appSecret: "wpsAppSecretForFetch", appKey: "wpsAppSecretForFetch", accessToken: "wpsUserTokenForFetch", defaultFileID: "wpsBaseIDForFetch", defaultSheetID: "wpsTableIDForFetch" },
	},
} as const satisfies Record<"Sync" | "Fetch", Record<Platform, Record<string, string>>>;

export function getRootSettingKeys(type: "Sync" | "Fetch", platform: Platform): Record<string, string> {
	return ROOT_SETTING_KEYS[type][platform];
}

/** 附件能力平台白名单；只有这两个平台暴露七项附件配置。 */
export const ATTACHMENT_PLATFORMS = ["Airtable", "Feishu"] as const;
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

/**
 * chunkSize 默认值按平台：Airtable 3,600,000；Feishu 19,922,944。
 * 后者来自 IOTOFeishuDB.js:45-56 的 attachmentSyncDefaults() 覆盖（19 MiB 留 1 MiB 余量）。
 * 20,971,520 是 IOTOFeishuSyncer.js:11 的上传硬上限，不是默认值，也不新增用户配置项。
 */
export const ATTACHMENT_CHUNK_SIZE_DEFAULTS = { Airtable: 3600000, Feishu: 19922944 } as const satisfies Record<AttachmentPlatform, number>;

export function getAttachmentChunkSizeDefault(platform: AttachmentPlatform): number {
	return ATTACHMENT_CHUNK_SIZE_DEFAULTS[platform];
}

export function getRequiredSettingKeys(type: "Sync" | "Fetch", platform: Platform): string[] {
	return [...new Set(Object.values(getRootSettingKeys(type, platform)))];
}
