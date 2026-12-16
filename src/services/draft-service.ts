import { App, Notice, TFile } from "obsidian";
import type { SyncScriptGeneratorSettings } from "../settings";
import type { Platform, SettingMap } from "../types/types";
import { createTemplateSource, hashContent, type TemplateSource } from "../processors/parse-config";
import { validatePreset } from "../models/preset-normalize";

export interface GeneratorDraft {
	schemaVersion: 1;
	platform: Platform;
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: Record<string, unknown>[];
	editedAt: number;
	sourcePath?: string;
	sourceHash?: string;
}
export interface DraftState {
	platform: Platform;
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: Record<string, unknown>[];
}
export interface DraftHost<T extends DraftState> {
	app: App;
	settings: SyncScriptGeneratorSettings;
	save: () => Promise<void>;
	kind: "syncDraft" | "fetchDraft";
	getState(): T;
	applyDraft(draft: GeneratorDraft, source: TemplateSource | null): void;
	onSaveStateChange?: (saving: boolean) => void;
}

export class DraftController<T extends DraftState> {
	private timer: number | null = null;
	private dirty = false;
	private lastSaved = "";
	constructor(private host: DraftHost<T>) {}

	async start() {
		const draft = this.host.settings[this.host.kind];
		if (!draft || draft.schemaVersion !== 1 || !draft.platform) return;
		if (!validatePreset(draft, this.host.kind === "syncDraft" ? "Sync" : "Fetch").ok) {
			new Notice("编辑草稿包含无效附件设置，未恢复");
			return;
		}
		this.host.applyDraft(JSON.parse(JSON.stringify(draft)) as GeneratorDraft, null);
		if (draft.sourcePath && draft.sourceHash) {
			const file = this.host.app.vault.getAbstractFileByPath(draft.sourcePath);
			if (file instanceof TFile) {
				try {
					const content = await this.host.app.vault.read(file);
					if (hashContent(content) === draft.sourceHash) this.host.applyDraft(draft, createTemplateSource(file.path, content, file.stat.mtime));
				} catch { /* 读取失败仍保留表单草稿 */ }
			}
		}
		this.lastSaved = JSON.stringify(this.host.getState());
		this.host.onSaveStateChange?.(false);
		new Notice("已恢复上次编辑的草稿");
	}

	hasDirty(): boolean {
		return this.dirty || (!!this.lastSaved && JSON.stringify(this.host.getState()) !== this.lastSaved);
	}

	markDirty() {
		if (this.lastSaved && JSON.stringify(this.host.getState()) === this.lastSaved) return;
		this.dirty = true;
		this.host.onSaveStateChange?.(true);
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => { void this.flush(); }, 350);
	}

	async flush() {
		if (this.timer !== null) { window.clearTimeout(this.timer); this.timer = null; }
		if (!this.dirty) return;
		const state = this.host.getState();
		const previous = this.host.settings[this.host.kind];
		this.host.settings[this.host.kind] = { schemaVersion: 1, ...state, editedAt: Date.now(), sourcePath: previous?.sourcePath, sourceHash: previous?.sourceHash };
		await this.host.save();
		this.lastSaved = JSON.stringify(state);
		this.dirty = false;
		this.host.onSaveStateChange?.(false);
	}

	clear() {
		if (this.timer !== null) { window.clearTimeout(this.timer); this.timer = null; }
		delete this.host.settings[this.host.kind];
		this.dirty = false;
		this.lastSaved = JSON.stringify(this.host.getState());
		this.host.onSaveStateChange?.(false);
	}

	setSource(source: TemplateSource | null) {
		const draft = (this.host.settings[this.host.kind] ?? { schemaVersion: 1, ...this.host.getState(), editedAt: Date.now() }) as GeneratorDraft;
		this.host.settings[this.host.kind] = draft;
		if (source) { draft.sourcePath = source.path; draft.sourceHash = source.hash; }
		else { delete draft.sourcePath; delete draft.sourceHash; }
	}
}
