import { WorkspaceLeaf, Notice, TFile } from "obsidian";
import type { Platform, SyncOption, FolderSetting, ConfigPreset } from "../types/types";
import { SYNC_OPTIONS, GENERATOR_VIEW_TYPE } from "../models/constants";
import { ImportModal } from "../modals/ImportModal";
import { ScriptPreviewModal } from "../modals/ScriptPreviewModal";
import { ScriptEngine } from "../processors/ScriptEngine";
import { PresetLoadModal } from "../modals/PresetLoadModal";
import { PresetSaveModal } from "../modals/PresetSaveModal";
import { PresetMigrationModal } from "../modals/PresetMigrationModal";
import { normalizePreset } from "../models/preset-normalize";
import { checkExecutionAvailability, checkExecutionScriptFile, getExecutionWarnings } from "../services/execution-services";
import { confirmAction } from "../modals/ConfirmationModal";
import SyncScriptGeneratorPlugin from "../main";
import { t } from "../lang/helpers";
import { buildSyncGraphFromState } from "../models/relationship";
import { graphToMermaid } from "../utils/mermaid";
import { RelationshipDiagramModal } from "../modals/RelationshipDiagramModal";
import { GeneratorViewShell, type GeneratorUiConfig, type TemplateParseOutcome } from "../ui/generator-shell";

export class GeneratorView extends GeneratorViewShell<SyncOption, FolderSetting> {
	constructor(leaf: WorkspaceLeaf, plugin: SyncScriptGeneratorPlugin) {
		super(leaf, plugin, "Sync");
	}

	getViewType() {
		return GENERATOR_VIEW_TYPE;
	}

	getDisplayText() {
		return t("GENERATOR_VIEW_TITLE");
	}

	getIcon() {
		return "arrow-down-up";
	}

	protected getUiConfig(): GeneratorUiConfig<SyncOption> {
		return {
			kind: "Sync",
			viewTitle: t("GENERATOR_VIEW_TITLE"),
			headerHint: t("GENERATOR_UI_HEADER_HINT_SYNC"),
			platformsTitle: t("GENERATOR_VIEW_PLATFORMS_TITLE"),
			importTemplateLabel: t("GENERATOR_VIEW_BTN_IMPORT_TEMPLATE"),
			loadDefaultLabel: t("GENERATOR_VIEW_BTN_LOAD_DEFAULT"),
			presetsLabel: t("GENERATOR_VIEW_BTN_PRESETS"),
			savePresetLabel: t("GENERATOR_VIEW_BTN_SAVE_PRESET"),
			generateLabel: t("GENERATOR_VIEW_BTN_GENERATE"),
			addFolderLabel: t("GENERATOR_VIEW_BTN_ADD_FOLDER"),
			toggleAllFoldersLabel: t("FETCH_GENERATOR_VIEW_BTN_TOGGLE_ALL_FOLDERS"),
			removeLabel: t("GENERATOR_VIEW_BTN_REMOVE"),
			folderHeaderPrefix: t("GENERATOR_VIEW_FOLDER_LABEL"),
			folderPathKey: "folderName",
			folderPathSettingName: t("GENERATOR_VIEW_FOLDER_PATH_NAME"),
			folderPathPlaceholder: t("GENERATOR_VIEW_FOLDER_PATH_NAME"),
			folderPathOption: {
				name: "folderName",
				title: t("GENERATOR_VIEW_FOLDER_PATH_NAME"),
				description: t("GENERATOR_VIEW_FOLDER_PATH_DESC"),
				example: t("GENERATOR_VIEW_FOLDER_PATH_EXAMPLE"),
				platforms: [],
				level: "Folder",
				required: true,
				defaultValue: "",
				valueType: "string",
			},
			tabLabels: {
				Root: t("GENERATOR_VIEW_TAB_ROOT"),
				Vault: t("GENERATOR_VIEW_TAB_VAULT"),
				Folder: t("GENERATOR_VIEW_TAB_FOLDER"),
			},
			tabOverviews: {
				Root: t("GENERATOR_UI_TAB_OVERVIEW_ROOT"),
				Vault: t("GENERATOR_UI_TAB_OVERVIEW_VAULT"),
				Folder: t("GENERATOR_UI_TAB_OVERVIEW_FOLDER"),
			},
			settingsSuffix: t("GENERATOR_VIEW_SETTINGS_SUFFIX"),
			descTitle: t("GENERATOR_VIEW_DESC_TITLE"),
			exampleUsageTitle: t("GENERATOR_VIEW_EXAMPLE_USAGE_TITLE"),
			levelBadge: {
				Root: t("GENERATOR_VIEW_TAB_ROOT"),
				Vault: t("GENERATOR_VIEW_TAB_VAULT"),
				Folder: t("GENERATOR_VIEW_TAB_FOLDER"),
			},
			noRelationshipNotice: t("GENERATOR_VIEW_NOTICE_NO_RELATIONSHIP"),
			importedNotice: t("GENERATOR_VIEW_NOTICE_IMPORTED"),
			loadFailedNotice: t("GENERATOR_VIEW_NOTICE_LOAD_FAILED"),
			noDefaultNotice: t("GENERATOR_VIEW_NOTICE_NO_DEFAULT"),
			templateNotFoundNotice: t("GENERATOR_VIEW_NOTICE_TEMPLATE_NOT_FOUND"),
			templateFolder: this.plugin.settings.syncTemplateFolder || "",
			defaultTemplatePath: this.getDefaultTemplatePath(),
			hasPresets: (this.plugin.settings.presets || []).length > 0,
			options: SYNC_OPTIONS,
			groupVault: true,
			groupFolder: true,
		};
	}

