import {
	ItemView,
	WorkspaceLeaf,
	Setting,
	Notice,
	ButtonComponent,
	setIcon,
	TFile,
} from "obsidian";
import {
	Platform,
	SyncOption,
	FolderSetting,
	ConfigPreset,
	SettingMap,
	SettingValue,
} from "../types/types";
import { SYNC_OPTIONS, GENERATOR_VIEW_TYPE } from "../models/constants";
import { ImportModal } from "../modals/ImportModal";
import { ScriptPreviewModal } from "../modals/ScriptPreviewModal";
import { ObjectEditModal } from "../modals/ObjectEditModal";
import { ArrayEditModal } from "../modals/ArrayEditModal";
import { ScriptEngine } from "../processors/ScriptEngine";
import type { TemplateSource } from "../processors/parse-config";
import { FolderPickerModal } from "../ui/pickers/folder-picker";
import { PresetLoadModal } from "../modals/PresetLoadModal";
import { PresetSaveModal } from "../modals/PresetSaveModal";
import { PresetMigrationModal } from "../modals/PresetMigrationModal";
import { normalizePreset } from "../models/preset-normalize";
import { checkExecutionAvailability, checkExecutionScriptFile, getExecutionWarnings } from "../services/execution-services";
import { confirmAction } from "../modals/ConfirmationModal";
import { DraftController, type GeneratorDraft } from "../services/draft-service";
import { IotoSettingsService } from "../services/ioto-settings-services";
import { TemplaterServices } from "../services/templater-services";
import { normalizePrefix, templateSearchRoots } from "../services/template-path-services";
import SyncScriptGeneratorPlugin from "../main";
import { t } from "../lang/helpers";
import { buildSyncGraphFromState } from "../models/relationship";
import { graphToMermaid } from "../utils/mermaid";
import { RelationshipDiagramModal } from "../modals/RelationshipDiagramModal";
import { SUPPORTED_PLATFORMS } from "../models/platform-registry";
import { normalizeAttachmentSettings } from "../models/attachment-settings";
import { addAttachmentSourceControl, applyAttachmentNumberInput, attachmentDisplayValue } from "../ui/attachment-source-control";

export class GeneratorView extends ItemView {
	platform: Platform = "Airtable";
	rootSettings: Record<string, string> = {};
	vaultSettings: SettingMap = {};
	folderSettings: FolderSetting[] = [];
	activeOption: SyncOption | null = null;
	importedFile: TFile | null = null;
	source: TemplateSource | null = null;
	unsafeUpdate = false;
	activeTab: "Root" | "Vault" | "Folder" = "Root";
	plugin: SyncScriptGeneratorPlugin;
	platformListCollapsed = false;
	rightPanelCollapsed = false;
	private draft: DraftController<{ platform: Platform; rootSettings: Record<string, string>; vaultSettings: SettingMap; folderSettings: FolderSetting[] }>;

	// UI Elements
	middleContainer: HTMLElement;
	rightContainer: HTMLElement;

	constructor(leaf: WorkspaceLeaf, plugin: SyncScriptGeneratorPlugin) {
		super(leaf);
		this.plugin = plugin;
		this.draft = new DraftController({
			app: this.app, settings: plugin.settings, save: () => plugin.saveSettings(), kind: "syncDraft",
			getState: () => ({ platform: this.platform, rootSettings: this.rootSettings, vaultSettings: this.vaultSettings, folderSettings: this.folderSettings }),
			applyDraft: (draft: GeneratorDraft, source) => {
				this.platform = draft.platform; this.rootSettings = draft.rootSettings; this.vaultSettings = normalizeAttachmentSettings(draft.vaultSettings ?? {}, this.platform, "Vault");
				this.folderSettings = draft.folderSettings as FolderSetting[];
				this.source = source; const file = source ? this.app.vault.getAbstractFileByPath(source.path) : null; this.importedFile = file instanceof TFile ? file : null; this.unsafeUpdate = false;
			},
		});
	}

	async onClose() { await this.draft.flush(); }

