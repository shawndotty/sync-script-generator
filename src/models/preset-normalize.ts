import { isAttachmentPlatform, isSupportedPlatform } from "./platform-registry";
import type { ConfigPreset, FetchConfigPreset, Platform } from "../types/types";
import { isAttachmentField, normalizeAttachmentSettings, normalizeAttachmentValue } from "./attachment-settings";
import { stripUiConfigFields, stripUiConfigMap } from "./generator-ui";

export function cloneData<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	value !== null && typeof value === "object" && !Array.isArray(value);

export function validatePreset(preset: unknown, type: "Sync" | "Fetch"):
	| { ok: true; platform: Platform }
	| { ok: false; error: string } {
	if (!isObject(preset) || !isSupportedPlatform(preset.platform)) return { ok: false, error: "预设平台为空或不受支持" };
	const platform = preset.platform;
	if (!isObject(preset.rootSettings)) return { ok: false, error: "Root 配置结构损坏" };
	if (preset.vaultSettings !== undefined && !isObject(preset.vaultSettings)) return { ok: false, error: "Vault 配置结构损坏" };
	if (isObject(preset.vaultSettings)) {
		for (const [key, value] of Object.entries(preset.vaultSettings)) {
			if (!isAttachmentField(key) || value === undefined || value === null) continue;
			try {
				const normalized = normalizeAttachmentValue(key, value, "Vault", platform);
				if (normalized === undefined) return { ok: false, error: `附件字段 ${key} 的值无效` };
			} catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
		}
	}
	if (!Array.isArray(preset.folderSettings)) return { ok: false, error: "Folder 配置必须是数组" };
	const pathKey = type === "Sync" ? "folderName" : "targetFolderPath";
	for (const folder of preset.folderSettings) {
		if (!isObject(folder)) return { ok: false, error: "Folder 条目结构损坏" };
		if (typeof folder[pathKey] !== "string") return { ok: false, error: `Folder 缺少 ${pathKey}` };
		for (const [key, value] of Object.entries(folder)) {
			if (!isAttachmentField(key) || value === undefined || value === null) continue;
			try { if (normalizeAttachmentValue(key, value, "Folder", platform) === undefined) return { ok: false, error: `附件字段 ${key} 的值无效` }; }
			catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) }; }
		}
	}
	return { ok: true, platform: preset.platform };
}

export function normalizePreset<T extends ConfigPreset | FetchConfigPreset>(preset: T, type: "Sync" | "Fetch"): T {
	const valid = validatePreset(preset, type);
	if (!valid.ok) throw new Error(valid.error);
	const copy = cloneData(preset);
	if (type === "Fetch" && !isObject(copy.vaultSettings)) {
		(copy as FetchConfigPreset).vaultSettings = {};
	}
	try {
		copy.vaultSettings = normalizeAttachmentSettings(copy.vaultSettings ? stripUiConfigMap(copy.vaultSettings) : copy.vaultSettings, copy.platform, "Vault");
		copy.folderSettings = copy.folderSettings.map((folder) => stripUiConfigFields(folder as Record<string, unknown>)) as typeof copy.folderSettings;
		for (const folder of copy.folderSettings) {
			for (const key of Object.keys(folder)) {
				if (!isAttachmentField(key)) continue;
				if (!isAttachmentPlatform(copy.platform)) { delete folder[key]; continue; }
				const normalized = normalizeAttachmentValue(key, folder[key], "Folder", copy.platform);
				if (normalized === undefined) delete folder[key]; else folder[key] = normalized;
			}
		}
	} catch (error) {
		throw new Error(error instanceof Error ? error.message : String(error));
	}
	return copy;
}

export interface MigrationRow {
	field: string;
	source: unknown;
	action: "保留" | "丢弃" | "补默认值";
}

/** 只映射语义明确的非凭据 Folder 字段；Root 凭据永不跨服务商搬运。 */
export function previewPresetMigration(preset: ConfigPreset | FetchConfigPreset, target: Platform, type: "Sync" | "Fetch"): MigrationRow[] {
	if (!isSupportedPlatform(target)) throw new Error("目标平台无效");
	const rows: MigrationRow[] = [];
	const sourceRoot = preset.rootSettings;
	for (const key of Object.keys(sourceRoot)) {
		rows.push({ field: `Root.${key}`, source: sourceRoot[key], action: "丢弃" });
	}
	const sourceVault = preset.vaultSettings;
	for (const key of Object.keys(sourceVault)) {
		const keepAttachment = isAttachmentPlatform(preset.platform) && preset.platform === target && isAttachmentField(key);
		rows.push({ field: `Vault.${key}`, source: sourceVault[key], action: keepAttachment || (!key.startsWith("_") && !isAttachmentField(key)) ? "保留" : "丢弃" });
	}
	for (const [index, folder] of preset.folderSettings.entries()) {
		for (const [key, source] of Object.entries(folder)) {
			if (key === "collapsed" || key.startsWith("_")) continue;
			const keepAttachment = isAttachmentPlatform(preset.platform) && preset.platform === target && isAttachmentField(key);
			const action = keepAttachment || key === (type === "Sync" ? "folderName" : "targetFolderPath") ? "保留" : "丢弃";
			rows.push({ field: `Folder[${index}].${key}`, source, action });
		}
	}
	return rows;
}

export function migratePreset<T extends ConfigPreset | FetchConfigPreset>(preset: T, target: Platform, type: "Sync" | "Fetch", name: string): T {
	previewPresetMigration(preset, target, type);
	const migrated = cloneData(preset);
	migrated.id = Math.random().toString(36).slice(2, 11);
	migrated.name = name;
	migrated.platform = target;
	migrated.rootSettings = {};
	const keepAttachments = isAttachmentPlatform(preset.platform) && preset.platform === target;
	migrated.vaultSettings = keepAttachments ? Object.fromEntries(Object.entries(preset.vaultSettings).filter(([key]) => isAttachmentField(key))) : {};
	migrated.folderSettings = preset.folderSettings.map((folder) => {
		const path: Record<string, unknown> = type === "Sync" ? { folderName: folder.folderName } : { targetFolderPath: (folder as FetchConfigPreset["folderSettings"][number]).targetFolderPath };
		if (keepAttachments) for (const [key, value] of Object.entries(folder)) if (isAttachmentField(key)) path[key] = value;
		return path as T["folderSettings"][number];
	});
	migrated.createdAt = migrated.updatedAt = Date.now();
	return migrated;
}