	protected parseTemplateContent(content: string, path: string, mtime: number): TemplateParseOutcome<FolderSetting> {
		return ScriptEngine.parse(content, path, mtime);
	}

	openImportModal() {
		new ImportModal(
			this.app,
			(file) => { void this.importTemplate(file); },
			{ platform: this.platform, type: "Sync" },
			this.plugin.settings.syncTemplateFolder,
			this.resolveSearchRoots(),
		).open();
	}

	openRelationshipDiagram() {
		const graph = buildSyncGraphFromState(this.platform, this.rootSettings, this.folderSettings);
		if (graph.nodes.length === 0 || graph.edges.length === 0) {
			new Notice(t("GENERATOR_VIEW_NOTICE_NO_RELATIONSHIP"));
			return;
		}
		const mermaid = graphToMermaid(graph, { platformLabel: true });
		const defaultFolder = this.plugin.settings.syncTemplateFolder || "";
		const title = t("diagram.title.sync");
		new RelationshipDiagramModal(this.app, title, mermaid, graph, {
			defaultFolder,
			defaultFileName: `Sync-Relations-${this.platform}`,
		}).open();
	}

	async generateScript() {
		const executor = this.plugin.settings.syncPlatform || "IOTO";
		const check = checkExecutionAvailability(this.app, executor, "Sync", this.platform);
		if (!check.available) {
			new Notice(
				t("GENERATOR_UI_NOTICE_EXECUTION_PLUGIN_MISSING").replace("${pluginId}", check.pluginId),
			);
			return;
		}
		const scriptFile = await checkExecutionScriptFile(this.app, executor, this.platform);
		const warnings = getExecutionWarnings(check, scriptFile);
		if (warnings.length) {
			const message = `${warnings.join(t("GENERATOR_UI_LIST_SEPARATOR"))}${t("GENERATOR_UI_NOTICE_EXECUTION_WARNING_SUFFIX")}`;
			if (
				await confirmAction(
					this.app,
					t("GENERATOR_UI_CONFIRM_EXECUTION_TITLE"),
					message,
					t("GENERATOR_UI_CONFIRM_EXECUTION_ACCEPT"),
				)
			) {
				this.openPreview();
			}
			return;
		}
		this.openPreview();
	}

	private openPreview() {
		const script = ScriptEngine.generate(
			this.platform,
			this.rootSettings,
			this.vaultSettings,
			this.folderSettings,
			this.plugin.settings.syncPlatform || "IOTO",
			this.plugin.settings.scriptPrependContent || "",
		);
		new ScriptPreviewModal(
			this.app,
			this.plugin.settings,
			script,
			this.platform,
			"Sync",
			this.importedFile,
			this.source,
			this.unsafeUpdate,
			(updated) => { this.source = updated; this.draft.setSource(updated); },
		).open();
	}

