import { App } from "obsidian";
import { EXECUTION_PLUGINS, getRequiredSettingKeys } from "../models/platform-registry";
import type { Platform } from "../types/types";

export interface ExecutionAvailability {
	pluginId: string;
	available: boolean;
	missingKeys: string[];
	methodAvailable: boolean;
}

export function checkExecutionAvailability(app: App, executor: "IOTO" | "obSyncWithMDB", type: "Sync" | "Fetch", platform: Platform): ExecutionAvailability {
	const pluginId = EXECUTION_PLUGINS[executor];
	const plugin = app.plugins.plugins[pluginId] as { settings?: Record<string, unknown> } | undefined;
	const settings = plugin?.settings;
	const runtime = globalThis as typeof globalThis & { tp?: { user?: Record<string, unknown> } };
	return {
		pluginId,
		available: !!settings,
		missingKeys: settings ? getRequiredSettingKeys(type, platform).filter((key) => !(key in settings)) : getRequiredSettingKeys(type, platform),
		methodAvailable: typeof runtime.tp?.user?.[`ObSync${platform}`] === "function",
	};
}
