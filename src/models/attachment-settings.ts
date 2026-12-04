import type { FetchOption, GlobalAttachmentSettingKey, GlobalSettingValueSource, SettingMap, SettingValue, SyncOption } from "../types/types";
import { GLOBAL_ATTACHMENT_SETTING_KEYS } from "./platform-registry";
import { t } from "../lang/helpers";

export const ATTACHMENT_DEFAULTS = {
	attachmentSync: false,
	attachmentFieldName: "",
	attachmentExtensions: "pdf,png,jpg,jpeg",
	chunkSize: 3600000,
	maxAttachmentChunks: 30,
	skipAttachmentDownload: false,
	batchDelayMs: 0,
} as const;

export type AttachmentField = keyof typeof ATTACHMENT_DEFAULTS;
export const ATTACHMENT_FIELDS = Object.keys(ATTACHMENT_DEFAULTS) as AttachmentField[];
export const isAttachmentField = (key: string): key is AttachmentField => Object.prototype.hasOwnProperty.call(ATTACHMENT_DEFAULTS, key);

export function getGlobalAttachmentKey(field: string): GlobalAttachmentSettingKey | undefined {
	return isAttachmentField(field) ? GLOBAL_ATTACHMENT_SETTING_KEYS[field as keyof typeof GLOBAL_ATTACHMENT_SETTING_KEYS] : undefined;
}

export function isGlobalSettingSource(value: unknown): value is GlobalSettingValueSource {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const candidate = value as Record<string, unknown>;
	return candidate.kind === "globalSetting" && typeof candidate.key === "string" && Object.values(GLOBAL_ATTACHMENT_SETTING_KEYS).includes(candidate.key as GlobalAttachmentSettingKey)
		&& Object.keys(candidate).every((key) => key === "kind" || key === "key");
}

/** 裸值保持兼容；来源对象必须字段与键严格匹配，损坏对象不当普通对象静默吞掉。 */
export function normalizeAttachmentValue(field: string, value: unknown, level: "Vault" | "Folder"): SettingValue | undefined {
	if (!isAttachmentField(field) || value === undefined || value === null) return undefined;
	const key = getGlobalAttachmentKey(field);
	if (isGlobalSettingSource(value)) {
		if (level !== "Vault" || value.key !== key) throw new Error(`${field} 的全局设置来源无效`);
		return { kind: "globalSetting", key: value.key };
	}
	if (value && typeof value === "object" && !Array.isArray(value) && (value as Record<string, unknown>).kind === "globalSetting") {
		throw new Error(`${field} 的全局设置来源损坏`);
	}
	if (field === "attachmentExtensions" && Array.isArray(value) && value.every((item) => typeof item === "string")) {
		const extensions = [...new Set(value.map((item) => item.trim().toLowerCase().replace(/^\./, "")).filter(Boolean))];
		return extensions.length ? extensions : undefined;
	}
	if (field === "attachmentExtensions" && typeof value === "string") {
		const extensions = [...new Set(value.split(",").map((item) => item.trim().toLowerCase().replace(/^\./, "")).filter(Boolean))];
		return extensions.length ? extensions : undefined;
	}
	if (field === "attachmentFieldName") return typeof value === "string" ? value : undefined;
	if (field === "attachmentSync" || field === "skipAttachmentDownload") {
		if (typeof value === "boolean") return value;
		if (value === "true") return true;
		if (value === "false") return false;
		return undefined;
	}
	if (typeof value !== "number" && typeof value !== "string") return undefined;
	const number = Number(value);
	if (!Number.isFinite(number) || number < 0 || (field !== "batchDelayMs" && !Number.isInteger(number))) return undefined;
	if (field === "maxAttachmentChunks" && number < 1) return undefined;
	if (field === "chunkSize" && number < 1) return undefined;
	return number;
}

export function attachmentSource(field: AttachmentField): GlobalSettingValueSource | undefined {
	const key = getGlobalAttachmentKey(field);
	return key ? { kind: "globalSetting", key } : undefined;
}

