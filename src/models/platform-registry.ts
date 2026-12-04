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

/** 附件可选绑定，不属于 Root 必填凭据集合。 */
export const GLOBAL_ATTACHMENT_SETTING_KEYS = {
	attachmentSync: "attachmentSyncForAirtable",
	attachmentFieldName: "attachmentFieldNameForAirtable",
	attachmentExtensions: "attachmentExtensionsForAirtable",
} as const;

export function getRequiredSettingKeys(type: "Sync" | "Fetch", platform: Platform): string[] {
	return [...new Set(Object.values(getRootSettingKeys(type, platform)))];
}
