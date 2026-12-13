import {
	Platform,
	FolderSetting,
	SettingMap,
	SettingValue,
} from "../types/types";
import { SYNC_OPTIONS } from "../models/constants";
import { getExecutionMethodName, getRootSettingKeys, getRootValueFallback, isSupportedPlatform } from "../models/platform-registry";
import { isAttachmentField, normalizeAttachmentSettings, serializeAttachmentValue } from "../models/attachment-settings";
import { parseConfigContent } from "./parse-config";
import { renderStringValue } from "./render-value";

export class ScriptEngine {
	static generate(
		platform: Platform,
		rootSettings: Record<string, string>,
		vaultSettings: SettingMap,
		folderSettings: FolderSetting[],
		syncPlatform: "IOTO" | "obSyncWithMDB" = "IOTO",
		prependContent: string = "",
	): string {
		const candidate: unknown = platform;
		if (!isSupportedPlatform(candidate)) throw new Error("不支持的平台");
		const varName = platform.toLowerCase();
		let script = "";

		script += prependContent + "\n\n";

		script += `/*\n`;
		script += `** type: sync\n`;
		script += `** for: ${varName}\n`;
		script += `*/\n\n`;

		const rootMapping = getRootSettingKeys("Sync", platform);
		const normalizedVault = normalizeAttachmentSettings(vaultSettings, platform, "Vault");
		const rootVars = [...new Set([
			...Object.values(rootMapping),
			...(syncPlatform === "IOTO" ? Object.values(normalizedVault).flatMap((value) =>
				value && typeof value === "object" && !Array.isArray(value) && "kind" in value && value.kind === "globalSetting" && "key" in value ? [String(value.key)] : []) : []),
		])];
		if (rootVars.length > 0) {
			const pluginName =
				syncPlatform === "IOTO" ? "ioto-settings" : "ob-sync-with-mdb";
			script += `const {${rootVars.join(
				", ",
			)}} = app.plugins.plugins["${pluginName}"].settings;\n\n`;
		}

		script += "// SSG:BEGIN CONFIG\n";
		script += `const ${varName} = {\n`;

		// Root Settings
		const rootOptions = SYNC_OPTIONS.filter(
			(o) => o.level === "Root" && o.platforms.includes(platform),
		);
		rootOptions.forEach((opt) => {
			const mappedVar = rootMapping[opt.name];

			const userVal = rootSettings[opt.name];

			if (
				userVal &&
				userVal !== (opt.defaultValue === "无" ? "" : opt.defaultValue)
			) {
				script +=
					"    " + opt.name + ": " + JSON.stringify(userVal) + ",\n";
			} else if (mappedVar) {
				const reference = mappedVar + getRootValueFallback(mappedVar);
				script +=
					"    " + opt.name + ": `$" + "{" + reference + "}`,\n";
			} else if (opt.defaultValue && opt.defaultValue !== "无") {
				script += `    ${opt.name}: ${JSON.stringify(opt.defaultValue)},\n`;
			}
		});

		// Vault Settings
		const vaultOptions = SYNC_OPTIONS.filter(
			(o) =>
				o.level === "Vault" &&
				(o.platforms.includes(platform) || o.platforms.length === 0),
		);
		if (vaultOptions.length > 0) {
			script += "\n    // Vault Settings\n";
			script += "    syncSettings: {\n";
			vaultOptions.forEach((opt) => {
				if (isAttachmentField(opt.name)) {
					const rendered = serializeAttachmentValue(opt.name, normalizedVault[opt.name], "Vault", syncPlatform, platform);
					if (rendered !== null) script += rendered.startsWith("...") ? `        ${rendered},\n` : `        ${opt.name}: ${rendered},\n`;
					return;
				}
				let val = vaultSettings[opt.name];
				let isDefault = false;
				if (val === undefined) {
					// Parse default value if necessary
					if (
						opt.valueType === "array" &&
						typeof opt.defaultValue === "string" &&
						opt.defaultValue.startsWith("[")
					) {
						try {
							val = JSON.parse(opt.defaultValue) as SettingValue;
						} catch (e) {
							val = [];
						}
					} else if (
						opt.valueType === "object" &&
						typeof opt.defaultValue === "string" &&
						opt.defaultValue.startsWith("{")
					) {
						isDefault = true;
						try {
							val = JSON.parse(opt.defaultValue) as SettingValue;
						} catch (e) {
							val = {};
						}
					} else if (opt.valueType === "boolean") {
						isDefault = true;
						val = opt.defaultValue === "true";
					} else {
						isDefault = true;
						val = opt.defaultValue === "无" ? "" : opt.defaultValue;
					}
				} else {
					const normalizedDefault =
						opt.defaultValue === "无" ? "" : opt.defaultValue;
					if (val === normalizedDefault) {
						isDefault = true;
					}
				}

				const isEmptyString = val === "";
				const isEmptyArray = Array.isArray(val) && val.length === 0;
				const isEmptyObject =
					val &&
					typeof val === "object" &&
					!Array.isArray(val) &&
					Object.keys(val).length === 0;

				if (
					val !== undefined &&
					!isDefault &&
					!isEmptyString &&
					!isEmptyArray &&
					!isEmptyObject
				) {
					script +=
						"        " +
						opt.name +
						": " +
						this.indentMultiline(
							JSON.stringify(val, null, 4),
							"        ",
						) +
						",\n";
				}
			});
			script += "    },\n";
		}

		// Folder Settings
		if (folderSettings.length > 0) {
			script += "\n    // Folders Settings\n";
			script += "    tables: [\n";
			folderSettings.forEach((folder, i) => {
				script += "        {\n";
				const entries = Object.entries(folder).filter(
					([key]) => !key.includes("collapsed") && !key.startsWith("_"),
				);
				entries.forEach(([key, val], j) => {
					if (isAttachmentField(key)) {
						const rendered = serializeAttachmentValue(key, val, "Folder", syncPlatform, platform);
						if (rendered === null) return;
						script += `            ${key}: ${rendered}${j < entries.length - 1 ? ",\n" : "\n"}`;
						return;
					}
					const renderedVal =
						typeof val === "string"
							? renderStringValue(val)
							: JSON.stringify(val, null, 4);
					script +=
						"            " +
						key +
						": " +
						this.indentMultiline(renderedVal, "            ") +
						(j < entries.length - 1 ? ",\n" : "\n");
				});
				script +=
					"        }" +
					(i < folderSettings.length - 1 ? ",\n" : "\n");
			});
			script += "    ]\n";
		}

		script += "};\n// SSG:END CONFIG\n\n";

		const methodName = getExecutionMethodName(platform);
		script +=
			"await tp.user." +
			methodName +
			"(tp, this.app, " +
			varName +
			");\n";

		const formatted = script.trim();
		return "<%*\n" + formatted + "\n_%>";
	}

	static parse(content: string, path = "未命名模板.md", mtime = Date.now()) {
		const result = parseConfigContent(content, path, mtime, "Sync");
		if (result.ok) return { ...result, folderSettings: result.folderSettings as FolderSetting[] };
		return result;
	}

	private static indentMultiline(str: string, spaces: string): string {
		return str
			.split("\n")
			.map((line, i) => (i === 0 ? line : spaces + line))
			.join("\n");
	}
}
