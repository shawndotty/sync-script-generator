import { javascriptLanguage } from "@codemirror/lang-javascript";
import type { SyntaxNode, Tree } from "@lezer/common";
import type { Platform, SettingMap } from "../types/types";
import { getAttachmentKey, isAttachmentPlatform, normalizePlatformName, SUPPORTED_PLATFORMS, type AttachmentPlatform } from "../models/platform-registry";
import { SYNC_OPTIONS } from "../models/constants";
import { FETCH_OPTIONS } from "../models/constantsFetch";
import { getGlobalAttachmentKey, isAttachmentField, isGlobalSettingSource, normalizeAttachmentSettings, normalizeAttachmentValue } from "../models/attachment-settings";
import type { GlobalSettingValueSource } from "../types/types";

export interface SourceRange { start: number; end: number }
export interface TemplateSource {
	path: string;
	content: string;
	hash: string;
	mtime: number;
	size: number;
	managedRange?: SourceRange;
	configRange?: SourceRange;
}
export interface ParsedConfig {
	platform: (typeof SUPPORTED_PLATFORMS)[number];
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: Record<string, unknown>[];
	source: TemplateSource;
	warnings: string[];
	unsafeUpdate: boolean;
}
export type ParseConfigResult =
	| ({ ok: true } & ParsedConfig)
	| { ok: false; platform: null; rootSettings: Record<string, never>; vaultSettings: Record<string, never>; folderSettings: []; error: string; code: string };

export function hashContent(content: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < content.length; i++) {
		hash ^= content.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, "0");
}

export function createTemplateSource(path: string, content: string, mtime: number): TemplateSource {
	return { path, content, hash: hashContent(content), mtime, size: content.length };
}

export function getManagedRange(content: string): SourceRange | undefined {
	const begin = content.indexOf("// SSG:BEGIN CONFIG");
	if (begin < 0) return undefined;
	const end = content.indexOf("// SSG:END CONFIG", begin);
	if (end < 0) return undefined;
	const after = content.indexOf("\n", end);
	return { start: begin, end: after < 0 ? content.length : after + 1 };
}

class UnsupportedValue extends Error {}