	openPresetMigration() {
		const now = Date.now();
		const source: ConfigPreset = {
			id: "migration",
			name: t("GENERATOR_UI_CURRENT_CONFIG_NAME"),
			platform: this.platform,
			rootSettings: this.rootSettings,
			vaultSettings: this.vaultSettings,
			folderSettings: this.folderSettings,
			createdAt: now,
			updatedAt: now,
		};
		new PresetMigrationModal(this.app, source, "Sync", (preset) => {
			void this.savePreset(preset as ConfigPreset).then(() => this.loadPreset(preset as ConfigPreset));
		}).open();
	}

	openPresetSaveModal() {
		const currentSettings = {
			platform: this.platform,
			rootSettings: this.rootSettings,
			vaultSettings: this.vaultSettings,
			folderSettings: this.folderSettings,
		};
		new PresetSaveModal(
			this.app,
			this.plugin.settings.presets || [],
			currentSettings,
			(preset) => { void this.savePreset(preset); },
		).open();
	}

	openPresetLoadModal() {
		new PresetLoadModal(
			this.app,
			this.plugin.settings.presets || [],
			(preset) => { void this.loadPreset(preset); },
			(presetId) => { void this.deletePreset(presetId); },
		).open();
	}

	async savePreset(preset: ConfigPreset) {
		try {
			preset = normalizePreset(preset, "Sync");
		} catch (error) {
			new Notice(t("GENERATOR_UI_NOTICE_PRESET_SAVE_FAILED").replace("${error}", String(error)));
			return;
		}
		if (!this.plugin.settings.presets) {
			this.plugin.settings.presets = [];
		}
		this.plugin.settings.presets.push(preset);
		await this.plugin.saveSettings();
	}

	async loadPreset(preset: ConfigPreset) {
		if (
			this.draft.hasDirty() &&
			!(await confirmAction(
				this.app,
				t("GENERATOR_UI_CONFIRM_LOAD_PRESET_TITLE"),
				t("GENERATOR_UI_CONFIRM_LOAD_PRESET_MESSAGE"),
				t("GENERATOR_UI_CONFIRM_LOAD_PRESET_ACCEPT"),
			))
		) {
			return;
		}
		await this.draft.flush();
		try {
			preset = normalizePreset(preset, "Sync");
		} catch (error) {
			new Notice(t("GENERATOR_UI_NOTICE_PRESET_LOAD_FAILED").replace("${error}", String(error)));
			return;
		}
		this.applyPresetState(
			preset.platform,
			preset.rootSettings,
			preset.vaultSettings,
			preset.folderSettings,
		);
	}

	async deletePreset(presetId: string) {
		if (!this.plugin.settings.presets) return;
		this.plugin.settings.presets = this.plugin.settings.presets.filter(
			(p) => p.id !== presetId,
		);
		await this.plugin.saveSettings();
	}

	private getDefaultTemplatePath(): string {
		const platformSettingsMap: Record<Platform, keyof typeof this.plugin.settings> = {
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
		const key = platformSettingsMap[this.platform];
		const path = (this.plugin.settings[key] as string) || "";
		return path.trim();
	}

	async loadDefaultTemplate() {
		const templatePath = this.getDefaultTemplatePath();
		if (!templatePath) {
			new Notice(t("GENERATOR_VIEW_NOTICE_NO_DEFAULT"));
			return;
		}
		try {
			const file = this.app.vault.getAbstractFileByPath(templatePath);
			if (!file || !(file instanceof TFile)) {
				new Notice(
					t("GENERATOR_VIEW_NOTICE_TEMPLATE_NOT_FOUND").replace("${path}", templatePath),
				);
				return;
			}
			await this.importTemplate(file);
		} catch (error) {
			new Notice(
				t("GENERATOR_VIEW_NOTICE_LOAD_FAILED").replace("${error}", String(error)),
			);
		}
	}
}
