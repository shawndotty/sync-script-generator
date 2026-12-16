import { WorkspaceLeaf, Notice, TFile } from "obsidian";
import type { Platform, FetchOption, FetchFolderSetting, FetchConfigPreset } from "../types/types";
import { FETCH_OPTIONS, FETCH_SCRIPT_GENERATOR_VIEW_TYPE } from "../models/constantsFetch";
import { ImportModal } from "../modals/ImportModal";
import { ScriptPreviewModal } from "../modals/ScriptPreviewModal";
import { FetchScriptEngine } from "../processors/FetchScriptEngine";
import { FetchPresetLoadModal } from "../modals/FetchPresetLoadModal";
import { FetchPresetSaveModal } from "../modals/FetchPresetSaveModal";
import { PresetMigrationModal } from "../modals/PresetMigrationModal";
import { normalizePreset } from "../models/preset-normalize";
import { checkExecutionAvailability, checkExecutionScriptFile, getExecutionWarnings } from "../services/execution-services";
import { confirmAction } from "../modals/ConfirmationModal";
import SyncScriptGeneratorPlugin from "../main";
import { t } from "../lang/helpers";
import { buildFetchGraphFromState } from "../models/relationship";
import { graphToMermaid } from "../utils/mermaid";
import { RelationshipDiagramModal } from "../modals/RelationshipDiagramModal";
import { GeneratorViewShell, type GeneratorUiConfig, type TemplateParseOutcome } from "../ui/generator-shell";

export class FetchGeneratorView extends GeneratorViewShell<FetchOption, FetchFolderSetting> {
	constructor(leaf: WorkspaceLeaf, plugin: SyncScriptGeneratorPlugin) {
		super(leaf, plugin, "Fetch");
	}

	getViewType() {
		return FETCH_SCRIPT_GENERATOR_VIEW_TYPE;
	}

	getDisplayText() {
		return t("FETCH_GENERATOR_VIEW_TITLE");
	}

	getIcon() {
		return "arrow-down-to-line";
	}

	protected getUiConfig(): GeneratorUiConfig<FetchOption> {
		return {
			kind: "Fetch",
			viewTitle: t("FETCH_GENERATOR_VIEW_TITLE"),
			headerHint: t("GENERATOR_UI_HEADER_HINT_FETCH"),
			platformsTitle: t("FETCH_GENERATOR_VIEW_PLATFORMS_TITLE"),
			importTemplateLabel: t("FETCH_GENERATOR_VIEW_BTN_IMPORT_TEMPLATE"),
			loadDefaultLabel: t("FETCH_GENERATOR_VIEW_BTN_LOAD_DEFAULT"),
			presetsLabel: t("FETCH_GENERATOR_VIEW_BTN_PRESETS"),
			savePresetLabel: t("FETCH_GENERATOR_VIEW_BTN_SAVE_PRESET"),
			generateLabel: t("FETCH_GENERATOR_VIEW_BTN_GENERATE"),
			addFolderLabel: t("FETCH_GENERATOR_VIEW_BTN_ADD_FOLDER"),
			toggleAllFoldersLabel: t("FETCH_GENERATOR_VIEW_BTN_TOGGLE_ALL_FOLDERS"),
			removeLabel: t("FETCH_GENERATOR_VIEW_BTN_REMOVE"),
			folderHeaderPrefix: t("FETCH_GENERATOR_VIEW_FOLDER_HEADER_PREFIX"),
			folderPathKey: "targetFolderPath",
			folderPathSettingName: t("FETCH_GENERATOR_VIEW_TARGET_FOLDER_NAME"),
			folderPathPlaceholder: t("FETCH_GENERATOR_VIEW_TARGET_FOLDER_PLACEHOLDER"),
			folderPathOption: {
				name: "targetFolderPath",
				title: t("FETCH_GENERATOR_VIEW_TARGET_FOLDER_NAME"),
				description: t("FETCH_GENERATOR_VIEW_TARGET_FOLDER_DESC"),
				example: t("FETCH_GENERATOR_VIEW_TARGET_FOLDER_EXAMPLE"),
				platforms: [this.platform],
				level: "Folder",
				required: true,
				defaultValue: "",
				valueType: "string",
			},
			tabLabels: {
				Root: t("FETCH_GENERATOR_VIEW_TAB_ROOT"),
				Vault: t("FETCH_GENERATOR_VIEW_TAB_VAULT"),
				Folder: t("FETCH_GENERATOR_VIEW_TAB_FOLDER"),
			},
			tabOverviews: {
				Root: t("GENERATOR_UI_TAB_OVERVIEW_ROOT"),
				Vault: t("GENERATOR_UI_TAB_OVERVIEW_VAULT"),
				Folder: t("GENERATOR_UI_TAB_OVERVIEW_FOLDER"),
			},
			settingsSuffix: t("FETCH_GENERATOR_VIEW_SETTINGS_SUFFIX"),
			descTitle: t("FETCH_GENERATOR_VIEW_DESC_TITLE"),
			exampleUsageTitle: t("FETCH_GENERATOR_VIEW_EXAMPLE_USAGE_TITLE"),
			levelBadge: {
				Root: t("FETCH_GENERATOR_VIEW_TAB_ROOT"),
				Vault: t("FETCH_GENERATOR_VIEW_TAB_VAULT"),
				Folder: t("FETCH_GENERATOR_VIEW_TAB_FOLDER"),
			},
			noRelationshipNotice: t("FETCH_GENERATOR_VIEW_NO_RELATIONSHIP"),
			importedNotice: t("FETCH_GENERATOR_VIEW_NOTICE_IMPORTED"),
			loadFailedNotice: t("FETCH_GENERATOR_VIEW_NOTICE_LOAD_FAILED"),
			noDefaultNotice: t("FETCH_GENERATOR_VIEW_NOTICE_NO_DEFAULT"),
			templateNotFoundNotice: t("FETCH_GENERATOR_VIEW_NOTICE_TEMPLATE_NOT_FOUND"),
			templateFolder: this.plugin.settings.fetchTemplateFolder || "",
			defaultTemplatePath: this.getDefaultTemplatePath(),
			hasPresets: (this.plugin.settings.fetchPresets || []).length > 0,
			options: FETCH_OPTIONS,
			groupVault: false,
			groupFolder: false,
		};
	}

