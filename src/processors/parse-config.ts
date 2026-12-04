import { javascriptLanguage } from "@codemirror/lang-javascript";
import type { SyntaxNode, Tree } from "@lezer/common";
import type { SettingMap } from "../types/types";
import { isSupportedPlatform, SUPPORTED_PLATFORMS } from "../models/platform-registry";
import { SYNC_OPTIONS } from "../models/constants";
import { FETCH_OPTIONS } from "../models/constantsFetch";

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
	managedRange?: SourceRange;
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

function evaluateValue(node: SyntaxNode, source: string): unknown {
	const raw = source.slice(node.from, node.to);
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
			const value = evaluateValue(node.lastChild!, source);
			if (typeof value !== "number") throw new UnsupportedValue("负号只能用于数字");
			return -value;
		}
		case "ArrayExpression": {
			const result: unknown[] = [];
			for (let child = node.firstChild; child; child = child.nextSibling) {
				if ([",", "[", "]", "LineComment", "BlockComment"].includes(child.name)) continue;
				if (child.name === "Spread") throw new UnsupportedValue("不支持展开表达式");
				result.push(evaluateValue(child, source));
			}
			return result;
		}
		case "ObjectExpression": {
			const result: Record<string, unknown> = {};
			for (let child = node.firstChild; child; child = child.nextSibling) {
				if (["{", "}", ",", "Spread", "LineComment", "BlockComment"].includes(child.name)) {
					if (child.name === "Spread") throw new UnsupportedValue("不支持展开表达式");
					continue;
				}
				if (child.name !== "Property") throw new UnsupportedValue(`不支持的对象成员：${child.name}`);
				const keyNode = child.firstChild;
				if (!keyNode || !["PropertyDefinition", "VariableName", "String", "Number"].includes(keyNode.name)) throw new UnsupportedValue("不支持计算属性名");
				const key = ["String", "Number"].includes(keyNode.name) ? String(evaluateValue(keyNode, source)) : source.slice(keyNode.from, keyNode.to);
				const valueNode = child.getChild(":")?.nextSibling;
				if (!valueNode) throw new UnsupportedValue("不支持对象简写");
				result[key] = evaluateValue(valueNode, source);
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
	const platformName = call[1]?.slice(6);
	if (!isSupportedPlatform(platformName)) return fail("UNSUPPORTED_PLATFORM", `不支持的平台：${platformName ?? "未知"}`);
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
	try { config = evaluateValue(object, source) as Record<string, unknown>; }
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
	const vaultSettings = { ...(config.syncSettings as SettingMap ?? {}) };
	const knownRoot = new Set(["apiKey", "appID", "appSecret", "appKey", "accessToken", "defaultWorkspaceID", "defaultBaseID", "defaultTableID", "defaultAppToken", "defaultFileID", "defaultSheetID", "defaultDataSourceID", "defaultViewID", "userID", "email", "password"]);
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
	};
	return {
		ok: true, platform, rootSettings, vaultSettings,
		folderSettings: (config.tables as Record<string, unknown>[] | undefined) ?? [],
		source: original, managedRange: getManagedRange(content), warnings, unsafeUpdate,
	};
}
