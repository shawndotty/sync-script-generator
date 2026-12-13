import { App, Modal, Setting, ButtonComponent, Notice } from "obsidian";
import { SUPPORTED_PLATFORMS } from "../models/platform-registry";
import { migratePreset, previewPresetMigration } from "../models/preset-normalize";
import type { ConfigPreset, FetchConfigPreset, Platform } from "../types/types";

export class PresetMigrationModal extends Modal {
	private source: ConfigPreset | FetchConfigPreset;
	private type: "Sync" | "Fetch";
	private onMigrate: (preset: ConfigPreset | FetchConfigPreset) => void;
	private target: Platform;
	private name: string;
	private previewEl: HTMLElement;

	constructor(app: App, source: ConfigPreset | FetchConfigPreset, type: "Sync" | "Fetch", onMigrate: (preset: ConfigPreset | FetchConfigPreset) => void) {
		super(app);
		this.source = source;
		this.type = type;
		this.onMigrate = onMigrate;
		this.target = source.platform;
		this.name = `${source.name}-迁移`;
	}

	onOpen() {
		this.titleEl.setText("迁移到平台");
		this.contentEl.empty();
		new Setting(this.contentEl).setName("新预设名").addText((text) => {
			text.setValue(this.name).onChange((value) => { this.name = value; });
		});
		new Setting(this.contentEl).setName("目标平台").addDropdown((dropdown) => {
			dropdown.addOptions(Object.fromEntries(SUPPORTED_PLATFORMS.map((p) => [p, p])));
			dropdown.setValue(this.target).onChange((value) => { this.target = value as Platform; this.renderPreview(); });
		});
		this.previewEl = this.contentEl.createDiv();
		const actionsEl = this.contentEl.createDiv({ cls: "ssg-modal-actions" });
		new ButtonComponent(actionsEl).setButtonText("确认迁移到平台").setCta().onClick(() => {
			if (!this.name.trim()) { new Notice("请输入预设名"); return; }
			try {
				const migrated = migratePreset(this.source, this.target, this.type, this.name.trim());
				this.onMigrate(migrated);
				this.close();
			} catch (error) { new Notice(String(error)); }
		});
		this.renderPreview();
	}

	private renderPreview() {
		this.previewEl.empty();
		this.previewEl.createEl("p", { text: "字段映射预览（根凭据不会跨平台搬运）" });
		const list = this.previewEl.createEl("ul");
		for (const row of previewPresetMigration(this.source, this.target, this.type)) {
			list.createEl("li", { text: `${row.field}：${row.action}（原值 ${JSON.stringify(row.source)}）` });
		}
	}
}
