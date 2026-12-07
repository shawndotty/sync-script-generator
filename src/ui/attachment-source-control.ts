import { Notice, Setting } from "obsidian";
import { t } from "../lang/helpers";
import { attachmentSource, customAttachmentDefault } from "../models/attachment-settings";
import { isAttachmentPlatform } from "../models/platform-registry";
import type { Platform, SettingMap } from "../types/types";

/** 三个附件字段共用的来源切换；Folder 不提供全局引用。platform 省略时按 Airtable 兼容旧调用。 */
export function addAttachmentSourceControl(setting: Setting, target: SettingMap, field: string, level: string, rerender: () => void, markDirty: () => void, platform: Platform = "Airtable"): boolean {
	const source = isAttachmentPlatform(platform) ? attachmentSource(field as Parameters<typeof attachmentSource>[0], platform) : undefined;
	if (!source || level !== "Vault") return false;
	const value = target[field] ?? source;
	const global = !!value && typeof value === "object" && !Array.isArray(value) && "kind" in value && value.kind === "globalSetting";
	setting.addDropdown((dropdown) => {
		dropdown.addOption("global", t("attachment.source.global"))
			.addOption("custom", t("attachment.source.custom"))
			.setValue(global ? "global" : "custom")
			.onChange((choice) => {
				target[field] = choice === "global" ? source : customAttachmentDefault(field as Parameters<typeof customAttachmentDefault>[0], platform);
				markDirty();
				rerender();
			});
	});
	return true;
}

export function applyAttachmentNumberInput(target: SettingMap, field: string, raw: string): void {
	const number = Number(raw);
	const invalid = raw.trim() === "" || !Number.isFinite(number) || number < 0 || (field !== "batchDelayMs" && !Number.isInteger(number)) || (field === "maxAttachmentChunks" && number < 1) || (field === "chunkSize" && number < 1);
	if (invalid) {
		delete target[field];
		if (raw.trim() !== "") new Notice(`${field} 的值无效，已从生成配置中省略`);
	} else target[field] = number;
}

export function attachmentDisplayValue(target: SettingMap, field: string, fallback: string): string {
	const value = target[field];
	if (value === undefined || (value && typeof value === "object" && !Array.isArray(value) && "kind" in value && value.kind === "globalSetting")) return "";
	if (Array.isArray(value)) return JSON.stringify(value, null, 2);
	if (typeof value === "object" && value !== null) return JSON.stringify(value, null, 2);
	return value === undefined || value === null || value === "" ? fallback : String(value);
}