export function customAttachmentDefault(field: AttachmentField): SettingValue {
	if (field === "attachmentExtensions") return ATTACHMENT_DEFAULTS.attachmentExtensions.split(",");
	return ATTACHMENT_DEFAULTS[field];
}

export function attachmentLiteralValue(field: AttachmentField, value: SettingValue): SettingValue {
	const normalized = normalizeAttachmentValue(field, value, "Vault");
	return normalized ?? customAttachmentDefault(field);
}

export function normalizeAttachmentSettings(settings: SettingMap, platform: string, level: "Vault" | "Folder"): SettingMap {
	const result = { ...settings };
	if (platform !== "Airtable") return result;
	for (const field of ATTACHMENT_FIELDS) {
		if (result[field] === undefined && level === "Vault") result[field] = attachmentSource(field);
		if (result[field] !== undefined) {
			const normalized = normalizeAttachmentValue(field, result[field], level);
			if (normalized === undefined) delete result[field];
			else result[field] = normalized;
		}
	}
	return result;
}

export function validateAttachmentSettings(settings: SettingMap, platform: string): void {
	if (platform !== "Airtable") return;
	for (const [field, value] of Object.entries(settings)) {
		if (isAttachmentField(field) && normalizeAttachmentValue(field, value, "Folder") === undefined && value !== undefined && value !== null) {
			throw new Error(`附件字段 ${field} 的值无效`);
		}
	}
}

/** Vault 来源与可选字段；返回 null 表示省略。Folder 只接受归一化字面量。 */
export function serializeAttachmentValue(field: string, value: SettingValue, level: "Vault" | "Folder", executor: "IOTO" | "obSyncWithMDB"): string | null {
	const normalized = normalizeAttachmentValue(field, value, level);
	if (normalized === undefined) return null;
	if (isGlobalSettingSource(normalized)) {
		if (executor !== "IOTO" || level !== "Vault") return null;
		switch (field) {
			case "attachmentSync": return "`${" + normalized.key + "}` === \"true\"";
			case "attachmentFieldName": return `...(${normalized.key} ? { attachmentFieldName: \`\${${normalized.key}}\` } : {})`;
			case "attachmentExtensions": return "`${" + normalized.key + " || \"pdf,png,jpg,jpeg\"}`";
			default: return null;
		}
	}
	if (field === "attachmentFieldName" && normalized === "") return null;
	if (field === "attachmentExtensions") {
		const extensions = normalizeAttachmentValue(field, normalized, level);
		return JSON.stringify(extensions);
	}
	return JSON.stringify(normalized);
}

export function attachmentOptions(type: "Sync" | "Fetch"): (SyncOption | FetchOption)[] {
	const fields: { name: AttachmentField; valueType: SyncOption["valueType"]; default: string }[] = [
		{ name: "attachmentSync", valueType: "boolean", default: "false" },
		{ name: "attachmentFieldName", valueType: "string", default: "" },
		{ name: "attachmentExtensions", valueType: "array", default: '["pdf","png","jpg","jpeg"]' },
		{ name: "chunkSize", valueType: "number", default: "3600000" },
		{ name: "maxAttachmentChunks", valueType: "number", default: "30" },
		{ name: "skipAttachmentDownload", valueType: "boolean", default: "false" },
		{ name: "batchDelayMs", valueType: "number", default: "0" },
	];
	return (["Vault", "Folder"] as const).flatMap((level) => {
		const levelKey = level === "Vault" ? "vault" as const : "folder" as const;
		return fields.map(({ name, valueType, default: defaultValue }) => ({
		name,
		...(type === "Sync" ? { group: "Attachment", groupOrder: 4 } : {}),
		title: t(`attachment.${name}.${levelKey}.title`),
		platforms: ["Airtable" as const],
		level,
		required: false,
		defaultValue,
		valueType,
		description: t(`attachment.${name}.${levelKey}.desc`),
		example: t(`attachment.${name}.example`),
	}));
	});
}