function decodeString(raw: string): string {
	if (raw.startsWith('"')) return JSON.parse(raw) as string;
	return raw.slice(1, -1).replace(/\\(['\\nrt])/g, (_all, char: string) =>
		({ "'": "'", "\\": "\\", n: "\n", r: "\r", t: "\t" })[char] ?? char);
}

interface ValueContext {
	/** 只有进入附件白名单字段时才设置；Root 与普通模板字符串不携带 field。 */
	field?: string;
	level: "Vault" | "Folder";
	platform: Platform;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 只识别默认模板使用的三种全局引用形状；不执行、不求值、不接受任意表达式。 */
function parseGlobalAttachmentExpression(raw: string, field: string | undefined, level: ValueContext["level"], platform: Platform): GlobalSettingValueSource | undefined {
	if (!field || !isAttachmentField(field) || level !== "Vault" || !isAttachmentPlatform(platform)) return undefined;
	const key = getGlobalAttachmentKey(field, platform);
	if (!key) return undefined;
	const variable = "\\$\\{" + escapeRegExp(key) + "\\}";
	let pattern: RegExp | undefined;
	if (field === "attachmentSync") pattern = new RegExp("^`" + variable + "`\\s*===\\s*\"true\"$");
	else if (field === "attachmentExtensions") pattern = new RegExp("^`\\$\\{" + escapeRegExp(key) + "\\s*\\|\\|\\s*\"pdf,png,jpg,jpeg\"\\}`$");
	else if (field === "attachmentFieldName") pattern = new RegExp("^`" + variable + "`$");
	if (!pattern || !pattern.test(raw.trim())) return undefined;
	return { kind: "globalSetting", key };
}

function evaluateValue(node: SyntaxNode, source: string, context?: ValueContext): unknown {
	const raw = source.slice(node.from, node.to);
	if (context?.field) {
		const globalSource = parseGlobalAttachmentExpression(raw, context.field, context.level, context.platform);
		if (globalSource) return globalSource;
		if (node.name === "TemplateString" && node.getChild("Interpolation")) throw new UnsupportedValue(`不支持的附件动态表达式：${raw.slice(0, 60)}`);
	}
	switch (node.name) {
		case "String": return decodeString(raw);
		case "Number": return Number(raw);
		case "BooleanLiteral": return raw === "true";
		case "null": return null;
		case "TemplateString": {
			if (node.getChild("Interpolation")) return raw;
			return raw.slice(1, -1).replace(/\\([`\\$])/g, "$1");
		}
		case "UnaryExpression": {
			const op = node.getChild("ArithOp");
			if (!op || source.slice(op.from, op.to) !== "-") throw new UnsupportedValue(`不支持的一元表达式：${raw}`);
			const value = evaluateValue(node.lastChild!, source, context);
			if (typeof value !== "number") throw new UnsupportedValue("负号只能用于数字");
			return -value;
		}
		case "ArrayExpression": {
			const result: unknown[] = [];
			for (let child = node.firstChild; child; child = child.nextSibling) {
				if ([",", "[", "]", "LineComment", "BlockComment"].includes(child.name)) continue;
				if (child.name === "Spread") throw new UnsupportedValue("不支持展开表达式");
				result.push(evaluateValue(child, source, context));
			}
			return result;
		}
		case "ObjectExpression": {
			const result: Record<string, unknown> = {};
			const level = context?.level ?? "Vault";
			for (let child = node.firstChild; child; child = child.nextSibling) {
				if (["{", "}", ",", "LineComment", "BlockComment"].includes(child.name)) continue;
				if (child.name === "Spread" || (child.name === "Property" && child.firstChild?.name === "Spread")) {
					const spreadContext: ValueContext = context?.field ? context : { field: "attachmentFieldName", level: context?.level ?? "Vault", platform: context?.platform ?? "Airtable" };
					if (spreadContext.field !== "attachmentFieldName" || spreadContext.level !== "Vault") throw new UnsupportedValue(`不支持展开表达式：${spreadContext.field}`);
					const expression = child.name === "Property" ? child.getChild("ParenthesizedExpression")?.getChild("ConditionalExpression") : child.nextSibling?.name === "ParenthesizedExpression" ? child.nextSibling.getChild("ConditionalExpression") : undefined;
					if (!expression || expression.name !== "ConditionalExpression") throw new UnsupportedValue("不支持的条件展开");
					const parts: SyntaxNode[] = [];
					for (let part = expression.firstChild; part; part = part.nextSibling) parts.push(part);
					if (parts.length !== 5 || parts[0]?.name !== "VariableName" || parts[1]?.name !== "LogicOp" || parts[2]?.name !== "ObjectExpression" || parts[3]?.name !== "LogicOp" || parts[4]?.name !== "ObjectExpression") throw new UnsupportedValue("不支持的条件展开");
					const key = getAttachmentKey(spreadContext.platform as AttachmentPlatform, "attachmentFieldName");
					if (spreadContext.field !== "attachmentFieldName" || source.slice(parts[0].from, parts[0].to) !== key || source.slice(parts[1].from, parts[1].to) !== "?" || source.slice(parts[3].from, parts[3].to) !== ":") throw new UnsupportedValue("条件展开的变量或运算符无效");
					if (source.slice(parts[4].from, parts[4].to).replace(/\s/g, "") !== "{}") throw new UnsupportedValue("条件展开的备用值必须为空对象");
					const members = parts[2].getChildren("Property");
					if (members.length !== 1 || parts[2].getChildren("Spread").length > 0) throw new UnsupportedValue("条件展开只能包含一个附件列名");
					const member = members[0]!;
					const memberKey = member.getChild("PropertyDefinition");
					if (!memberKey || source.slice(memberKey.from, memberKey.to) !== spreadContext.field || member.getChildren(":").length !== 1) throw new UnsupportedValue("条件展开的字段名无效");
					const valueNode = member.getChild(":")?.nextSibling;
					const sourceValue = valueNode ? evaluateValue(valueNode, source, spreadContext) : undefined;
					if (!isGlobalSettingSource(sourceValue) || sourceValue.key !== key) throw new UnsupportedValue("条件展开的全局引用无效");
					Object.assign(result, { [spreadContext.field]: sourceValue });
					continue;
				}
				if (child.name !== "Property") throw new UnsupportedValue(`不支持的对象成员：${child.name}`);
				const keyNode = child.firstChild;
				if (!keyNode || !["PropertyDefinition", "VariableName", "String", "Number"].includes(keyNode.name)) throw new UnsupportedValue(`不支持计算属性名：${keyNode?.name} ${keyNode ? source.slice(keyNode.from, keyNode.to) : ""}`);
				const key = ["String", "Number"].includes(keyNode.name) ? String(evaluateValue(keyNode, source)) : source.slice(keyNode.from, keyNode.to).replace(/:\s*$/, "");
				const valueNode = child.getChild(":")?.nextSibling;
				if (!valueNode) throw new UnsupportedValue("不支持对象简写");
				const propertyLevel = key === "syncSettings" || key === "tables" ? "Vault" : level;
				const platform = context?.platform ?? "Airtable";
				const childContext: ValueContext = node.parent?.name === "Property" && key === "syncSettings"
					? { level: propertyLevel, platform }
					: context ?? { level: propertyLevel, platform };
				result[key] = evaluateValue(valueNode, source, isAttachmentField(key) ? { ...childContext, field: key, level: propertyLevel } : childContext);
			}
			return result;
		}
		default: throw new UnsupportedValue(`不支持的配置表达式：${raw.slice(0, 60)}`);
	}
}

function walk(node: SyntaxNode, visit: (node: SyntaxNode) => void): void {
	visit(node);
	for (let child = node.firstChild; child; child = child.nextSibling) walk(child, visit);
}

function findConfig(tree: Tree, source: string, platform: string): { object: SyntaxNode; range: SourceRange } {
	let found: SyntaxNode | null = null;
	walk(tree.topNode, (node) => {
		if (found || node.name !== "VariableDefinition") return;
		if (source.slice(node.from, node.to) !== platform.toLowerCase()) return;
		const declaration = node.parent;
		if (declaration?.name !== "VariableDeclaration" || declaration.getChild("const") === null) return;
		const equals = declaration.getChild("Equals");
		const object = equals?.nextSibling;
		if (object?.name !== "ObjectExpression") return;
		found = object;
	});
	if (!found) throw new UnsupportedValue("找不到对应平台的配置对象");
	const object = found as SyntaxNode;
	return { object, range: { start: object.from, end: object.to } };
}

export function parseConfigContent(content: string, path: string, mtime: number, type: "Sync" | "Fetch"): ParseConfigResult {
	const fail = (code: string, error: string): ParseConfigResult => ({ ok: false, platform: null, rootSettings: {}, vaultSettings: {}, folderSettings: [], code, error });
	const calls = [...content.matchAll(/await\s+tp\.user\.(ObSync\w+)\s*\(([\s\S]*?)\);/g)];
	if (calls.length === 0) return fail("UNSUPPORTED_PLATFORM", "未找到支持的 ObSync 调用");
	const call = calls[0]!;
	const rawPlatformName = call[1]?.slice(6);
	const platformName = normalizePlatformName(rawPlatformName);
	if (!platformName) return fail("UNSUPPORTED_PLATFORM", `不支持的平台：${rawPlatformName ?? "未知"}`);
	const platform = platformName;
	if (calls.length > 1) return fail("AMBIGUOUS", "模板包含多个 ObSync 调用，无法安全识别");
	const isFetch = /fetchOnly\s*:\s*true/.test(call[2] ?? "");
	if ((type === "Fetch") !== isFetch) return fail("TYPE_MISMATCH", type === "Fetch" ? "该模板不是 Fetch 脚本" : "该模板是 Fetch 脚本，请在 Fetch 视图导入");

	let source = content;
	let contentOffset = 0;
	if (/^\s*<%[\s*]?/.test(source)) {
		const open = source.match(/^\s*<%(?:\*)?/);
		if (!open) return fail("MALFORMED", "Templater 标签格式错误");
		const close = source.lastIndexOf("_%>");
		if (close < 0) return fail("MALFORMED", "Templater 结束标签缺失");
		const prefix = open[0].length;
		contentOffset = prefix;
		source = source.slice(prefix, close);
	}
	const tree = javascriptLanguage.parser.parse(source);
	const syntaxErrors: string[] = [];
	walk(tree.topNode, (node) => { if (node.type.isError) syntaxErrors.push(node.name); });
	if (syntaxErrors.length) return fail("MALFORMED", "配置语法损坏");
	let object: SyntaxNode;
	try { object = findConfig(tree, source, platform).object; }
	catch (error) { return fail("MISSING_CONFIG", error instanceof Error ? error.message : String(error)); }
	let config: Record<string, unknown>;
	try { config = evaluateValue(object, source, { level: "Vault", platform }) as Record<string, unknown>; }
	catch (error) { return fail("UNSUPPORTED_VALUE", error instanceof Error ? error.message : String(error)); }
	if (!config || typeof config !== "object" || Array.isArray(config)) return fail("INVALID_CONFIG", "配置必须是对象");
	if (config.syncSettings !== undefined && (!config.syncSettings || typeof config.syncSettings !== "object" || Array.isArray(config.syncSettings))) return fail("INVALID_CONFIG", "syncSettings 必须是对象");
	if (config.tables !== undefined && !Array.isArray(config.tables)) return fail("INVALID_CONFIG", "tables 必须是数组");
	const pathKey = type === "Sync" ? "folderName" : "targetFolderPath";
	for (const folder of (config.tables as unknown[] | undefined) ?? []) {
		if (!folder || typeof folder !== "object" || Array.isArray(folder)) return fail("INVALID_CONFIG", "Folder 条目必须是对象");
		if (typeof (folder as Record<string, unknown>)[pathKey] !== "string") return fail("INVALID_CONFIG", `Folder 缺少 ${pathKey}`);
	}
	const rootSettings: Record<string, string> = {};
	let vaultSettings: SettingMap;
	const folders = (config.tables as Record<string, unknown>[] | undefined) ?? [];
	try {
		vaultSettings = normalizeAttachmentSettings(config.syncSettings as SettingMap ?? {}, platform, "Vault");
		for (const folder of folders) {
			for (const [key, value] of Object.entries(folder)) {
				if (isAttachmentField(key)) {
					const normalized = normalizeAttachmentValue(key, value, "Folder", platform);
					if (normalized === undefined) delete folder[key];
					else folder[key] = normalized;
				}
			}
		}
	} catch (error) { return fail("UNSUPPORTED_VALUE", error instanceof Error ? error.message : String(error)); }
	const knownRoot = new Set(["apiKey", "appID", "appSecret", "appKey", "accessToken", "wpsCliPath", "defaultWorkspaceID", "defaultBaseID", "defaultTableID", "defaultAppToken", "defaultFileID", "defaultSheetID", "defaultDataSourceID", "defaultViewID", "userID", "email", "password"]);
	const warnings: string[] = [];
	let unsafeUpdate = false;
	for (const [key, value] of Object.entries(config)) {
		if (["syncSettings", "tables"].includes(key)) continue;
		if (!knownRoot.has(key)) { unsafeUpdate = true; warnings.push(`未知 Root 字段：${key}`); continue; }
		if (typeof value === "string" && value.includes("${")) continue;
		rootSettings[key] = typeof value === "string" ? value : JSON.stringify(value);
	}
	const knownVault = new Set((type === "Sync" ? SYNC_OPTIONS : FETCH_OPTIONS).filter((option) => option.level === "Vault").map((option) => option.name));
	for (const key of Object.keys(vaultSettings)) {
		if (!knownVault.has(key)) { unsafeUpdate = true; warnings.push(`未知 Vault 字段：${key}`); }
	}
	const original: TemplateSource = {
		...createTemplateSource(path, content, mtime),
		configRange: { start: object.from + contentOffset, end: object.to + contentOffset },
		managedRange: getManagedRange(content),
	};
	return {
		ok: true, platform, rootSettings, vaultSettings,
		folderSettings: folders,
		source: original, warnings, unsafeUpdate,
	};
}
