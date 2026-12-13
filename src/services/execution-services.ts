import { App } from "obsidian";
import { EXECUTION_PLUGINS, getExecutionMethodName, getRequiredSettingKeys } from "../models/platform-registry";
import type { Platform } from "../types/types";

export interface ExecutionAvailability {
	pluginId: string;
	available: boolean;
	missingKeys: string[];
}

export interface ExecutionScriptFile {
	status: "present" | "missing" | "not-configured";
	path: string | null;
}

export function checkExecutionAvailability(app: App, executor: "IOTO" | "obSyncWithMDB", type: "Sync" | "Fetch", platform: Platform): ExecutionAvailability {
	const pluginId = EXECUTION_PLUGINS[executor];
	const plugin = app.plugins.plugins[pluginId] as { settings?: Record<string, unknown> } | undefined;
	const settings = plugin?.settings;
	return {
		pluginId,
		available: !!settings,
		missingKeys: settings ? getRequiredSettingKeys(type, platform).filter((key) => !(key in settings)) : getRequiredSettingKeys(type, platform),
	};
}

/** 只检查脚本文件是否存在，不读取正文，也不代表 Templater 运行态可用。 */
export async function checkExecutionScriptFile(app: App, executor: "IOTO" | "obSyncWithMDB", platform: Platform): Promise<ExecutionScriptFile> {
	const pluginId = EXECUTION_PLUGINS[executor];
	let directory: unknown;
	try {
		const plugin = app.plugins.plugins[pluginId] as { settings?: Record<string, unknown> } | undefined;
		directory = plugin?.settings?.[executor === "IOTO" ? "IOTOFrameworkPath" : "templaterScriptsFolder"];
	} catch {
		return { status: "not-configured", path: null };
	}
	if (typeof directory !== "string" || !directory.trim().replace(/^\/+|\/+$/g, "")) {
		return { status: "not-configured", path: null };
	}
	const normalized = directory.trim().replace(/^\/+|\/+$/g, "");
	// 执行函数名可能与平台 id 大小写不一致（WPS → ObSyncWps），复用生成侧的归一化表，避免检测成不存在的 ObSyncWPS.js。
	const path = `${normalized}/${executor === "IOTO" ? "Scripts/" : ""}${getExecutionMethodName(platform)}.js`;
	try {
		return { status: app.vault.getFileByPath(path) ? "present" : "missing", path };
	} catch {
		return { status: "not-configured", path };
	}
}

/** 将设置键与脚本文件问题合并为一次确认所需的明细。 */
export function getExecutionWarnings(check: ExecutionAvailability, scriptFile: ExecutionScriptFile): string[] {
	const warnings = check.missingKeys.map((key) => `缺少设置键 ${key}`);
	if (scriptFile.status === "missing" && scriptFile.path) {
		warnings.push(`未找到脚本文件 ${scriptFile.path}；这仅是文件检查，能否执行以 Templater 运行结果为准`);
	}
	return warnings;
}
