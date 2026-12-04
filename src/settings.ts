import { App, PluginSettingTab, Setting, TFile } from "obsidian";
import SyncScriptGeneratorPlugin from "./main";
import { ConfigPreset, FetchConfigPreset, Platform } from "./types/types";
import { ImportModal } from "./modals/ImportModal";
import { t, TranslationKey } from "./lang/helpers";
import { TabbedSettings } from "ui/tabbed-settings";
import { FolderPickerModal } from "ui/pickers/folder-picker";
import { SUPPORTED_PLATFORMS } from "./models/platform-registry";
import type { GeneratorDraft } from "./services/draft-service";
import { IotoSettingsService } from "./services/ioto-settings-services";
import { TemplaterServices } from "./services/templater-services";
import { normalizePrefix, templateSearchRoots } from "./services/template-path-services";

export interface SyncScriptGeneratorSettings {
	mySetting: string;
	presets: ConfigPreset[];
	fetchPresets: FetchConfigPreset[];
	syncDraft?: GeneratorDraft;
	fetchDraft?: GeneratorDraft;
	syncPlatform: "IOTO" | "obSyncWithMDB";
	syncTemplateFolder: string;
	fetchTemplateFolder: string;
	scriptPrependContent: string;
	defaultSyncTemplateAirtable: string;
	defaultSyncTemplateFeishu: string;
	defaultSyncTemplateVika: string;
	defaultSyncTemplateLark: string;
	defaultSyncTemplateWPS: string;
	defaultSyncTemplateDing: string;
	defaultFetchTemplateAirtable: string;
	defaultFetchTemplateFeishu: string;
	defaultFetchTemplateVika: string;
	defaultFetchTemplateLark: string;
	defaultFetchTemplateWPS: string;
	defaultFetchTemplateDing: string;
	defaultSyncTemplateBaserow: string;
	defaultFetchTemplateBaserow: string;
	defaultSyncTemplateNocoDB: string;
	defaultFetchTemplateNocoDB: string;
	defaultSyncTemplateNotion: string;
	defaultFetchTemplateNotion: string;
}

export const DEFAULT_SETTINGS: SyncScriptGeneratorSettings = {
	mySetting: "default",
	presets: [],
	fetchPresets: [],
	syncPlatform: "IOTO",
	syncTemplateFolder: "",
	fetchTemplateFolder: "",
	scriptPrependContent: "",
	defaultSyncTemplateAirtable: "",
	defaultSyncTemplateFeishu: "",
	defaultSyncTemplateVika: "",
	defaultSyncTemplateLark: "",
	defaultSyncTemplateWPS: "",
	defaultSyncTemplateDing: "",
	defaultFetchTemplateAirtable: "",
	defaultFetchTemplateFeishu: "",
	defaultFetchTemplateVika: "",
	defaultFetchTemplateLark: "",
	defaultFetchTemplateWPS: "",
	defaultFetchTemplateDing: "",
	defaultSyncTemplateBaserow: "",
	defaultFetchTemplateBaserow: "",
	defaultSyncTemplateNocoDB: "",
	defaultFetchTemplateNocoDB: "",
	defaultSyncTemplateNotion: "",
	defaultFetchTemplateNotion: "",
};

export class SyncScriptGeneratorSettingTab extends PluginSettingTab {
	plugin: SyncScriptGeneratorPlugin;
	private currentTabIndex = 0;

	private readonly platformSettingsMap: Record<
		Platform,
		keyof Pick<
			SyncScriptGeneratorSettings,
			| "defaultSyncTemplateAirtable"
			| "defaultSyncTemplateFeishu"
			| "defaultSyncTemplateVika"
			| "defaultSyncTemplateLark"
			| "defaultSyncTemplateWPS"
			| "defaultSyncTemplateDing"
			| "defaultSyncTemplateBaserow"
			| "defaultSyncTemplateNocoDB"
			| "defaultSyncTemplateNotion"
		>
	> = {
		Airtable: "defaultSyncTemplateAirtable",
		Feishu: "defaultSyncTemplateFeishu",
		Vika: "defaultSyncTemplateVika",
		Lark: "defaultSyncTemplateLark",
		WPS: "defaultSyncTemplateWPS",
		Ding: "defaultSyncTemplateDing",
		Baserow: "defaultSyncTemplateBaserow",
		NocoDB: "defaultSyncTemplateNocoDB",
		Notion: "defaultSyncTemplateNotion",
	};

