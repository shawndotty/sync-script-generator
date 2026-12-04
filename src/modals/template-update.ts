import type { SourceRange, TemplateSource } from "../processors/parse-config";
import { hashContent } from "../processors/parse-config";

export const MANAGED_BEGIN = "// SSG:BEGIN CONFIG";
export const MANAGED_END = "// SSG:END CONFIG";

export function wrapManagedConfig(config: string): string {
	return `${MANAGED_BEGIN}\n${config}\n${MANAGED_END}\n`;
}

export type MergeResult =
	| { ok: true; content: string }
	| { ok: false; code: "CONFLICT" | "UNMANAGED" | "EDITOR_EDIT" };

/** 纯函数：只替换托管区间；任何磁盘变化或块外编辑都不静默吞掉。 */
export function mergeManagedConfig(original: string, generated: string, current: string, source: TemplateSource | null): MergeResult {
	const expected = source?.hash ?? hashContent(original);
	if (hashContent(current) !== expected) return { ok: false, code: "CONFLICT" };
	const range = source?.managedRange;
	if (!range) {
		const detected = locateManagedRange(original);
		if (!detected) return { ok: false, code: "UNMANAGED" };
		const config = extractGeneratedConfig(generated);
		if (config === null) return { ok: false, code: "UNMANAGED" };
		return replaceRange(original, current, detected.start, detected.end, wrapManagedConfig(config));
	}
	const generatedConfig = extractGeneratedConfig(generated);
	if (generatedConfig === null) return { ok: false, code: "UNMANAGED" };
	return replaceRange(original, current, range.start, range.end, wrapManagedConfig(generatedConfig));
}

export function locateManagedRange(content: string): SourceRange | undefined {
	const start = content.indexOf(MANAGED_BEGIN);
	if (start < 0) return undefined;
	const end = content.indexOf(MANAGED_END, start);
	if (end < 0) return undefined;
	const newline = content.indexOf("\n", end);
	return { start, end: newline < 0 ? content.length : newline + 1 };
}

export function extractGeneratedConfig(generated: string): string | null {
	const range = locateManagedRange(generated);
	if (!range) return null;
	return generated.slice(range.start + MANAGED_BEGIN.length + 1, range.end - MANAGED_END.length - 1).replace(/\n$/, "");
}

function replaceRange(original: string, current: string, start: number, end: number, replacement: string): MergeResult {
	if (original.slice(start, end) !== current.slice(start, end)) return { ok: false, code: "CONFLICT" };
	return { ok: true, content: current.slice(0, start) + replacement + current.slice(end) };
}

export function hasOutsideManagedEdit(original: string, edited: string, source: TemplateSource | null): boolean {
	const range = source?.managedRange ?? (source ? undefined : locateManagedRange(original));
	if (!range) return true;
	return original.slice(0, range.start) !== edited.slice(0, range.start)
		|| original.slice(range.end) !== edited.slice(edited.length - (original.length - range.end));
}