	getViewType() {
		return GENERATOR_VIEW_TYPE;
	}

	getDisplayText() {
		return t("GENERATOR_VIEW_TITLE");
	}

	getIcon() {
		return "arrow-down-up";
	}

	async onOpen() {
		await this.draft.start();
		const container = this.contentEl;
		container.empty();
		container.addClass("sync-generator-container");

		const grid = container.createDiv({ cls: "sync-generator-grid" });
		if (this.platformListCollapsed) {
			grid.addClass("platforms-collapsed");
		}
		if (this.rightPanelCollapsed) {
			grid.addClass("right-collapsed");
		}

		// Left Column: Platform List
		const leftCol = grid.createDiv({ cls: "sync-generator-left" });
		this.renderPlatformList(leftCol);

		// Middle Column: Settings Form
		this.middleContainer = grid.createDiv({ cls: "sync-generator-middle" });

		// Right Column: Help/Description
		this.rightContainer = grid.createDiv({ cls: "sync-generator-right" });

		this.renderMiddleColumn();
		this.renderRightColumn();
	}

	renderPlatformList(container: HTMLElement) {
		container.empty();
		const header = container.createDiv({ cls: "platform-header" });
		if (!this.platformListCollapsed) {
			header.createEl("h3", {
				text: t("GENERATOR_VIEW_PLATFORMS_TITLE"),
			});
		}
		const toggle = header.createEl("button", {
			cls: "platform-toggle",
		});
		setIcon(
			toggle,
			this.platformListCollapsed ? "chevrons-right" : "chevrons-left",
		);
		toggle.onclick = () => {
			const grid = container.closest(".sync-generator-grid");
			this.platformListCollapsed = !this.platformListCollapsed;
			if (grid) {
				if (this.platformListCollapsed) {
					grid.addClass("platforms-collapsed");
				} else {
					grid.removeClass("platforms-collapsed");
				}
			}
			this.renderPlatformList(container);
		};
		const list = container.createEl("ul", {
			cls: this.platformListCollapsed
				? "platform-list platform-list-collapsed"
				: "platform-list",
		});
		const platforms: Platform[] = [...SUPPORTED_PLATFORMS];
		platforms.forEach((p) => {
			const label = this.platformListCollapsed ? p.charAt(0) : p;
			const item = list.createEl("li", {
				text: label,
				cls: "platform-item",
			});
			if (p === this.platform) item.addClass("is-active");

			item.onclick = () => { void (async () => {
				if (this.draft.hasDirty() && !await confirmAction(this.app, "切换平台", "当前编辑尚未保存，仍要切换吗？", "保存并切换")) return;
				await this.draft.flush();
				this.platform = p;
				// Reset imported file context when switching platforms manually
				this.importedFile = null;
				this.source = null;
				this.draft.setSource(null);
				this.rootSettings = {};
				this.vaultSettings = {};
				this.folderSettings = [];

				container
					.findAll(".platform-item")
					.forEach((el) => el.removeClass("is-active"));
				item.addClass("is-active");
				this.renderMiddleColumn();
				this.activeOption = null;
				this.renderRightColumn();
			})();
		};
		});
	}