	private readonly fetchPlatformSettingsMap: Record<
		Platform,
		keyof Pick<
			SyncScriptGeneratorSettings,
			| "defaultFetchTemplateAirtable"
			| "defaultFetchTemplateFeishu"
			| "defaultFetchTemplateVika"
			| "defaultFetchTemplateLark"
			| "defaultFetchTemplateWPS"
			| "defaultFetchTemplateDing"
			| "defaultFetchTemplateBaserow"
			| "defaultFetchTemplateNocoDB"
			| "defaultFetchTemplateNotion"
		>
	> = {
		Airtable: "defaultFetchTemplateAirtable",
		Feishu: "defaultFetchTemplateFeishu",
		Vika: "defaultFetchTemplateVika",
		Lark: "defaultFetchTemplateLark",
		WPS: "defaultFetchTemplateWPS",
		Ding: "defaultFetchTemplateDing",
		Baserow: "defaultFetchTemplateBaserow",
		NocoDB: "defaultFetchTemplateNocoDB",
		Notion: "defaultFetchTemplateNotion",
	};

	private readonly platforms: Platform[] = [...SUPPORTED_PLATFORMS];

	constructor(app: App, plugin: SyncScriptGeneratorPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	private setTemplatePath(platform: Platform, path: string): void {
		const key = this.platformSettingsMap[platform];
		this.plugin.settings[key] = path;
	}

	private getTemplatePath(platform: Platform): string {
		const key = this.platformSettingsMap[platform];
		return this.plugin.settings[key] || "";
	}

	private setFetchTemplatePath(platform: Platform, path: string): void {
		const key = this.fetchPlatformSettingsMap[platform];
		this.plugin.settings[key] = path;
	}

	private getFetchTemplatePath(platform: Platform): string {
		const key = this.fetchPlatformSettingsMap[platform];
		return this.plugin.settings[key] || "";
	}

	display(): void {
		const { containerEl } = this;

		containerEl.empty();

		const tabbedSettings = new TabbedSettings(containerEl);

		const tabConfigs: Array<{
			title: TranslationKey;
			renderMethod: (content: HTMLElement) => void;
		}> = [
			{
				title: "BASIC_SETTINGS",
				renderMethod: (content: HTMLElement) =>
					this.renderBasicSettings(content),
			},
			{
				title: "SETTINGS_DEFAULT_SYNC_TEMPLATES_TITLE",
				renderMethod: (content: HTMLElement) =>
					this.renderSyncSettings(content),
			},
			{
				title: "SETTINGS_DEFAULT_FETCH_TEMPLATES_TITLE",
				renderMethod: (content: HTMLElement) =>
					this.renderFetchSettings(content),
			},
		];
		tabConfigs.forEach((config) => {
			const title =
				t(config.title) === config.title ? config.title : t(config.title);
			tabbedSettings.addTab(title, config.renderMethod);
		});
		tabbedSettings.activateTab(this.currentTabIndex);
	}

	private renderBasicSettings(containerEl: HTMLElement) {
		// Sync Platform Setting
		new Setting(containerEl)
			.setName(t("SETTINGS_SYNC_PLATFORM_NAME"))
			.setDesc(t("SETTINGS_SYNC_PLATFORM_DESC"))
			.addDropdown((dropdown) => {
				dropdown
					.addOption("IOTO", "IOTO")
					.addOption("obSyncWithMDB", "Ob sync with mdb")
					.setValue(this.plugin.settings.syncPlatform || "IOTO")
					.onChange(async (value: "IOTO" | "obSyncWithMDB") => {
						this.plugin.settings.syncPlatform = value;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName(t("SETTINGS_SYNC_TEMPLATE_FOLDER_NAME"))
			.setDesc(t("SETTINGS_SYNC_TEMPLATE_FOLDER_DESC"))
			.addText((text) => {
				text.setPlaceholder(
					t("SETTINGS_SYNC_TEMPLATE_FOLDER_PLACEHOLDER"),
				)
					.setValue(this.plugin.settings.syncTemplateFolder || "")
					.onChange(async (value) => {
						this.plugin.settings.syncTemplateFolder = value;
						await this.plugin.saveSettings();
					});
				text.inputEl.setCssProps({ width: "100%" });
			})
			.addButton((button) => {
				button.setIcon("folder").onClick(() => {
					new FolderPickerModal(
						this.app,
						(selectedFolder) => {
							this.plugin.settings.syncTemplateFolder =
								selectedFolder.path;
							void this.plugin.saveSettings();
							this.currentTabIndex = 0;
							this.display();
						},
						"IOTO" === this.plugin.settings.syncPlatform
							? ["Templater", "Templates"]
							: ["OBSyncDB", "Sync"],
					).open();
				});
			});

		new Setting(containerEl)
			.setName(t("SETTINGS_FETCH_TEMPLATE_FOLDER_NAME"))
			.setDesc(t("SETTINGS_FETCH_TEMPLATE_FOLDER_DESC"))
			.addText((text) => {
				text.setPlaceholder(
					t("SETTINGS_FETCH_TEMPLATE_FOLDER_PLACEHOLDER"),
				)
					.setValue(this.plugin.settings.fetchTemplateFolder || "")
					.onChange(async (value) => {
						this.plugin.settings.fetchTemplateFolder = value;
						await this.plugin.saveSettings();
					});
				text.inputEl.setCssProps({ width: "100%" });
			})
			.addButton((button) => {
				button.setIcon("folder").onClick(() => {
					new FolderPickerModal(
						this.app,
						(selectedFolder) => {
							this.plugin.settings.fetchTemplateFolder =
								selectedFolder.path;
							void this.plugin.saveSettings();
							this.currentTabIndex = 0;
							this.display();
						},
						"IOTO" === this.plugin.settings.syncPlatform
							? ["Templater", "Templates"]
							: ["OBSyncDB", "Fetch"],
					).open();
				});
			});

		new Setting(containerEl)
			.setName(t("SETTINGS_SCRIPT_PREPEND_CONTENT_NAME"))
			.setDesc(t("SETTINGS_SCRIPT_PREPEND_CONTENT_DESC"))
			.addTextArea((text) => {
				text.setPlaceholder(
					t("SETTINGS_SCRIPT_PREPEND_CONTENT_PLACEHOLDER"),
				)
					.setValue(this.plugin.settings.scriptPrependContent || "")
					.onChange(async (value) => {
						this.plugin.settings.scriptPrependContent = value;
						await this.plugin.saveSettings();
					});
				text.inputEl.setCssProps({ width: "100%" });
				text.inputEl.rows = 4;
			});
	}

	/** 导入/浏览时同时扫描 MyIOTO 与 <前缀>IOTO，让分流后的新模板可见。 */
	private resolveSearchRoots(): string[] {
		const ioto = new IotoSettingsService(this.app);
		return templateSearchRoots({
			templaterRoot: new TemplaterServices(this.app).getTemplatesFolder(),
			frameworkRoot: ioto.getFrameworkPath(),
			prefix: normalizePrefix(ioto.getUserTemplatePrefix()),
		});
	}

	private renderSyncSettings(containerEl: HTMLElement) {
		new Setting(containerEl)
			.setName(t("SETTINGS_DEFAULT_SYNC_TEMPLATES_TITLE"))
			.setHeading();

		containerEl.createEl("p", {
			text: t("SETTINGS_DEFAULT_SYNC_TEMPLATES_DESC"),
			cls: "setting-item-description ssg-setting-description",
		});

		this.platforms.forEach((platform) => {
			const currentValue = this.getTemplatePath(platform);

			new Setting(containerEl)
				.setName(
					t("SETTINGS_DEFAULT_TEMPLATE_NAME").replace(
						"${platform}",
						platform,
					),
				)
				.setDesc(
					t("SETTINGS_DEFAULT_TEMPLATE_DESC").replace(
						"${platform}",
						platform,
					),
				)
				.addText((text) => {
					text.setPlaceholder(
						t("SETTINGS_DEFAULT_TEMPLATE_PLACEHOLDER"),
					)
						.setValue(currentValue)
						.onChange(async (value) => {
							this.setTemplatePath(platform, value);
							await this.plugin.saveSettings();
						});
					text.inputEl.setCssProps({ width: "100%" });
				})
				.addButton((button) => {
					button
						.setButtonText(t("SETTINGS_BTN_BROWSE"))
						.setIcon("file")
						.onClick(() => {
							new ImportModal(
								this.app,
							(file: TFile) => {
								void (async () => {
									this.setTemplatePath(platform, file.path);
									await this.plugin.saveSettings();
									this.currentTabIndex = 1;
									this.display(); // Refresh to show updated value
								})();
							},
						{ platform, type: "Sync" },
					this.plugin.settings.syncTemplateFolder,
					this.resolveSearchRoots(),
				).open();
						});
				})
				.addExtraButton((button) => {
					button
						.setIcon("refresh")
						.setTooltip(t("SETTINGS_TOOLTIP_CLEAR"))
						.onClick(async () => {
							this.setTemplatePath(platform, "");
							await this.plugin.saveSettings();
							this.currentTabIndex = 1;
							this.display(); // Refresh to show updated value
						});
				});
		});
	}

	private renderFetchSettings(containerEl: HTMLElement) {
		new Setting(containerEl)
			.setName(t("SETTINGS_DEFAULT_FETCH_TEMPLATES_TITLE"))
			.setHeading();

		containerEl.createEl("p", {
			text: t("SETTINGS_DEFAULT_FETCH_TEMPLATES_DESC"),
			cls: "setting-item-description ssg-setting-description",
		});

		this.platforms.forEach((platform) => {
			const currentValue = this.getFetchTemplatePath(platform);

			new Setting(containerEl)
				.setName(
					t("SETTINGS_DEFAULT_FETCH_TEMPLATE_NAME").replace(
						"${platform}",
						platform,
					),
				)
				.setDesc(
					t("SETTINGS_DEFAULT_FETCH_TEMPLATE_DESC").replace(
						"${platform}",
						platform,
					),
				)
				.addText((text) => {
					text.setPlaceholder(
						t("SETTINGS_DEFAULT_TEMPLATE_PLACEHOLDER"),
					)
						.setValue(currentValue)
						.onChange(async (value) => {
							this.setFetchTemplatePath(platform, value);
							await this.plugin.saveSettings();
						});
					text.inputEl.setCssProps({ width: "100%" });
				})
				.addButton((button) => {
					button
						.setButtonText(t("SETTINGS_BTN_BROWSE"))
						.setIcon("file")
						.onClick(() => {
							new ImportModal(
								this.app,
							(file: TFile) => {
								void (async () => {
									this.setFetchTemplatePath(
										platform,
										file.path,
									);
									await this.plugin.saveSettings();
									this.currentTabIndex = 2;
									this.display(); // Refresh to show updated value
								})();
							},
						{ platform, type: "Fetch" },
					this.plugin.settings.fetchTemplateFolder,
					this.resolveSearchRoots(),
				).open();
						});
				})
				.addExtraButton((button) => {
					button
						.setIcon("refresh")
						.setTooltip(t("SETTINGS_TOOLTIP_CLEAR"))
						.onClick(async () => {
							this.setFetchTemplatePath(platform, "");
							await this.plugin.saveSettings();
							this.currentTabIndex = 2;
							this.display(); // Refresh to show updated value
						});
				});
		});
	}
}
