import {
	App,
	Modal,
	ButtonComponent,
	TextComponent,
	Notice,
} from "obsidian";
import {
	ConfigPreset,
	FolderSetting,
	Platform,
	SyncScriptSettings,
} from "../types/types";
import { t } from "../lang/helpers";

export class PresetSaveModal extends Modal {
	private presets: ConfigPreset[];
	private onSavePreset: (preset: ConfigPreset) => void;
	private currentSettings: SyncScriptSettings;

	constructor(
		app: App,
		presets: ConfigPreset[],
		currentSettings: SyncScriptSettings,
		onSavePreset: (preset: ConfigPreset) => void,
	) {
		super(app);
		this.presets = presets;
		this.currentSettings = currentSettings;
		this.onSavePreset = onSavePreset;
	}

	onOpen() {
		const { contentEl } = this;
		this.modalEl.addClass("mod-preset-manager"); // Reusing style for now
		contentEl.empty();
		this.titleEl.setText(t("PRESET_MANAGER_SAVE_TITLE"));
		contentEl.addClass("preset-manager-modal"); // Reusing style for now

		const saveSection = contentEl.createDiv({
			cls: "preset-save-section",
		});

		const saveContainer = saveSection.createDiv({
			cls: "preset-save-form",
		});
		const nameInput = new TextComponent(saveContainer);
		nameInput.inputEl.setCssProps({ width: "100%", marginBottom: "10px" });
		nameInput.setPlaceholder(t("PRESET_MANAGER_SAVE_PLACEHOLDER"));

		saveContainer.createEl("p", {
			text: `当前平台：${this.currentSettings.platform}（跨平台请使用“迁移预设”）`,
			attr: { style: "margin-bottom:10px" },
		});

		const saveButton = new ButtonComponent(saveContainer);
		saveButton.setButtonText(t("PRESET_MANAGER_SAVE_BTN")).setCta();
		saveButton.onClick(() => {
			const name = nameInput.getValue().trim();
			if (!name) {
				new Notice(t("PRESET_MANAGER_NOTICE_ENTER_NAME"));
				return;
			}

			// Check for duplicate name
			if (this.presets.some((p) => p.name === name)) {
				new Notice(t("PRESET_MANAGER_NOTICE_DUPLICATE"));
				return;
			}

			const preset: ConfigPreset = {
				id: Math.random().toString(36).slice(2, 11),
				name,
				platform: this.currentSettings.platform,
				rootSettings: { ...this.currentSettings.rootSettings },
				vaultSettings: { ...this.currentSettings.vaultSettings },
				folderSettings: JSON.parse(
					JSON.stringify(this.currentSettings.folderSettings),
				) as FolderSetting[], // Deep copy
				createdAt: Date.now(),
				updatedAt: Date.now(),
			};

			this.onSavePreset(preset);
			new Notice(
				t("PRESET_MANAGER_NOTICE_SAVED").replace("${name}", name),
			);
			this.close();
		});

		// Footer
		// const footer = contentEl.createDiv({ cls: "preset-modal-footer" });
		// new ButtonComponent(footer)
		// 	.setButtonText(t("PRESET_MANAGER_BTN_CLOSE"))
		// 	.onClick(() => this.close());
	}

	onClose() {
		this.contentEl.empty();
	}
}
