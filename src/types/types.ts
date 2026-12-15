/** 其它社区插件实例的通用形态；具体 API 在各服务边界用局部接口收口。 */
export interface ExternalPlugin {
	[key: string]: unknown;
}

declare module "obsidian" {
	interface App {
		commands: {
			executeCommandById(id: string): void;
		};
		plugins: {
			plugins: Record<string, ExternalPlugin>;
		};
		dom: {
			appContainerEl: HTMLElement;
		};
	}
}

export type GlobalAttachmentSettingKey =
	| "attachmentSyncForAirtable"
	| "attachmentFieldNameForAirtable"
	| "attachmentExtensionsForAirtable"
	| "attachmentSyncForFeishu"
	| "attachmentFieldNameForFeishu"
	| "attachmentExtensionsForFeishu"
	| "attachmentSyncForWps"
	| "attachmentFieldNameForWps"
	| "attachmentExtensionsForWps"
	| "attachmentSyncForDing"
	| "attachmentFieldNameForDing"
	| "attachmentExtensionsForDing"
	| "attachmentSyncForVika"
	| "attachmentFieldNameForVika"
	| "attachmentExtensionsForVika"
	| "attachmentSyncForBaserow"
	| "attachmentFieldNameForBaserow"
	| "attachmentExtensionsForBaserow"
	| "attachmentSyncForNotion"
	| "attachmentFieldNameForNotion"
	| "attachmentExtensionsForNotion";

/** 附件设置可跟随 IOTO 全局设置，不把动态引用冻结为字面量。 */
export interface GlobalSettingValueSource {
	kind: "globalSetting";
	key: GlobalAttachmentSettingKey;
}

/** 配置项的值：普通字段存字面量，附件白名单字段可携带显式来源。 */
export type SettingValue = string | boolean | number | object | null | undefined | GlobalSettingValueSource;

/** 可动态增删键的设置集合（vaultSettings / 目标 setting 对象）。 */
export type SettingMap = Record<string, SettingValue>;

/** 把动态设置值安全地转成字符串（对象走 JSON，避免 [object Object]）。 */
export function settingValueToString(value: unknown): string {
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean")
		return String(value);
	if (value === null || value === undefined) return "";
	return JSON.stringify(value);
}

export type Platform =
	| "Airtable"
	| "Feishu"
	| "Vika"
	| "Lark"
	| "WPS"
	| "Ding"
	| "Baserow"
	| "NocoDB"
	| "Notion";

export interface SyncOption {
	name: string;
	group?: string;
	groupOrder?: number;
	title: string;
	platforms: Platform[];
	level: "Root" | "Vault" | "Folder" | "Note";
	required: boolean;
	defaultValue: string;
	valueType: "string" | "boolean" | "array" | "object" | "number";
	description: string;
	example?: string;
}

export interface FetchOption {
	name: string;
	title: string;
	platforms: Platform[];
	level: "Root" | "Vault" | "Folder";
	required: boolean;
	defaultValue: string;
	valueType: "string" | "boolean" | "array" | "object" | "number";
	description: string;
	example?: string;
}

export interface FolderSetting {
	folderName: string;
	collapsed?: boolean;
	separateMode?: boolean | string;
	[key: string]: SettingValue;
}

export interface FetchFolderSetting {
	collapsed?: boolean;
	targetFolderPath?: string;
	[key: string]: SettingValue;
}

export interface SyncScriptSettings {
	platform: Platform;
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: FolderSetting[];
}

export interface ConfigPreset {
	id: string;
	name: string;
	platform: Platform;
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: FolderSetting[];
	createdAt: number;
	updatedAt: number;
}

export interface FetchScriptSettings {
	platform: Platform;
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: FetchFolderSetting[];
}

export interface FetchConfigPreset {
	id: string;
	name: string;
	platform: Platform;
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: FetchFolderSetting[];
	createdAt: number;
	updatedAt: number;
}