	renderMiddleColumn() {
		this.middleContainer.empty();
		this.middleContainer.createEl("h2", {
			text: `${this.platform} ${t("GENERATOR_VIEW_SETTINGS_SUFFIX")}`,
		});

		// Action Bar
		const actionBar = this.middleContainer.createDiv({ cls: "action-bar" });

		if (this.importedFile) {
			actionBar.createEl("p", {
				text: `${t("GENERATOR_VIEW_CURRENT_FILE")}: ${this.importedFile.name}`,
				attr: { style: "width: 100%; margin: 0 0 10px 0" },
			});
		}

		new ButtonComponent(actionBar)
			.setButtonText(t("GENERATOR_VIEW_BTN_IMPORT_TEMPLATE"))
			.setIcon("import")
			.setTooltip(t("GENERATOR_VIEW_BTN_IMPORT_TEMPLATE"))
			.onClick(() => this.openImportModal());

		// Load Default Template button (only show if default template is set)
		const defaultTemplatePath = this.getDefaultTemplatePath();
		if (defaultTemplatePath) {
			new ButtonComponent(actionBar)
				.setButtonText(t("GENERATOR_VIEW_BTN_LOAD_DEFAULT"))
				.setIcon("file-down")
				.setTooltip(t("GENERATOR_VIEW_BTN_LOAD_DEFAULT"))
				.onClick(() => this.loadDefaultTemplate());
		}

		new ButtonComponent(actionBar)
			.setButtonText(t("GENERATOR_VIEW_BTN_PRESETS"))
			.setIcon("bookmark")
			.setTooltip(t("GENERATOR_VIEW_BTN_PRESETS"))
			.onClick(() => this.openPresetLoadModal());

		new ButtonComponent(actionBar)
			.setButtonText("迁移预设")
			.setIcon("arrow-right-left")
			.onClick(() => this.openPresetMigration());

		new ButtonComponent(actionBar)
			.setButtonText("丢弃草稿")
			.setIcon("trash")
			.onClick(() => {
				this.rootSettings = {}; this.vaultSettings = {}; this.folderSettings = []; this.source = null; this.importedFile = null;
				this.draft.clear();
				void this.plugin.saveSettings();
				this.renderMiddleColumn();
			});

		new ButtonComponent(actionBar)
			.setButtonText(t("GENERATOR_VIEW_BTN_SAVE_PRESET"))
			.setIcon("save")
			.setTooltip(t("GENERATOR_VIEW_BTN_SAVE_PRESET"))
			.onClick(() => this.openPresetSaveModal());

		new ButtonComponent(actionBar)
			.setButtonText(t("actions.viewDiagram"))
			.setIcon("git-branch")
			.setTooltip(t("actions.viewDiagram"))
			.onClick(() => this.openRelationshipDiagram());

		new ButtonComponent(actionBar)
			.setButtonText(t("GENERATOR_VIEW_BTN_GENERATE"))
			.setCta()
			.onClick(() => this.generateScript());

		// Tabs
		const tabsContainer = this.middleContainer.createDiv({
			cls: "settings-tabs",
		});
		const tabs: ("Root" | "Vault" | "Folder")[] = [
			"Root",
			"Vault",
			"Folder",
		];

		const tabNames: Record<string, string> = {
			Root: t("GENERATOR_VIEW_TAB_ROOT"),
			Vault: t("GENERATOR_VIEW_TAB_VAULT"),
			Folder: t("GENERATOR_VIEW_TAB_FOLDER"),
		};

		tabs.forEach((tab) => {
			const tabBtn = tabsContainer.createEl("button", {
				text: `${tabNames[tab]}${t("GENERATOR_VIEW_SETTINGS_SUFFIX")}`,
				cls: "settings-tab-btn",
			});
			if (this.activeTab === tab) tabBtn.addClass("is-active");

			tabBtn.onclick = () => {
				this.activeTab = tab;
				this.renderMiddleColumn();
			};
		});

		const formContainer = this.middleContainer.createDiv({
			cls: "settings-form",
		});

		if (this.activeTab === "Root") {
			const rootOptions = SYNC_OPTIONS.filter(
				(o) =>
					o.level === "Root" &&
					(o.platforms.includes(this.platform) ||
						o.platforms.length === 0),
			);
			rootOptions.forEach((opt) => {
				this.renderOption(
					formContainer,
					opt,
					this.rootSettings,
					"Root",
				);
			});
		}

		if (this.activeTab === "Vault") {
			const vaultOptions = SYNC_OPTIONS.filter(
				(o) =>
					o.level === "Vault" &&
					(o.platforms.includes(this.platform) ||
						o.platforms.length === 0),
			).sort((a, b) => (a.groupOrder || 0) - (b.groupOrder || 0));

			// Group options by group
			const groupedOptions: Record<string, SyncOption[]> = {};
			vaultOptions.forEach((opt) => {
				let groupName = opt.group || "Other";
				if (groupName === "Basic")
					groupName = t("GENERATOR_VIEW_GROUP_BASIC");
				else if (groupName === "Advanced")
					groupName = t("GENERATOR_VIEW_GROUP_ADVANCED");
				else if (groupName === "Extract")
					groupName = t("GENERATOR_VIEW_GROUP_EXTRACT");
				else if (groupName === "Attachment")
					groupName = t("attachment.group");
				else if (groupName === "Other")
					groupName = t("GENERATOR_VIEW_GROUP_OTHER");

				if (!groupedOptions[groupName]) {
					groupedOptions[groupName] = [];
				}
				groupedOptions[groupName]?.push(opt);
			});

			// Render groups
			Object.entries(groupedOptions).forEach(([groupName, options]) => {
				const groupDiv = formContainer.createDiv({
					cls: "folder-group-block",
				});
				const collapsedKey = `_group_collapsed_${groupName}`;
				if (this.vaultSettings[collapsedKey]) {
					groupDiv.addClass("is-collapsed");
				}

				const groupHeader = groupDiv.createDiv({
					cls: "folder-group-header",
				});

				const titleContainer = groupHeader.createDiv({
					cls: "folder-group-title",
				});

				const iconSpan = titleContainer.createSpan({
					cls: "folder-group-toggle-icon",
				});
				setIcon(iconSpan, "chevron-down");

				titleContainer.createEl("span", { text: groupName });

				groupHeader.onclick = () => {
					this.vaultSettings[collapsedKey] =
						!this.vaultSettings[collapsedKey];
					this.renderMiddleColumn();
				};

				const groupContent = groupDiv.createDiv({
					cls: "folder-group-content",
				});

				options.forEach((opt) => {
					this.renderOption(
						groupContent,
						opt,
						this.vaultSettings,
						"Vault",
					);
				});
			});
		}

		if (this.activeTab === "Folder") {
			const folderActionsContainer = formContainer.createEl("div", {
				cls: "ssg-folder-action-container",
			});
			const addButton = folderActionsContainer.createEl("button", {
				text: t("GENERATOR_VIEW_BTN_ADD_FOLDER"),
				cls: "mod-cta",
			});
			addButton.setCssProps({ marginBottom: "20px" });
			addButton.onclick = () => {
				this.folderSettings.unshift({ folderName: "" });
				this.renderMiddleColumn();
			};

			if (this.folderSettings.length > 1) {
				const toggleAllButton = folderActionsContainer.createEl(
					"button",
					{
						text: t("FETCH_GENERATOR_VIEW_BTN_TOGGLE_ALL_FOLDERS"),
					},
				);
				toggleAllButton.setCssProps({ marginLeft: "8px" });
				toggleAllButton.onclick = () => {
					const allCollapsed = this.folderSettings.every(
						(folder) => folder.collapsed,
					);
					this.folderSettings.forEach((folder) => {
						folder.collapsed = !allCollapsed;
					});
					this.renderMiddleColumn();
				};
			}

			this.folderSettings.forEach((folder, index) => {
				const folderDiv = formContainer.createDiv({
					cls: "folder-setting-block",
				});
				if (folder.collapsed) folderDiv.addClass("is-collapsed");

				const header = folderDiv.createDiv({ cls: "folder-header" });
				const titleContainer = header.createDiv({
					cls: "folder-title",
				});

				const iconSpan = titleContainer.createSpan({
					cls: "folder-toggle-icon",
				});
				setIcon(iconSpan, "chevron-down");

				titleContainer.createEl("span", {
					text:
						`${t("GENERATOR_VIEW_FOLDER_LABEL")}` +
						(folder.folderName ? `: ${folder.folderName}` : ""),
				});

				header.onclick = (e) => {
					if ((e.target as HTMLElement).tagName === "BUTTON") return;
					folder.collapsed = !folder.collapsed;
					this.renderMiddleColumn();
				};

				const removeBtn = header.createEl("button", {
					text: t("GENERATOR_VIEW_BTN_REMOVE"),
				});
				removeBtn.onclick = (e) => {
					e.stopPropagation();
					this.folderSettings.splice(index, 1);
					this.renderMiddleColumn();
				};

				const contentDiv = folderDiv.createDiv({
					cls: "folder-content",
				});

				const folderPathSetting = new Setting(contentDiv)
					.setName(t("GENERATOR_VIEW_FOLDER_PATH_NAME"))
					.addText((text) => {
						text.setPlaceholder(
							t("GENERATOR_VIEW_FOLDER_PATH_NAME"),
						)
							.setValue(folder.folderName)
							.onChange((val) => { folder.folderName = val; this.draft.markDirty(); });
						this.addFocusListener(text.inputEl, {
							name: "folderName",
							title: t("GENERATOR_VIEW_FOLDER_PATH_NAME"),
							description: t("GENERATOR_VIEW_FOLDER_PATH_DESC"),
							example: t("GENERATOR_VIEW_FOLDER_PATH_EXAMPLE"),
							platforms: [],
							level: "Folder",
							required: true,
							defaultValue: "",
							valueType: "string",
						});
					})
					.addButton((button) => {
						button
							.setButtonText(t("GENERATOR_VIEW_BTN_BROWSE"))
							.setIcon("folder")
							.onClick(() => {
								new FolderPickerModal(
									this.app,
									(selectedFolder) => {
										folder.folderName = selectedFolder.path;
										this.renderMiddleColumn();
									},
								).open();
							});
					});

				const folderOptions = SYNC_OPTIONS.filter(
					(o) =>
						o.level === "Folder" &&
						(o.platforms.includes(this.platform) ||
							o.platforms.length === 0),
				).sort((a, b) => (a.groupOrder || 0) - (b.groupOrder || 0));

				// Group options by group
				const groupedOptions: Record<string, SyncOption[]> = {};
				folderOptions.forEach((opt) => {
					if (opt.name === "folderName") return;
					let groupName = opt.group || "Other";
					if (groupName === "Basic")
						groupName = t("GENERATOR_VIEW_GROUP_BASIC");
					else if (groupName === "Advanced")
						groupName = t("GENERATOR_VIEW_GROUP_ADVANCED");
					else if (groupName === "Extract")
						groupName = t("GENERATOR_VIEW_GROUP_EXTRACT");
					else if (groupName === "Attachment")
					groupName = t("attachment.group");
				else if (groupName === "Other")
						groupName = t("GENERATOR_VIEW_GROUP_OTHER");

					if (!groupedOptions[groupName]) {
						groupedOptions[groupName] = [];
					}
					groupedOptions[groupName]?.push(opt);
				});

				// Render groups
				Object.entries(groupedOptions).forEach(
					([groupName, options]) => {
						const groupDiv = contentDiv.createDiv({
							cls: "folder-group-block",
						});
						const collapsedKey = `_group_collapsed_${groupName}`;
						if (folder[collapsedKey]) {
							groupDiv.addClass("is-collapsed");
						}

						const groupHeader = groupDiv.createDiv({
							cls: "folder-group-header",
						});

						const titleContainer = groupHeader.createDiv({
							cls: "folder-group-title",
						});

						const iconSpan = titleContainer.createSpan({
							cls: "folder-group-toggle-icon",
						});
						setIcon(iconSpan, "chevron-down");

						titleContainer.createEl("span", { text: groupName });

						groupHeader.onclick = () => {
							folder[collapsedKey] = !folder[collapsedKey];
							this.renderMiddleColumn();
						};

						const groupContent = groupDiv.createDiv({
							cls: "folder-group-content",
						});

						options.forEach((opt) => {
							this.renderOption(
								groupContent,
								opt,
								folder,
								"Folder",
							);
						});
					},
				);
			});
		}
		this.draft.markDirty();
	}

