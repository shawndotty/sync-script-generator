import type { Platform } from "../types/types";

export interface TemplateScope {
	platform: Platform;
	type: "Sync" | "Fetch";
}

/** 模板语义写在文件名里：平台 + 工具 + -TP-，与 6078055 之后的旧行为一致。 */
export function matchTemplateScope(basename: string, scope: TemplateScope): boolean {
	const typeToken = scope.type === "Sync" ? "Sync" : "Fetch";
	return basename.includes(scope.platform) && basename.includes(typeToken) && basename.includes("-TP-");
}
