import {
	App,
	Modal,
	ButtonComponent,
	TextComponent,
	Notice,
} from "obsidian";
import {
	FetchConfigPreset,
	FolderSetting,
	Platform,
	FetchScriptSettings,
} from "../types/types";
import { t } from "../lang/helpers";

export class FetchPresetSaveModal extends Modal {
	private presets: FetchConfigPreset[];
	private onSavePreset: (preset: FetchConfigPreset) => void;
	private currentSettings: FetchScriptSettings;

	constructor(
		app: App,
		presets: FetchConfigPreset[],
		currentSettings: FetchScriptSettings,
		onSavePreset: (preset: FetchConfigPreset) => void,
	) {
		super(app);
		this.presets = presets;
		this.currentSettings = currentSettings;
		this.onSavePreset = onSavePreset;
	}

	onOpen() {
		const { contentEl } = this;
		this.modalEl.addClass("mod-preset-manager");
		this.titleEl.setText(t("FETCH_PRESET_MANAGER_SAVE_TITLE"));
		contentEl.empty();
		contentEl.addClass("preset-manager-modal");

		// contentEl.createEl("h2", { text: t("FETCH_PRESET_MANAGER_TITLE") });

		const saveSection = contentEl.createDiv({
			cls: "preset-save-section",
		});

		const saveContainer = saveSection.createDiv({
			cls: "preset-save-form",
		});
		const nameInput = new TextComponent(saveContainer);
		nameInput.inputEl.setCssProps({ width: "100%", marginBottom: "10px" });
		nameInput.setPlaceholder(t("FETCH_PRESET_MANAGER_SAVE_PLACEHOLDER"));

		saveContainer.createEl("p", {
			text: `当前平台：${this.currentSettings.platform}（跨平台请使用“迁移预设”）`,
			attr: { style: "margin-bottom:10px" },
		});

		const saveButton = new ButtonComponent(saveContainer);
		saveButton.setButtonText(t("FETCH_PRESET_MANAGER_SAVE_BTN")).setCta();
		saveButton.onClick(() => {
			const name = nameInput.getValue().trim();
			if (!name) {
				new Notice(t("FETCH_PRESET_MANAGER_NOTICE_ENTER_NAME"));
				return;
			}

			// Check for duplicate name
			if (this.presets.some((p) => p.name === name)) {
				new Notice(t("FETCH_PRESET_MANAGER_NOTICE_DUPLICATE"));
				return;
			}

			const preset: FetchConfigPreset = {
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
				t("FETCH_PRESET_MANAGER_NOTICE_SAVED").replace("${name}", name),
			);
			this.close();
		});

		// Footer
		// const footer = contentEl.createDiv({ cls: "preset-modal-footer" });
		// new ButtonComponent(footer)
		// 	.setButtonText(t("FETCH_PRESET_MANAGER_BTN_CLOSE"))
		// 	.onClick(() => this.close());
	}

	onClose() {
		this.contentEl.empty();
	}
}
