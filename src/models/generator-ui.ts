import type { Platform, SettingMap, SettingValue } from "../types/types";

/** 折叠态平台列表使用的两字符缩写，保证 Notion / NocoDB 等前缀相同的平台可区分。 */
export const PLATFORM_ABBREVIATIONS: Record<Platform, string> = {
	Airtable: "Ai",
	Notion: "No",
	Feishu: "Fe",
	Ding: "Di",
	Baserow: "Ba",
	Vika: "Vi",
	Lark: "La",
	NocoDB: "NC",
	WPS: "WP",
};

export function platformAbbreviation(platform: Platform): string {
	return PLATFORM_ABBREVIATIONS[platform] ?? platform.slice(0, 2);
}

/** 激活态按平台 id 精确匹配，不依赖渲染后的文本内容。 */
export function isPlatformActive(itemPlatform: string | null | undefined, platform: string): boolean {
	return itemPlatform === platform;
}

/** 分组折叠状态存在视图内的 UI Set 中，用「作用域::分组名」区分 Vault 与各文件夹卡片。 */
export function groupCollapseKey(scope: string, groupName: string): string {
	return `${scope}::${groupName}`;
}

export function isUiConfigKey(key: string): boolean {
	return key.startsWith("_") || key.startsWith("!");
}

/** 清理旧草稿/预设里混入的 UI 脏字段（`_group_collapsed_*`、`!` 前缀键），不修改原对象。 */
export function stripUiConfigFields<T extends Record<string, unknown>>(map: T): T {
	const result: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(map)) {
		if (!isUiConfigKey(key)) result[key] = value;
	}
	return result as T;
}

export function stripUiConfigMap(map: SettingMap): SettingMap {
	return stripUiConfigFields(map as Record<string, unknown>) as SettingMap;
}

export function sanitizeFolderSettingsForUi<T extends Record<string, unknown>>(folders: T[]): T[] {
	return folders.map((folder) => stripUiConfigFields(folder));
}

/** 供单元测试与预设迁移复用：判断一个值是否是合法数组配置。 */
export function isSettingValueArray(value: SettingValue): value is unknown[] {
	return Array.isArray(value);
}