	openRelationshipDiagram() {
		const graph = buildSyncGraphFromState(
			this.platform,
			this.rootSettings,
			this.folderSettings,
		);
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

	renderOption(
		container: HTMLElement,
		opt: SyncOption,
		target: SettingMap,
		section: string,
	) {
		const s = new Setting(container).setName(opt.title || opt.name);

		const handleFocus = (el: HTMLElement) => {
			this.addFocusListener(el, opt);
		};
		const markDirty = () => this.draft.markDirty();
		addAttachmentSourceControl(s, target, opt.name, section, () => this.renderMiddleColumn(), markDirty, this.platform);
		const currentSource = target[opt.name];
		const followsGlobal = !!currentSource && typeof currentSource === "object" && !Array.isArray(currentSource) && "kind" in currentSource && currentSource.kind === "globalSetting";
		if (followsGlobal) {
			s.addText((text) => text.setValue(t("attachment.source.global")).setDisabled(true));
			return;
		}

		if (opt.valueType === "boolean") {
			s.addToggle((toggle) => {
				toggle
					.setValue(
						Boolean(target[opt.name] ?? opt.defaultValue === "true"),
					)
					.onChange((val) => { target[opt.name] = val; this.draft.markDirty(); });
				handleFocus(toggle.toggleEl);
			});
		} else if (opt.valueType === "object") {
			s.addExtraButton((btn) => {
				btn.setIcon("pencil")
					.setTooltip(t("GENERATOR_VIEW_TOOLTIP_EDIT_OBJECT"))
					.onClick(() => {
						let currentData = target[opt.name];
						if (typeof currentData === "string") {
							try {
								currentData = JSON.parse(currentData) as SettingValue;
							} catch {
								currentData = {};
							}
						}
						if (
							!currentData ||
							typeof currentData !== "object" ||
							Array.isArray(currentData)
						) {
							currentData = {};
						}

						new ObjectEditModal(
							this.app,
							opt.title || opt.name,
							currentData as Record<string, unknown>,
							(result) => {
							target[opt.name] = result;
							markDirty();
							this.renderMiddleColumn();
							},
						).open();
					});
			});

			s.addTextArea((text) => {
				text.setPlaceholder(opt.example || "")
					.setValue(
						target[opt.name]
							? JSON.stringify(target[opt.name], null, 2)
							: "",
					)
					.onChange((val) => {
						try {
							target[opt.name] = JSON.parse(val) as SettingValue;
						} catch (e) {
							// Silent failure for partial JSON input
						}
						markDirty();
					});
				handleFocus(text.inputEl);
			});
		} else if (opt.valueType === "array") {
			s.addExtraButton((btn) => {
				btn.setIcon("pencil")
					.setTooltip(t("GENERATOR_VIEW_TOOLTIP_EDIT_ARRAY"))
					.onClick(() => {
						let currentData = target[opt.name];
						if (typeof currentData === "string") {
							try {
								currentData = JSON.parse(currentData) as SettingValue;
							} catch {
								currentData = [];
							}
						}
						if (!Array.isArray(currentData)) {
							currentData = [];
						}

						new ArrayEditModal(
							this.app,
							opt.title || opt.name,
							currentData as unknown[],
							(result) => {
							target[opt.name] = result;
							markDirty();
							this.renderMiddleColumn();
							},
						).open();
					});
			});

			s.addTextArea((text) => {
				text.setPlaceholder(opt.example || "")
					.setValue(
						target[opt.name]
							? JSON.stringify(target[opt.name], null, 2)
							: "",
					)
					.onChange((val) => {
						try {
							target[opt.name] = JSON.parse(val) as SettingValue;
						} catch (e) {
							// Silent failure
						}
						markDirty();
					});
				handleFocus(text.inputEl);
			});
		} else if (opt.valueType === "number") {
			s.addText((text) => {
				text.inputEl.type = "number";
				text.setValue(attachmentDisplayValue(target, opt.name, opt.defaultValue)).onChange((val) => {
					applyAttachmentNumberInput(target, opt.name, val);
					markDirty();
				});
				handleFocus(text.inputEl);
			});
		} else {
			s.addText((text) => {
				text.setValue(attachmentDisplayValue(target, opt.name, opt.defaultValue === "无" ? "" : opt.defaultValue))
					.onChange((val) => { target[opt.name] = val; markDirty(); });
				handleFocus(text.inputEl);
			});
		}
	}

	addFocusListener(el: HTMLElement, opt: SyncOption) {
		el.addEventListener("focus", () => {
			this.activeOption = opt;
			this.renderRightColumn();
		});
		el.addEventListener("click", () => {
			this.activeOption = opt;
			this.renderRightColumn();
		});
	}

	renderRightColumn() {
		const grid = this.rightContainer.closest(".sync-generator-grid");
		if (grid) {
			if (this.rightPanelCollapsed) {
				grid.addClass("right-collapsed");
			} else {
				grid.removeClass("right-collapsed");
			}
		}

		this.rightContainer.empty();

		if (this.rightPanelCollapsed) {
			this.rightContainer.addClass("is-collapsed");
			const toggleOnly = this.rightContainer.createEl("button", {
				cls: "help-toggle-only",
			});
			setIcon(toggleOnly, "chevrons-left");
			toggleOnly.onclick = () => {
				this.rightPanelCollapsed = false;
				this.renderRightColumn();
			};
			return;
		}

		this.rightContainer.removeClass("is-collapsed");

		const header = this.rightContainer.createDiv({ cls: "help-header" });
		header.createEl("h3", {
			text: t("GENERATOR_VIEW_DESC_TITLE"),
		});
		const toggle = header.createEl("button", {
			cls: "help-toggle",
		});
		setIcon(toggle, "chevrons-right");
		toggle.onclick = () => {
			this.rightPanelCollapsed = true;
			this.renderRightColumn();
		};

		if (this.activeOption) {
			const wrapper = this.rightContainer.createDiv({
				cls: "help-content",
			});
			wrapper.createEl("h4", {
				text: this.activeOption.name,
				cls: "help-title",
			});

			const badge = wrapper.createSpan({ cls: "help-badge" });
			const levelMap: Record<string, string> = {
				Root: t("GENERATOR_VIEW_TAB_ROOT"),
				Vault: t("GENERATOR_VIEW_TAB_VAULT"),
				Folder: t("GENERATOR_VIEW_TAB_FOLDER"),
			};
			badge.setText(
				levelMap[this.activeOption.level] || this.activeOption.level,
			);

			wrapper.createEl("div", {
				text: this.activeOption.description,
				cls: "help-desc",
			});

			if (this.activeOption.example) {
				wrapper.createEl("h5", {
					text: t("GENERATOR_VIEW_EXAMPLE_USAGE_TITLE"),
				});
				wrapper.createEl("pre", {
					text: this.activeOption.example,
					cls: "help-example",
				});
			}
		} else {
			this.rightContainer.createEl("p", {
				text: t("GENERATOR_VIEW_DESC_PLACEHOLDER"),
				cls: "help-placeholder",
			});
		}
	}

	private resolveSearchRoots(): string[] {
		const ioto = new IotoSettingsService(this.app);
		return templateSearchRoots({
			templaterRoot: new TemplaterServices(this.app).getTemplatesFolder(),
			frameworkRoot: ioto.getFrameworkPath(),
			prefix: normalizePrefix(ioto.getUserTemplatePrefix()),
		});
	}

	openImportModal() {
		new ImportModal(this.app, (file) => { void this.importTemplate(file); }, { platform: this.platform, type: "Sync" }, this.plugin.settings.syncTemplateFolder, this.resolveSearchRoots()).open();
	}

	async importTemplate(file: TFile) {
		if (this.draft.hasDirty() && !await confirmAction(this.app, "导入模板", "当前编辑尚未保存，仍要替换吗？", "保存并导入")) return;
		await this.draft.flush();
		let content: string;
		try { content = await this.app.vault.read(file); }
		catch (error) { new Notice(`无法读取模板：${String(error)}`); return; }
		const result = ScriptEngine.parse(content, file.path, file.stat.mtime);

		if (result.ok) {
			this.platform = result.platform;
			this.rootSettings = result.rootSettings;
			this.vaultSettings = normalizeAttachmentSettings(result.vaultSettings, this.platform, "Vault");
			this.folderSettings = result.folderSettings;
			this.importedFile = file;
			this.source = result.source;
			this.draft.setSource(result.source);
			this.unsafeUpdate = result.unsafeUpdate;
			const message = result.unsafeUpdate
				? `${file.basename}：含未知字段，仅可查看/另存副本，不能直接覆盖`
				: t("GENERATOR_VIEW_NOTICE_IMPORTED").replace("${file}", file.basename);
			new Notice(message);
			for (const warning of result.warnings) new Notice(warning);

			// Update UI list active state
			const platformList =
				this.containerEl.querySelector(".platform-list");
			if (platformList) {
				platformList.findAll(".platform-item").forEach((el) => {
					el.removeClass("is-active");
					if (el.textContent === this.platform)
						el.addClass("is-active");
				});
			}

			this.renderMiddleColumn();
		} else {
			new Notice(`导入失败：${result.error}`);
		}
	}

	async generateScript() {
		const executor = this.plugin.settings.syncPlatform || "IOTO";
		const check = checkExecutionAvailability(this.app, executor, "Sync", this.platform);
		if (!check.available) {
			new Notice(`请先安装并启用执行插件 ${check.pluginId}，再生成脚本`);
			return;
		}
		const scriptFile = await checkExecutionScriptFile(this.app, executor, this.platform);
		const warnings = getExecutionWarnings(check, scriptFile);
		if (warnings.length) {
			if (await confirmAction(this.app, "执行端检查提示", `${warnings.join("；")}。仍要生成脱离当前环境的脚本吗？`, "仍然生成")) this.openPreview();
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
		const source: ConfigPreset = { id: "migration", name: "当前配置", platform: this.platform, rootSettings: this.rootSettings, vaultSettings: this.vaultSettings, folderSettings: this.folderSettings, createdAt: now, updatedAt: now };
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
		try { preset = normalizePreset(preset, "Sync"); }
		catch (error) { new Notice(`预设未保存：${String(error)}`); return; }
		if (!this.plugin.settings.presets) {
			this.plugin.settings.presets = [];
		}
		this.plugin.settings.presets.push(preset);
		await this.plugin.saveSettings();
	}

	async loadPreset(preset: ConfigPreset) {
		if (this.draft.hasDirty() && !await confirmAction(this.app, "加载预设", "当前编辑尚未保存，仍要替换吗？", "保存并加载")) return;
		await this.draft.flush();
		try { preset = normalizePreset(preset, "Sync"); }
		catch (error) { new Notice(`预设无法加载：${String(error)}`); return; }
		this.platform = preset.platform;
		this.rootSettings = { ...preset.rootSettings };
		this.vaultSettings = normalizeAttachmentSettings(preset.vaultSettings, this.platform, "Vault");
		this.folderSettings = JSON.parse(JSON.stringify(preset.folderSettings)) as FolderSetting[];
		this.importedFile = null;
		this.source = null;
		this.draft.setSource(null);

		// Update UI
		const platformList = this.containerEl.querySelector(".platform-list");
		if (platformList) {
			platformList.findAll(".platform-item").forEach((el) => {
				el.removeClass("is-active");
				if (el.textContent === this.platform) el.addClass("is-active");
			});
		}

		this.renderMiddleColumn();
		this.activeOption = null;
		this.renderRightColumn();
	}

	async deletePreset(presetId: string) {
		if (!this.plugin.settings.presets) return;
		this.plugin.settings.presets = this.plugin.settings.presets.filter(
			(p) => p.id !== presetId,
		);
		await this.plugin.saveSettings();
	}

	private getDefaultTemplatePath(): string {
		const platformSettingsMap: Record<
			Platform,
			keyof typeof this.plugin.settings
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
					t("GENERATOR_VIEW_NOTICE_TEMPLATE_NOT_FOUND").replace(
						"${path}",
						templatePath,
					),
				);
				return;
			}

			await this.importTemplate(file);
		} catch (error) {
			new Notice(
				t("GENERATOR_VIEW_NOTICE_LOAD_FAILED").replace(
					"${error}",
					String(error),
				),
			);
		}
	}
}