	protected parseTemplateContent(content: string, path: string, mtime: number): TemplateParseOutcome<FetchFolderSetting> {
		return FetchScriptEngine.parse(content, path, mtime);
	}

	openImportModal() {
		new ImportModal(
			this.app,
			(file) => { void this.importTemplate(file); },
			{ platform: this.platform, type: "Fetch" },
			this.plugin.settings.fetchTemplateFolder,
			this.resolveSearchRoots(),
		).open();
	}

	openRelationshipDiagram() {
		const graph = buildFetchGraphFromState(this.platform, this.rootSettings, this.folderSettings);
		if (graph.nodes.length === 0 || graph.edges.length === 0) {
			new Notice(t("FETCH_GENERATOR_VIEW_NO_RELATIONSHIP"));
			return;
		}
		const mermaid = graphToMermaid(graph, { platformLabel: true });
		const defaultFolder = this.plugin.settings.fetchTemplateFolder || "";
		const title = t("diagram.title.fetch");
		new RelationshipDiagramModal(this.app, title, mermaid, graph, {
			defaultFolder,
			defaultFileName: `Fetch-Relations-${this.platform}`,
		}).open();
	}

	async generateScript() {
		const executor = this.plugin.settings.syncPlatform || "IOTO";
		const check = checkExecutionAvailability(this.app, executor, "Fetch", this.platform);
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
		const script = FetchScriptEngine.generate(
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
			"Fetch",
			this.importedFile,
			this.source,
			this.unsafeUpdate,
			(updated) => { this.source = updated; this.draft.setSource(updated); },
		).open();
	}

	openPresetMigration() {
		const now = Date.now();
		const source: FetchConfigPreset = {
			id: "migration",
			name: t("GENERATOR_UI_CURRENT_CONFIG_NAME"),
			platform: this.platform,
			rootSettings: this.rootSettings,
			vaultSettings: this.vaultSettings,
			folderSettings: this.folderSettings,
			createdAt: now,
			updatedAt: now,
		};
		new PresetMigrationModal(this.app, source, "Fetch", (preset) => {
			void this.savePreset(preset as FetchConfigPreset).then(() => this.loadPreset(preset as FetchConfigPreset));
		}).open();
	}

	openPresetSaveModal() {
		const currentSettings = {
			platform: this.platform,
			rootSettings: this.rootSettings,
			vaultSettings: this.vaultSettings,
			folderSettings: this.folderSettings,
		};
		new FetchPresetSaveModal(
			this.app,
			this.plugin.settings.fetchPresets || [],
			currentSettings,
			(preset) => { void this.savePreset(preset); },
		).open();
	}

	openPresetLoadModal() {
		new FetchPresetLoadModal(
			this.app,
			this.plugin.settings.fetchPresets || [],
			(preset) => { void this.loadPreset(preset); },
			(presetId) => { void this.deletePreset(presetId); },
		).open();
	}

	async savePreset(preset: FetchConfigPreset) {
		try {
			preset = normalizePreset(preset, "Fetch");
		} catch (error) {
			new Notice(t("GENERATOR_UI_NOTICE_PRESET_SAVE_FAILED").replace("${error}", String(error)));
			return;
		}
		if (!this.plugin.settings.fetchPresets) {
			this.plugin.settings.fetchPresets = [];
		}
		this.plugin.settings.fetchPresets.push(preset);
		await this.plugin.saveSettings();
	}

	async loadPreset(preset: FetchConfigPreset) {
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
			preset = normalizePreset(preset, "Fetch");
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
		if (!this.plugin.settings.fetchPresets) return;
		this.plugin.settings.fetchPresets = this.plugin.settings.fetchPresets.filter(
			(p) => p.id !== presetId,
		);
		await this.plugin.saveSettings();
	}

	private getDefaultTemplatePath(): string {
		const platformSettingsMap: Record<Platform, keyof typeof this.plugin.settings> = {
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
		const key = platformSettingsMap[this.platform];
		const path = (this.plugin.settings[key] as string) || "";
		return path.trim();
	}

	async loadDefaultTemplate() {
		const templatePath = this.getDefaultTemplatePath();
		if (!templatePath) {
			new Notice(t("FETCH_GENERATOR_VIEW_NOTICE_NO_DEFAULT"));
			return;
		}
		try {
			const file = this.app.vault.getAbstractFileByPath(templatePath);
			if (!file || !(file instanceof TFile)) {
				new Notice(
					t("FETCH_GENERATOR_VIEW_NOTICE_TEMPLATE_NOT_FOUND").replace("${path}", templatePath),
				);
				return;
			}
			await this.importTemplate(file);
		} catch (error) {
			new Notice(
				t("FETCH_GENERATOR_VIEW_NOTICE_LOAD_FAILED").replace("${error}", String(error)),
			);
		}
	}
}
