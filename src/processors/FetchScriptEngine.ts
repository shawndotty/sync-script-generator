import {
	Platform,
	FetchFolderSetting,
	SettingMap,
	SettingValue,
	ParsedScriptConfig,
	settingValueToString,
} from "../types/types";
import { FETCH_OPTIONS } from "../models/constantsFetch";
import { Notice } from "obsidian";

export class FetchScriptEngine {
	static generate(
		platform: Platform,
		rootSettings: Record<string, string>,
		vaultSettings: SettingMap,
		folderSettings: FetchFolderSetting[],
		syncPlatform: "IOTO" | "obSyncWithMDB" = "IOTO",
		prependContent: string = "",
	): string {
		const varName = platform.toLowerCase();
		let script = "";

		script += prependContent + "\n\n";

		script += `/*\n`;
		script += `** type: fetch\n`;
		script += `** for: ${varName}\n`;
		script += `*/\n\n`;

		// Root variables mapping
		const platformRootVars: Record<Platform, string[]> = {
			Airtable: [
				"airtableAPIKeyForFetch",
				"airtableBaseIDForFetch",
				"airtableTableIDForFetch",
			],
			Baserow: [
				"baserowAPIKeyForFetch",
				"baserowBaseIDForFetch",
				"baserowTableIDForFetch",
			],
			Feishu: [
				"feishuAppIDForFetch",
				"feishuAppSecretForFetch",
				"feishuBaseIDForFetch",
				"feishuTableIDForFetch",
			],
			Vika: ["vikaAPIKeyForFetch", "vikaTableIDForFetch"],
			Lark: [
				"larkAppIDForFetch",
				"larkAppSecretForFetch",
				"larkBaseIDForFetch",
				"larkTableIDForFetch",
			],
			WPS: [
				"wpsAppIDForFetch",
				"wpsAppSecretForFetch",
				"wpsUserTokenForFetch",
				"wpsBaseIDForFetch",
				"wpsTableIDForFetch",
			],
			Ding: [
				"dingAppIDForFetch",
				"dingAppSecretForFetch",
				"dingBaseIDForFetch",
				"dingTableIDForFetch",
				"dingViewIDForFetch",
				"dingUserIDForFetch",
			],
			NocoDB: [
				"nocodbAPIKeyForFetch",
				"nocodbBaseIDForFetch",
				"nocodbTableIDForFetch",
			],
			Notion: ["notionAPIKeyForFetch", "notionDataSourceForFetch"],
		};

		const rootVars = platformRootVars[platform] || [];
		if (rootVars.length > 0) {
			const pluginName =
				syncPlatform === "IOTO" ? "ioto-settings" : "ob-sync-with-mdb";
			script += `const {${rootVars.join(
				", ",
			)}} = app.plugins.plugins["${pluginName}"].settings;\n\n`;
		}

		script += `const ${varName} = {\n`;

		// Root Settings
		const rootOptions = FETCH_OPTIONS.filter(
			(o) => o.level === "Root" && o.platforms.includes(platform),
		);
		rootOptions.forEach((opt) => {
			const pick = (m: Partial<Record<string, string>>) =>
				m[platform] ?? "";
			const varMapping: Record<string, string> = {
				apiKey: pick({
					Airtable: "airtableAPIKeyForFetch",
					Baserow: "baserowAPIKeyForFetch",
					NocoDB: "nocodbAPIKeyForFetch",
					Vika: "vikaAPIKeyForFetch",
					Notion: "notionAPIKeyForFetch",
				}),
				defaultBaseID: pick({
					Airtable: "airtableBaseIDForFetch",
					Baserow: "baserowBaseIDForFetch",
					NocoDB: "nocodbBaseIDForFetch",
					Ding: "dingBaseIDForFetch",
				}),
				defaultTableID: pick({
					Airtable: "airtableTableIDForFetch",
					Feishu: "feishuTableIDForFetch",
					Lark: "larkTableIDForFetch",
					WPS: "wpsTableIDForFetch",
					Ding: "dingTableIDForFetch",
					Vika: "vikaTableIDForFetch",
					Baserow: "baserowTableIDForFetch",
					NocoDB: "nocodbTableIDForFetch",
				}),
				appID: pick({
					Feishu: "feishuAppIDForFetch",
					Lark: "larkAppIDForFetch",
					WPS: "wpsAppIDForFetch",
					Ding: "dingAppIDForFetch",
				}),
				appSecret: pick({
					Feishu: "feishuAppSecretForFetch",
					Lark: "larkAppSecretForFetch",
					WPS: "wpsAppSecretForFetch",
					Ding: "dingAppSecretForFetch",
				}),
				appKey: pick({
					WPS: "wpsAppSecretForFetch",
				}),
				accessToken: pick({
					WPS: "wpsUserTokenForFetch",
				}),
				defaultAppToken: pick({
					Feishu: "feishuBaseIDForFetch",
					Lark: "larkBaseIDForFetch",
				}),
				defaultFileID: pick({
					WPS: "wpsBaseIDForFetch",
				}),
				defaultSheetID: pick({
					WPS: "wpsTableIDForFetch",
					Ding: "dingTableIDForFetch",
				}),
				defaultViewID: pick({
					Ding: "dingViewIDForFetch",
				}),
				userID: pick({
					Ding: "dingUserIDForFetch",
				}),
				defaultDataSourceID: pick({
					Notion: "notionDataSourceIDForFetch",
				}),
			};
			const mappedVar = varMapping[opt.name];

			const userVal = rootSettings[opt.name];

			if (
				userVal &&
				userVal !== (opt.defaultValue === "无" ? "" : opt.defaultValue)
			) {
				script +=
					"    " + opt.name + ": " + JSON.stringify(userVal) + ",\n";
			} else if (mappedVar) {
				script +=
					"    " + opt.name + ": `$" + "{" + mappedVar + "}`,\n";
			} else if (opt.defaultValue && opt.defaultValue !== "无") {
				script += `    ${opt.name}: ${JSON.stringify(opt.defaultValue)},\n`;
			}
		});

		// Vault Settings
		const vaultOptions = FETCH_OPTIONS.filter(
			(o) =>
				o.level === "Vault" &&
				(o.platforms.includes(platform) || o.platforms.length === 0),
		);
		if (vaultOptions.length > 0) {
			script += "\n    // Vault Settings\n";
			script += "    syncSettings: {\n";
			vaultOptions.forEach((opt) => {
				let val = vaultSettings[opt.name];
				let isDefault = false;
				if (val === undefined) {
					// Parse default value if necessary
					if (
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
					([key]) => !key.includes("collapsed"),
				);
				entries.forEach(([key, val], j) => {
					const renderedVal =
						typeof val === "string" && /^\$\{.*\}$/.test(val)
							? "`" + val + "`"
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

		script += "};\n\n";

		const methodName = "ObSync" + platform;
		script +=
			"await tp.user." +
			methodName +
			"(tp, this.app, " +
			varName +
			", {fetchOnly: true}" +
			");\n";

		// 格式化缩进：保留原有缩进结构，整体向右缩进 4 格
		// 去除首尾空白字符即可，无需额外处理空行
		const formatted = script.trim();
		return "<%*\n" + formatted + "\n_%>";
	}

	static parse(content: string): {
		platform: Platform | null;
		rootSettings: Record<string, string>;
		vaultSettings: SettingMap;
		folderSettings: FetchFolderSetting[];
	} {
		let platform: Platform | null = null;
		let rootSettings: Record<string, string> = {};
		let vaultSettings: SettingMap = {};

		let folderSettings: FetchFolderSetting[] = [];

		// 1. Detect Platform
		const platformMatch = content.match(/await tp\.user\.ObSync(\w+)\(/);
		if (platformMatch && platformMatch[1]) {
			const parsedPlatform = platformMatch[1] as Platform;
			if (
				[
					"Airtable",
					"Notion",
					"Feishu",
					"Vika",
					"Lark",
					"WPS",
					"Ding",
					"Baserow",
					"NocoDB",
				].includes(parsedPlatform)
			) {
				platform = parsedPlatform;
			}
		}

		if (!platform)
			return { platform, rootSettings, vaultSettings, folderSettings };

		// 2. Extract Main Config Object
		const varName = platform.toLowerCase();
		const configBlockRegex = new RegExp(
			`const ${varName}\\s*=\\s*\\{`,
			"m",
		);

		const match = content.match(configBlockRegex);

		if (match) {
			const startObj = match.index! + match[0].length - 1; // index of '{'

			const endObj = this.findMatchingBracket(content, startObj);

			if (endObj !== -1) {
				const configStr = content.substring(startObj, endObj + 1);

				// Sanitize template literals to strings to avoid ReferenceError
				// Replace `...` with "..." and escape internal quotes/newlines
				const sanitizedConfig = configStr.replace(
					/`([\s\S]*?)`/g,
					(match: string, p1: string) => {
						return (
							'"' +
							p1.replace(/"/g, '\\"').replace(/\n/g, "\\n") +
							'"'
						);
					},
				);

				try {
					// Parse the sanitized object string. The argument is a
					// trusted, already-sanitized configuration fragment.
					// 解析的是已清洗的受信任配置片段，故保留 new Function。
					const configObj = (
						// eslint-disable-next-line @typescript-eslint/no-implied-eval
						new Function(
							"return " + sanitizedConfig,
						) as () => ParsedScriptConfig
					)();

					// Extract Folder Settings (tables)
					if (Array.isArray(configObj.tables)) {
						folderSettings = configObj.tables;
					}

					// Extract Vault Settings (syncSettings)
					if (
						configObj.syncSettings &&
						typeof configObj.syncSettings === "object"
					) {
						vaultSettings = configObj.syncSettings;
					}

					// Extract Root Settings
					const rootKeys = FETCH_OPTIONS.filter(
						(o) => o.level === "Root",
					).map((o) => o.name);

					for (const key in configObj) {
						if (key === "tables") continue;

						if (rootKeys.includes(key)) {
							const val = configObj[key];
							if (typeof val === "string") {
								// If it's a template variable reference (e.g. "${apiKey}"), don't import it as a value
								// because the generator will supply the default variable reference if the field is empty.
								if (val.includes("${")) continue;
								rootSettings[key] = val;
							} else if (val !== undefined && val !== null) {
								rootSettings[key] = settingValueToString(val);
							}
						}
					}
				} catch (e) {
					// console.error("Failed to parse configuration object", e);
					new Notice(
						"Warning: could not parse configuration from template.",
					);
				}
			}
		}

		return { platform, rootSettings, vaultSettings, folderSettings };
	}

	private static findMatchingBracket(text: string, start: number): number {
		let count = 0;
		const open = text[start];
		const close = open === "[" ? "]" : "}";

		for (let i = start; i < text.length; i++) {
			if (text[i] === open) count++;
			else if (text[i] === close) count--;

			if (count === 0) return i;
		}
		return -1;
	}

	private static indentMultiline(str: string, spaces: string): string {
		return str
			.split("\n")
			.map((line, i) => (i === 0 ? line : spaces + line))
			.join("\n");
	}
}
