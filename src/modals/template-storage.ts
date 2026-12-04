import { App, TFile } from "obsidian";
import type { TemplateSource } from "../processors/parse-config";
import { hashContent } from "../processors/parse-config";
import { locateManagedRange } from "./template-update";

export class TemplateUpdateError extends Error {
	constructor(public code: string, message: string) { super(message); }
}

/** 备份成功后执行基于预期内容的原子写入，返回更新后的来源快照。 */
export async function updateTemplateFile(app: App, file: TFile, source: TemplateSource, content: string, mtime: number): Promise<TemplateSource> {
	const current = await app.vault.read(file);
	if (hashContent(current) !== source.hash) throw new TemplateUpdateError("CONFLICT", "模板已被外部修改，未写入");
	const directory = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
	const backupFolder = directory ? `${directory}/.ssg-backups` : ".ssg-backups";
	const adapter = app.vault.adapter;
	if (!(await adapter.exists(backupFolder))) await adapter.mkdir(backupFolder);
	const backupPath = `${backupFolder}/${file.basename}-${Date.now()}.md`;
	await adapter.write(backupPath, current);
	let written = content;
	if (typeof app.vault.process === "function") {
		written = await app.vault.process(file, (latest) => {
			if (latest !== current) throw new TemplateUpdateError("CONFLICT", "模板在写入前被外部修改，未写入");
			return content;
		});
	} else {
		const latest = await app.vault.read(file);
		if (hashContent(latest) !== source.hash) throw new TemplateUpdateError("CONFLICT", "模板在写入前被外部修改，未写入");
		await app.vault.modify(file, content);
	}
	return { path: file.path, content: written, hash: hashContent(written), mtime, size: written.length, managedRange: locateManagedRange(written), configRange: source.configRange };
}
