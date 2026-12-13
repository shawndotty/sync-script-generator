import type { FetchOption, GlobalAttachmentSettingKey, GlobalSettingValueSource, SettingMap, SettingValue, SyncOption } from "../types/types";
import {
	ATTACHMENT_GLOBAL_KEYS,
	ATTACHMENT_PLATFORMS,
	getAttachmentChunkSizeDefault,
	getAttachmentFields,
	getAttachmentKey,
	isAttachmentPlatform,
	type AttachmentGlobalField,
	type AttachmentPlatform,
} from "./platform-registry";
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

/** 未显式传平台的旧调用点仍按 Airtable 解释，避免破坏既有行为。 */
const DEFAULT_ATTACHMENT_PLATFORM: AttachmentPlatform = "Airtable";

export function getGlobalAttachmentKey(field: string, platform: string = DEFAULT_ATTACHMENT_PLATFORM): GlobalAttachmentSettingKey | undefined {
	if (!isAttachmentField(field) || !isAttachmentPlatform(platform) || !(field in ATTACHMENT_GLOBAL_KEYS[platform])) return undefined;
	return getAttachmentKey(platform, field as AttachmentGlobalField) as GlobalAttachmentSettingKey;
}

/** 省略 platform 时接受三平台九键；给定 platform 时只接受该平台的键，拒绝跨平台来源。 */
export function isGlobalSettingSource(value: unknown, platform?: string): value is GlobalSettingValueSource {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const candidate = value as Record<string, unknown>;
	if (candidate.kind !== "globalSetting" || typeof candidate.key !== "string") return false;
	const allowed: readonly string[] = platform && isAttachmentPlatform(platform)
		? Object.values(ATTACHMENT_GLOBAL_KEYS[platform])
		: Object.values(ATTACHMENT_GLOBAL_KEYS).flatMap((keys) => Object.values(keys));
	return allowed.includes(candidate.key)
		&& Object.keys(candidate).every((key) => key === "kind" || key === "key");
}

/** 裸值保持兼容；来源对象必须字段与键严格匹配且属于当前平台，损坏对象不当普通对象静默吞掉。 */
export function normalizeAttachmentValue(field: string, value: unknown, level: "Vault" | "Folder", platform: string = DEFAULT_ATTACHMENT_PLATFORM): SettingValue | undefined {
	if (!isAttachmentField(field) || value === undefined || value === null) return undefined;
	const key = getGlobalAttachmentKey(field, platform);
	if (isGlobalSettingSource(value, platform)) {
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

export function attachmentSource(field: AttachmentField, platform: string = DEFAULT_ATTACHMENT_PLATFORM): GlobalSettingValueSource | undefined {
	const key = getGlobalAttachmentKey(field, platform);
	return key ? { kind: "globalSetting", key } : undefined;
}

export function customAttachmentDefault(field: AttachmentField, platform: string = DEFAULT_ATTACHMENT_PLATFORM): SettingValue {
	if (field === "attachmentExtensions") return ATTACHMENT_DEFAULTS.attachmentExtensions.split(",");
	const resolved = isAttachmentPlatform(platform) ? platform : DEFAULT_ATTACHMENT_PLATFORM;
	// WPS 不产出分片字段，切「使用自定义值」时也不初始化它们。
	if (!getAttachmentFields(resolved).includes(field)) return undefined;
	if (field === "chunkSize") return getAttachmentChunkSizeDefault(resolved);
	return ATTACHMENT_DEFAULTS[field];
}

export function attachmentLiteralValue(field: AttachmentField, value: SettingValue, platform: string = DEFAULT_ATTACHMENT_PLATFORM): SettingValue {
	const normalized = normalizeAttachmentValue(field, value, "Vault", platform);
	return normalized ?? customAttachmentDefault(field, platform);
}

export function normalizeAttachmentSettings(settings: SettingMap, platform: string, level: "Vault" | "Folder"): SettingMap {
	const result = { ...settings };
	if (!isAttachmentPlatform(platform)) return result;
	for (const field of getAttachmentFields(platform) as readonly AttachmentField[]) {
		if (result[field] === undefined && level === "Vault") result[field] = attachmentSource(field, platform);
		if (result[field] !== undefined) {
			const normalized = normalizeAttachmentValue(field, result[field], level, platform);
			if (normalized === undefined) delete result[field];
			else result[field] = normalized;
		}
	}
	return result;
}

export function validateAttachmentSettings(settings: SettingMap, platform: string): void {
	if (!isAttachmentPlatform(platform)) return;
	for (const [field, value] of Object.entries(settings)) {
		if (isAttachmentField(field) && normalizeAttachmentValue(field, value, "Folder", platform) === undefined && value !== undefined && value !== null) {
			throw new Error(`附件字段 ${field} 的值无效`);
		}
	}
}

/** Vault 来源与可选字段；返回 null 表示省略。Folder 只接受归一化字面量。 */
export function serializeAttachmentValue(field: string, value: SettingValue, level: "Vault" | "Folder", executor: "IOTO" | "obSyncWithMDB", platform: string = DEFAULT_ATTACHMENT_PLATFORM): string | null {
	const resolved = isAttachmentPlatform(platform) ? platform : DEFAULT_ATTACHMENT_PLATFORM;
	// WPS 的分片字段是死配置，即使混入来源对象也不序列化。
	if (!getAttachmentFields(resolved).includes(field)) return null;
	const normalized = normalizeAttachmentValue(field, value, level, platform);
	if (normalized === undefined) return null;
	if (isGlobalSettingSource(normalized, platform)) {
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
		const extensions = normalizeAttachmentValue(field, normalized, level, platform);
		return JSON.stringify(extensions);
	}
	return JSON.stringify(normalized);
}

export function attachmentOptions(type: "Sync" | "Fetch"): (SyncOption | FetchOption)[] {
	const fieldDefs: Record<AttachmentField, { valueType: SyncOption["valueType"]; default: string }> = {
		attachmentSync: { valueType: "boolean", default: "false" },
		attachmentFieldName: { valueType: "string", default: "" },
		attachmentExtensions: { valueType: "array", default: '["pdf","png","jpg","jpeg"]' },
		chunkSize: { valueType: "number", default: "3600000" },
		maxAttachmentChunks: { valueType: "number", default: "30" },
		skipAttachmentDownload: { valueType: "boolean", default: "false" },
		batchDelayMs: { valueType: "number", default: "0" },
	};
	return ATTACHMENT_PLATFORMS.flatMap((platform) =>
		(["Vault", "Folder"] as const).flatMap((level) => {
			const levelKey = level === "Vault" ? "vault" as const : "folder" as const;
			return (getAttachmentFields(platform) as readonly AttachmentField[]).map((name) => {
				const { valueType, default: defaultValue } = fieldDefs[name];
				return {
					name,
					...(type === "Sync" ? { group: "Attachment", groupOrder: 4 } : {}),
					title: t(`attachment.${name}.${levelKey}.title`),
					platforms: [platform],
					level,
					required: false,
					defaultValue: name === "chunkSize" ? String(getAttachmentChunkSizeDefault(platform)) : defaultValue,
					valueType,
					description: t(`attachment.${name}.${levelKey}.desc`),
					example: t(`attachment.${name}.example`),
				};
			});
		}),
	);
}
