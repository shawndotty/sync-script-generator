import {
	ItemView,
	WorkspaceLeaf,
	Setting,
	Notice,
	setIcon,
	TFile,
	Menu,
	type ViewStateResult,
} from "obsidian";
import type {
	Platform,
	SyncOption,
	FetchOption,
	FolderSetting,
	FetchFolderSetting,
	SettingMap,
	SettingValue,
} from "../types/types";
import type { TemplateSource } from "../processors/parse-config";
import { confirmAction } from "../modals/ConfirmationModal";
import { DraftController, type GeneratorDraft } from "../services/draft-service";
import { normalizeAttachmentSettings } from "../models/attachment-settings";
import { addAttachmentSourceControl, applyAttachmentNumberInput, attachmentDisplayValue } from "./attachment-source-control";
import { IotoSettingsService } from "../services/ioto-settings-services";
import { TemplaterServices } from "../services/templater-services";
import { normalizePrefix, templateSearchRoots } from "../services/template-path-services";
import type SyncScriptGeneratorPlugin from "../main";
import { t } from "../lang/helpers";
import {
	groupCollapseKey,
	isPlatformActive,
	platformAbbreviation,
	sanitizeFolderSettingsForUi,
	stripUiConfigMap,
} from "../models/generator-ui";
import { FolderPickerModal } from "./pickers/folder-picker";
import { ObjectEditModal } from "../modals/ObjectEditModal";
import { ArrayEditModal } from "../modals/ArrayEditModal";
import { SUPPORTED_PLATFORMS } from "../models/platform-registry";

export type GeneratorOption = SyncOption | FetchOption;
export type GeneratorFolder = FolderSetting | FetchFolderSetting;
export type GeneratorTab = "Root" | "Vault" | "Folder";

function optionGroup(opt: GeneratorOption): string {
	return (opt as { group?: string }).group ?? "Other";
}

function optionGroupOrder(opt: GeneratorOption): number {
	return (opt as { groupOrder?: number }).groupOrder ?? 0;
}

function folderPathValue(folder: GeneratorFolder, key: string): string {
	const value = folder[key];
	return typeof value === "string" ? value : "";
}

export interface TemplateParseSuccess<TFolderSetting extends GeneratorFolder> {
	ok: true;
	platform: Platform;
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: TFolderSetting[];
	source: TemplateSource;
	warnings: string[];
	unsafeUpdate: boolean;
}

export interface TemplateParseFailure {
	ok: false;
	error: string;
}

export type TemplateParseOutcome<TFolderSetting extends GeneratorFolder> =
	| TemplateParseSuccess<TFolderSetting>
	| TemplateParseFailure;

export interface GeneratorUiConfig<TOption extends GeneratorOption> {
	kind: "Sync" | "Fetch";
	viewTitle: string;
	headerHint: string;
	platformsTitle: string;
	importTemplateLabel: string;
	loadDefaultLabel: string;
	presetsLabel: string;
	savePresetLabel: string;
	generateLabel: string;
	addFolderLabel: string;
	toggleAllFoldersLabel: string;
	removeLabel: string;
	folderHeaderPrefix: string;
	folderPathKey: string;
	folderPathSettingName: string;
	folderPathPlaceholder: string;
	folderPathOption: TOption;
	tabLabels: Record<GeneratorTab, string>;
	tabOverviews: Record<GeneratorTab, string>;
	settingsSuffix: string;
	descTitle: string;
	exampleUsageTitle: string;
	levelBadge: Record<string, string>;
	noRelationshipNotice: string;
	importedNotice: string;
	loadFailedNotice: string;
	noDefaultNotice: string;
	templateNotFoundNotice: string;
	templateFolder: string;
	defaultTemplatePath: string;
	hasPresets: boolean;
	options: TOption[];
	groupVault: boolean;
	groupFolder: boolean;
}

export interface GeneratorActionButtonOptions {
	label: string;
	icon?: string;
	tooltip?: string;
	cta?: boolean;
	warning?: boolean;
	iconOnly?: boolean;
	small?: boolean;
	cls?: string;
	onClick: (evt: MouseEvent) => unknown;
}

interface GeneratorDraftState {
	platform: Platform;
	rootSettings: Record<string, string>;
	vaultSettings: SettingMap;
	folderSettings: GeneratorFolder[];
}

/**
 * Sync / Fetch 两个生成器视图的共享壳层：
 * 负责响应式骨架、头部状态芯片、操作栏、平台列表、左右侧栏、共享设置行渲染与草稿状态显示。
 * 子类只提供选项过滤、引擎解析/生成、默认模板与预设差异。
 */
export abstract class GeneratorViewShell<
	TOption extends GeneratorOption,
	TFolderSetting extends GeneratorFolder,
> extends ItemView {
	platform: Platform = "Airtable";
	rootSettings: Record<string, string> = {};
	vaultSettings: SettingMap = {};
	folderSettings: TFolderSetting[] = [];
	activeOption: TOption | null = null;
	importedFile: TFile | null = null;
	source: TemplateSource | null = null;
	unsafeUpdate = false;
	activeTab: GeneratorTab = "Root";
	platformListCollapsed = false;
	rightPanelCollapsed = false;
	plugin: SyncScriptGeneratorPlugin;

	protected groupCollapsed = new Set<string>();
	protected guideCardDismissed = false;
	private draftSaveState: "saved" | "saving" = "saved";
	protected draft: DraftController<GeneratorDraftState>;
	private leftContainer!: HTMLElement;
	protected middleContainer!: HTMLElement;
	protected rightContainer!: HTMLElement;
	private gridEl!: HTMLElement;
	private statusChipsEl: HTMLElement | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: SyncScriptGeneratorPlugin, kind: "Sync" | "Fetch") {
		super(leaf);
		this.plugin = plugin;
		const draftKind = kind === "Sync" ? "syncDraft" : "fetchDraft";
		this.draft = new DraftController<GeneratorDraftState>({
			app: this.app,
			settings: plugin.settings,
			save: () => plugin.saveSettings(),
			kind: draftKind,
			getState: () => ({
				platform: this.platform,
				rootSettings: this.rootSettings,
				vaultSettings: this.vaultSettings,
				folderSettings: this.folderSettings,
			}),
			applyDraft: (draft: GeneratorDraft, source) => {
				this.platform = draft.platform;
				this.rootSettings = draft.rootSettings;
				this.vaultSettings = normalizeAttachmentSettings(
					stripUiConfigMap(draft.vaultSettings ?? {}),
					this.platform,
					"Vault",
				);
				this.folderSettings = sanitizeFolderSettingsForUi(
					draft.folderSettings,
				) as TFolderSetting[];
				this.source = source;
				const file = source ? this.app.vault.getAbstractFileByPath(source.path) : null;
				this.importedFile = file instanceof TFile ? file : null;
				this.unsafeUpdate = false;
			},
			onSaveStateChange: (saving) => {
				this.draftSaveState = saving ? "saving" : "saved";
				this.updateStatusChips();
			},
		});
	}

	protected abstract getUiConfig(): GeneratorUiConfig<TOption>;
	protected abstract parseTemplateContent(content: string, path: string, mtime: number): TemplateParseOutcome<TFolderSetting>;
	public abstract openImportModal(): void;
	public abstract openRelationshipDiagram(): void;
	public abstract openPresetLoadModal(): void;
	public abstract openPresetSaveModal(): void;
	public abstract openPresetMigration(): void;
	public abstract loadDefaultTemplate(): Promise<void>;
	public abstract generateScript(): Promise<void>;

	async onOpen() {
		await this.draft.start();
		const container = this.contentEl;
		container.empty();
		container.addClass("sync-generator-container");

		const grid = container.createDiv({ cls: "sync-generator-grid" });
		this.gridEl = grid;
		if (this.platformListCollapsed) grid.addClass("platforms-collapsed");
		if (this.rightPanelCollapsed) grid.addClass("right-collapsed");

		this.leftContainer = grid.createDiv({ cls: "sync-generator-left" });
		this.middleContainer = grid.createDiv({ cls: "sync-generator-middle" });
		this.rightContainer = grid.createDiv({ cls: "sync-generator-right" });

		this.renderPlatformList(this.leftContainer);
		this.renderMiddleColumn();
		this.renderRightColumn();
	}

	async onClose() {
		await this.draft.flush();
	}

	getState(): Record<string, unknown> {
		const base = super.getState();
		return {
			...base,
			ssgUi: {
				platformListCollapsed: this.platformListCollapsed,
				rightPanelCollapsed: this.rightPanelCollapsed,
			},
		};
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		await super.setState(state, result);
		if (!state || typeof state !== "object") return;
		const ui = (state as { ssgUi?: { platformListCollapsed?: unknown; rightPanelCollapsed?: unknown } }).ssgUi;
		if (!ui) return;
		if (typeof ui.platformListCollapsed === "boolean") this.platformListCollapsed = ui.platformListCollapsed;
		if (typeof ui.rightPanelCollapsed === "boolean") this.rightPanelCollapsed = ui.rightPanelCollapsed;
	}

	private persistUiState() {
		try {
			void this.app.workspace.requestSaveLayout();
		} catch {
			/* 工作区状态持久化失败不影响当前视图操作 */
		}
	}

	protected getTemplateDisplayName(): string {
		if (this.importedFile) return this.importedFile.name;
		if (this.source) {
			const parts = this.source.path.split("/");
			return parts[parts.length - 1] || this.source.path;
		}
		return t("GENERATOR_UI_NO_TEMPLATE");
	}

	private getTemplatePath(): string {
		return this.importedFile?.path ?? this.source?.path ?? "";
	}

	private isFreshConfig(): boolean {
		return (
			Object.keys(this.rootSettings).length === 0 &&
			Object.keys(this.vaultSettings).length === 0 &&
			this.folderSettings.length === 0
		);
	}

	protected createActionButton(container: HTMLElement, opts: GeneratorActionButtonOptions): HTMLButtonElement {
		const classes = ["ssg-btn"];
		if (opts.cta) classes.push("mod-cta");
		if (opts.warning) classes.push("mod-warning");
		if (opts.iconOnly) classes.push("is-icon-only");
		if (opts.small) classes.push("is-small");
		if (opts.cls) classes.push(opts.cls);
		const button = container.createEl("button", {
			cls: classes.join(" "),
			attr: { type: "button" },
		});
		const tooltip = opts.tooltip ?? opts.label;
		if (tooltip) {
			button.setAttribute("title", tooltip);
			button.setAttribute("aria-label", opts.label || tooltip);
		}
		if (opts.icon) {
			const iconEl = button.createSpan({ cls: "ssg-btn-icon" });
			setIcon(iconEl, opts.icon);
		}
		if (opts.label && !opts.iconOnly) {
			button.createSpan({ cls: "ssg-btn-label", text: opts.label });
		}
		button.onclick = (evt) => {
			void opts.onClick(evt);
		};
		return button;
	}

	renderPlatformList(container: HTMLElement) {
		const config = this.getUiConfig();
		container.empty();

		const header = container.createDiv({ cls: "platform-header" });
		if (!this.platformListCollapsed) {
			header.createEl("h3", { text: config.platformsTitle });
		}
		const toggle = header.createEl("button", {
			cls: "platform-toggle",
			attr: {
				type: "button",
				"aria-label": t("GENERATOR_UI_TOGGLE_PLATFORMS"),
				title: t("GENERATOR_UI_TOGGLE_PLATFORMS"),
			},
		});
		setIcon(toggle, this.platformListCollapsed ? "chevrons-right" : "chevrons-left");
		toggle.onclick = () => {
			this.platformListCollapsed = !this.platformListCollapsed;
			const grid = this.gridEl ?? container.closest(".sync-generator-grid");
			if (grid) {
				if (this.platformListCollapsed) grid.addClass("platforms-collapsed");
				else grid.removeClass("platforms-collapsed");
			}
			this.persistUiState();
			this.renderPlatformList(container);
		};

		const list = container.createEl("ul", {
			cls: this.platformListCollapsed
				? "platform-list platform-list-collapsed"
				: "platform-list",
		});
		for (const platform of this.getSupportedPlatforms()) {
			const active = isPlatformActive(platform, this.platform);
			const item = list.createEl("li", {
				cls: `platform-item${active ? " is-active" : ""}`,
				attr: { "data-platform": platform },
			});
			const button = item.createEl("button", {
				cls: "platform-item-btn",
				attr: {
					type: "button",
					"aria-label": platform,
					"aria-pressed": String(active),
					title: platform,
				},
			});
			button.createSpan({ cls: "platform-full", text: platform });
			button.createSpan({ cls: "platform-abbr", text: platformAbbreviation(platform) });
			button.onclick = () => {
				void this.handlePlatformClick(platform);
			};
		}

		this.renderCurrentTemplateSection(container, config);
	}

	protected getSupportedPlatforms(): Platform[] {
		return [...SUPPORTED_PLATFORMS];
	}

	private renderCurrentTemplateSection(container: HTMLElement, config: GeneratorUiConfig<TOption>) {
		const templateName = this.getTemplateDisplayName();
		const templatePath = this.getTemplatePath();
		if (this.platformListCollapsed) {
			const compact = container.createDiv({ cls: "ssg-current-template-compact" });
			this.createActionButton(compact, {
				label: t("GENERATOR_UI_BTN_IMPORT"),
				icon: "import",
				iconOnly: true,
				small: true,
				tooltip: `${t("GENERATOR_UI_CURRENT_TEMPLATE_TITLE")}: ${templateName}`,
				onClick: () => this.openImportModal(),
			});
			return;
		}
		const section = container.createDiv({ cls: "ssg-side-section ssg-current-template" });
		section.createDiv({ cls: "ssg-side-title", text: t("GENERATOR_UI_CURRENT_TEMPLATE_TITLE") });
		const nameEl = section.createDiv({ cls: "ssg-current-template-name", text: templateName });
		if (templatePath) nameEl.setAttribute("title", templatePath);
		this.createActionButton(section, {
			label: t("GENERATOR_UI_BTN_IMPORT"),
			icon: "import",
			small: true,
			onClick: () => this.openImportModal(),
		});
		const configured = !!config.defaultTemplatePath;
		const status = section.createDiv({
			cls: `ssg-default-status${configured ? " is-set" : ""}`,
			text: t(
				configured
					? "GENERATOR_UI_DEFAULT_TEMPLATE_CONFIGURED"
					: "GENERATOR_UI_DEFAULT_TEMPLATE_UNCONFIGURED",
			),
		});
		if (configured) status.setAttribute("title", config.defaultTemplatePath);
	}

	protected setActivePlatform(platform: Platform) {
		const root = this.leftContainer ?? this.containerEl;
		root.findAll(".platform-item").forEach((el) => {
			const active = isPlatformActive(el.getAttribute("data-platform"), platform);
			if (active) el.addClass("is-active");
			else el.removeClass("is-active");
			const button = el.querySelector(".platform-item-btn");
			if (button) button.setAttribute("aria-pressed", String(active));
		});
	}

	private async handlePlatformClick(target: Platform) {
		if (target === this.platform) return;
		if (
			this.draft.hasDirty() &&
			!(await confirmAction(
				this.app,
				t("GENERATOR_UI_CONFIRM_SWITCH_TITLE"),
				t("GENERATOR_UI_CONFIRM_SWITCH_MESSAGE"),
				t("GENERATOR_UI_CONFIRM_SWITCH_ACCEPT"),
			))
		) {
			return;
		}
		await this.draft.flush();
		this.platform = target;
		this.importedFile = null;
		this.source = null;
		this.draft.setSource(null);
		this.rootSettings = {};
		this.vaultSettings = {};
		this.folderSettings = [];
		this.activeOption = null;
		this.activeTab = "Root";
		this.groupCollapsed.clear();
		this.guideCardDismissed = false;

		this.setActivePlatform(target);
		this.renderPlatformList(this.leftContainer);
		this.renderMiddleColumn();
		this.renderRightColumn();
		this.draft.markDirty();
	}

	renderMiddleColumn() {
		if (!this.middleContainer) return;
		const config = this.getUiConfig();
		const scrollTop = this.middleContainer.scrollTop;
		this.middleContainer.empty();
		this.statusChipsEl = null;

		const header = this.middleContainer.createDiv({ cls: "ssg-header" });
		const main = header.createDiv({ cls: "ssg-header-main" });
		main.createEl("h2", {
			cls: "ssg-header-title",
			text: `${config.viewTitle} · ${this.platform}`,
		});
		main.createDiv({ cls: "ssg-header-hint", text: config.headerHint });
		const chips = main.createDiv({ cls: "ssg-status-chips" });
		this.statusChipsEl = chips;
		this.populateStatusChips(chips);

		const headerActions = header.createDiv({ cls: "ssg-header-actions" });
		this.createActionButton(headerActions, {
			label: config.generateLabel,
			icon: "play",
			cta: true,
			onClick: () => this.generateScript(),
		});

		const body = this.middleContainer.createDiv({ cls: "ssg-body" });
		this.renderActionBar(body, config);
		this.renderTabs(body, config);
		const formContainer = body.createDiv({ cls: "settings-form" });
		this.renderForm(formContainer, config);
		this.middleContainer.scrollTop = scrollTop;
	}

	private populateStatusChips(chips: HTMLElement) {
		chips.empty();
		const hasTemplate = !!(this.importedFile || this.source);
		const templateChip = chips.createSpan({
			cls: `ssg-chip${hasTemplate ? " is-accent" : " is-muted"}`,
		});
		const templateIcon = templateChip.createSpan({ cls: "ssg-chip-icon" });
		setIcon(templateIcon, hasTemplate ? "file-text" : "file-plus");
		templateChip.createSpan({
			text: `${t("GENERATOR_UI_STATUS_CURRENT_TEMPLATE")}: ${this.getTemplateDisplayName()}`,
		});
		const templatePath = this.getTemplatePath();
		if (templatePath) templateChip.setAttribute("title", templatePath);

		if (this.unsafeUpdate) {
			const warningChip = chips.createSpan({ cls: "ssg-chip is-warning" });
			const warningIcon = warningChip.createSpan({ cls: "ssg-chip-icon" });
			setIcon(warningIcon, "alert-triangle");
			warningChip.createSpan({ text: t("GENERATOR_UI_STATUS_UNKNOWN_FIELDS") });
		}

		const saving = this.draftSaveState === "saving";
		const draftChip = chips.createSpan({
			cls: `ssg-chip is-draft${saving ? " is-saving" : ""}`,
		});
		const draftIcon = draftChip.createSpan({ cls: "ssg-chip-icon" });
		setIcon(draftIcon, saving ? "loader" : "check");
		draftChip.createSpan({
			text: t(saving ? "GENERATOR_UI_STATUS_SAVING" : "GENERATOR_UI_STATUS_SAVED"),
		});
	}

	private updateStatusChips() {
		if (this.statusChipsEl && this.statusChipsEl.isConnected) {
			this.populateStatusChips(this.statusChipsEl);
		}
	}

	private renderActionBar(body: HTMLElement, config: GeneratorUiConfig<TOption>) {
		const actionBar = body.createDiv({ cls: "action-bar" });

		const templateGroup = actionBar.createDiv({ cls: "ssg-action-group" });
		this.createActionButton(templateGroup, {
			label: config.importTemplateLabel,
			icon: "import",
			onClick: () => this.openImportModal(),
		});
		if (config.defaultTemplatePath) {
			this.createActionButton(templateGroup, {
				label: config.loadDefaultLabel,
				icon: "file-down",
				onClick: () => this.loadDefaultTemplate(),
			});
		}

		const presetGroup = actionBar.createDiv({ cls: "ssg-action-group" });
		this.createActionButton(presetGroup, {
			label: config.presetsLabel,
			icon: "bookmark",
			onClick: () => this.openPresetLoadModal(),
		});
		this.createActionButton(presetGroup, {
			label: config.savePresetLabel,
			icon: "save",
			onClick: () => this.openPresetSaveModal(),
		});

		const auxGroup = actionBar.createDiv({ cls: "ssg-action-group ssg-action-group-end" });
		const diagramLabel = t("actions.viewDiagram");
		this.createActionButton(auxGroup, {
			label: diagramLabel,
			icon: "git-branch",
			iconOnly: true,
			tooltip: diagramLabel,
			onClick: () => this.openRelationshipDiagram(),
		});
		this.createActionButton(auxGroup, {
			label: t("GENERATOR_UI_BTN_MORE"),
			icon: "more-horizontal",
			iconOnly: true,
			tooltip: t("GENERATOR_UI_BTN_MORE"),
			onClick: (evt) => this.openMoreMenu(evt),
		});
	}

	private openMoreMenu(evt: MouseEvent) {
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle(t("GENERATOR_UI_BTN_MIGRATE_PRESET"))
				.setIcon("arrow-right-left")
				.onClick(() => this.openPresetMigration()),
		);
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(t("GENERATOR_UI_BTN_DISCARD_DRAFT"))
				.setIcon("trash")
				.setWarning(true)
				.onClick(() => {
					void this.discardDraft();
				}),
		);
		menu.showAtMouseEvent(evt);
	}

	protected async discardDraft() {
		const confirmed = await confirmAction(
			this.app,
			t("GENERATOR_UI_CONFIRM_DISCARD_TITLE"),
			t("GENERATOR_UI_CONFIRM_DISCARD_MESSAGE"),
			t("GENERATOR_UI_CONFIRM_DISCARD_ACCEPT"),
		);
		if (!confirmed) return;
		this.rootSettings = {};
		this.vaultSettings = {};
		this.folderSettings = [];
		this.source = null;
		this.importedFile = null;
		this.unsafeUpdate = false;
		this.activeOption = null;
		this.groupCollapsed.clear();
		this.guideCardDismissed = false;
		this.draft.clear();
		await this.plugin.saveSettings();
		this.renderPlatformList(this.leftContainer);
		this.renderMiddleColumn();
		this.renderRightColumn();
	}

	private renderTabs(body: HTMLElement, config: GeneratorUiConfig<TOption>) {
		const tabsContainer = body.createDiv({
			cls: "settings-tabs",
			attr: { role: "tablist", "aria-label": config.viewTitle },
		});
		const tabs: GeneratorTab[] = ["Root", "Vault", "Folder"];
		tabs.forEach((tab, index) => {
			const selected = this.activeTab === tab;
			const button = tabsContainer.createEl("button", {
				cls: `settings-tab-btn${selected ? " is-active" : ""}`,
				text: `${config.tabLabels[tab]}${config.settingsSuffix}`,
				attr: {
					type: "button",
					role: "tab",
					"data-tab": tab,
					"aria-selected": String(selected),
					tabindex: selected ? "0" : "-1",
				},
			});
			button.onclick = () => {
				if (this.activeTab === tab) return;
				this.activeTab = tab;
				this.renderMiddleColumn();
			};
			button.onkeydown = (evt) => {
				let next: GeneratorTab | null = null;
				if (evt.key === "ArrowRight") next = tabs[(index + 1) % tabs.length] ?? null;
				else if (evt.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length] ?? null;
				else if (evt.key === "Home") next = tabs[0] ?? null;
				else if (evt.key === "End") next = tabs[tabs.length - 1] ?? null;
				if (!next) return;
				evt.preventDefault();
				this.activeTab = next;
				this.renderMiddleColumn();
				const target = this.middleContainer.querySelector(`.settings-tab-btn[data-tab="${next}"]`);
				if (target instanceof HTMLElement) target.focus();
			};
		});
	}

	private renderForm(formContainer: HTMLElement, config: GeneratorUiConfig<TOption>) {
		if (!this.source && !this.importedFile && !this.guideCardDismissed && this.isFreshConfig()) {
			this.renderGuideCard(formContainer, config);
		}

		if (this.activeTab === "Root") {
			formContainer.createDiv({ cls: "ssg-tab-note", text: t("GENERATOR_UI_ROOT_HINT") });
			const rootOptions = config.options.filter(
				(opt) =>
					opt.level === "Root" &&
					(opt.platforms.includes(this.platform) || opt.platforms.length === 0),
			);
			rootOptions.forEach((opt) => this.renderOption(formContainer, opt, this.rootSettings, "Root"));
			return;
		}

		if (this.activeTab === "Vault") {
			const vaultOptions = config.options
				.filter(
					(opt) =>
						opt.level === "Vault" &&
						(opt.platforms.includes(this.platform) || opt.platforms.length === 0),
				)
				.sort((a, b) => optionGroupOrder(a) - optionGroupOrder(b));
			if (config.groupVault) {
				this.renderGroupedOptions(formContainer, vaultOptions, this.vaultSettings, "Vault", "vault");
			} else {
				vaultOptions.forEach((opt) =>
					this.renderOption(formContainer, opt, this.vaultSettings, "Vault"),
				);
			}
			return;
		}

		this.renderFolderTab(formContainer, config);
	}

	private renderGuideCard(formContainer: HTMLElement, config: GeneratorUiConfig<TOption>) {
		const card = formContainer.createDiv({ cls: "ssg-guide-card" });
		const head = card.createDiv({ cls: "ssg-guide-head" });
		const textWrap = head.createDiv({ cls: "ssg-guide-text" });
		textWrap.createDiv({ cls: "ssg-guide-title", text: t("GENERATOR_UI_GUIDE_TITLE") });
		textWrap.createDiv({ cls: "ssg-guide-desc", text: t("GENERATOR_UI_GUIDE_DESC") });
		const closeButton = head.createEl("button", {
			cls: "ssg-icon-btn",
			attr: {
				type: "button",
				"aria-label": t("GENERATOR_UI_GUIDE_CLOSE"),
				title: t("GENERATOR_UI_GUIDE_CLOSE"),
			},
		});
		setIcon(closeButton, "x");
		closeButton.onclick = () => {
			this.guideCardDismissed = true;
			card.remove();
		};

		const actions = card.createDiv({ cls: "ssg-guide-actions" });
		this.createActionButton(actions, {
			label: config.importTemplateLabel,
			icon: "import",
			onClick: () => this.openImportModal(),
		});
		const hasDefault = !!config.defaultTemplatePath;
		if (hasDefault) {
			this.createActionButton(actions, {
				label: config.loadDefaultLabel,
				icon: "file-down",
				onClick: () => this.loadDefaultTemplate(),
			});
		}
		if (config.hasPresets) {
			this.createActionButton(actions, {
				label: config.presetsLabel,
				icon: "bookmark",
				onClick: () => this.openPresetLoadModal(),
			});
		}
		if (!hasDefault && !config.hasPresets) {
			card.createDiv({ cls: "ssg-guide-note", text: t("GENERATOR_UI_GUIDE_NO_DEFAULT") });
		}
	}

	private renderGroupedOptions(
		container: HTMLElement,
		options: TOption[],
		target: SettingMap,
		level: "Vault" | "Folder",
		scope: string,
	) {
		const grouped: Record<string, TOption[]> = {};
		options.forEach((opt) => {
			const groupName = this.translateGroupName(optionGroup(opt));
			if (!grouped[groupName]) grouped[groupName] = [];
			grouped[groupName]?.push(opt);
		});

		Object.entries(grouped).forEach(([groupName, groupOptions]) => {
			const key = groupCollapseKey(scope, groupName);
			const collapsed = this.groupCollapsed.has(key);
			const groupDiv = container.createDiv({
				cls: `folder-group-block${collapsed ? " is-collapsed" : ""}`,
			});
			const header = groupDiv.createDiv({
				cls: "folder-group-header",
				attr: {
					role: "button",
					tabindex: "0",
					"aria-expanded": String(!collapsed),
					"aria-label": groupName,
				},
			});
			const titleContainer = header.createDiv({ cls: "folder-group-title" });
			const iconSpan = titleContainer.createSpan({ cls: "folder-group-toggle-icon" });
			setIcon(iconSpan, "chevron-down");
			titleContainer.createEl("span", { text: groupName });

			const toggle = () => {
				const nowCollapsed = !groupDiv.hasClass("is-collapsed");
				if (nowCollapsed) {
					groupDiv.addClass("is-collapsed");
					this.groupCollapsed.add(key);
				} else {
					groupDiv.removeClass("is-collapsed");
					this.groupCollapsed.delete(key);
				}
				header.setAttribute("aria-expanded", String(!nowCollapsed));
			};
			header.onclick = toggle;
			header.onkeydown = (evt) => {
				if (evt.key === "Enter" || evt.key === " ") {
					evt.preventDefault();
					toggle();
				}
			};

			const content = groupDiv.createDiv({ cls: "folder-group-content" });
			groupOptions.forEach((opt) => this.renderOption(content, opt, target, level));
		});
	}

	private translateGroupName(group: string): string {
		switch (group) {
			case "Basic":
				return t("GENERATOR_VIEW_GROUP_BASIC");
			case "Advanced":
				return t("GENERATOR_VIEW_GROUP_ADVANCED");
			case "Extract":
				return t("GENERATOR_VIEW_GROUP_EXTRACT");
			case "Attachment":
				return t("attachment.group");
			case "Other":
				return t("GENERATOR_VIEW_GROUP_OTHER");
			default:
				return group;
		}
	}

	private renderFolderTab(formContainer: HTMLElement, config: GeneratorUiConfig<TOption>) {
		if (this.folderSettings.length === 0) {
			const empty = formContainer.createDiv({ cls: "ssg-empty-state" });
			const iconEl = empty.createDiv({ cls: "ssg-empty-icon" });
			setIcon(iconEl, "folder-plus");
			empty.createDiv({ cls: "ssg-empty-title", text: t("GENERATOR_UI_FOLDER_EMPTY_TITLE") });
			empty.createDiv({ cls: "ssg-empty-desc", text: config.tabOverviews.Folder });
			this.createActionButton(empty, {
				label: config.addFolderLabel,
				icon: "plus",
				cta: true,
				onClick: () => this.addFolder(config),
			});
			return;
		}

		const actions = formContainer.createDiv({ cls: "ssg-folder-action-container" });
		this.createActionButton(actions, {
			label: config.addFolderLabel,
			icon: "plus",
			cta: true,
			onClick: () => this.addFolder(config),
		});
		if (this.folderSettings.length > 1) {
			this.createActionButton(actions, {
				label: config.toggleAllFoldersLabel,
				icon: "chevrons-up-down",
				onClick: () => this.toggleAllFolders(),
			});
		}

		this.folderSettings.forEach((folder, index) =>
			this.renderFolderCard(formContainer, folder, index, config),
		);
	}

	private addFolder(config: GeneratorUiConfig<TOption>) {
		const folder = { [config.folderPathKey]: "" } as unknown as TFolderSetting;
		this.folderSettings.unshift(folder);
		this.draft.markDirty();
		this.renderMiddleColumn();
	}

	private toggleAllFolders() {
		const allCollapsed = this.folderSettings.every((folder) => folder.collapsed);
		const nextCollapsed = !allCollapsed;
		const blocks = this.middleContainer.findAll(".folder-setting-block");
		this.folderSettings.forEach((folder, index) => {
			folder.collapsed = nextCollapsed;
			const block = blocks[index];
			if (!block) return;
			if (nextCollapsed) block.addClass("is-collapsed");
			else block.removeClass("is-collapsed");
			const header = block.querySelector(".folder-header");
			if (header) header.setAttribute("aria-expanded", String(!nextCollapsed));
		});
	}

	private renderFolderCard(
		formContainer: HTMLElement,
		folder: TFolderSetting,
		index: number,
		config: GeneratorUiConfig<TOption>,
	) {
		const pathValue = folderPathValue(folder, config.folderPathKey);
		const collapsed = !!folder.collapsed;
		const folderDiv = formContainer.createDiv({
			cls: `folder-setting-block${collapsed ? " is-collapsed" : ""}`,
		});
		const folderLabel = `${config.folderHeaderPrefix}${pathValue ? `: ${pathValue}` : ""}`;
		const header = folderDiv.createDiv({
			cls: "folder-header",
			attr: {
				role: "button",
				tabindex: "0",
				"aria-expanded": String(!collapsed),
				"aria-label": folderLabel,
			},
		});
		const titleContainer = header.createDiv({ cls: "folder-title" });
		const iconSpan = titleContainer.createSpan({ cls: "folder-toggle-icon" });
		setIcon(iconSpan, "chevron-down");
		const titleText = titleContainer.createSpan({
			cls: "folder-title-text",
			text: folderLabel,
		});
		if (pathValue) titleText.setAttribute("title", pathValue);

		const toggle = () => {
			folder.collapsed = !folder.collapsed;
			if (folder.collapsed) folderDiv.addClass("is-collapsed");
			else folderDiv.removeClass("is-collapsed");
			header.setAttribute("aria-expanded", String(!folder.collapsed));
		};
		header.onclick = (evt) => {
			if ((evt.target as HTMLElement).closest("button")) return;
			toggle();
		};
		header.onkeydown = (evt) => {
			if ((evt.target as HTMLElement).closest("button")) return;
			if (evt.key === "Enter" || evt.key === " ") {
				evt.preventDefault();
				toggle();
			}
		};

		const removeButton = header.createEl("button", {
			cls: "ssg-icon-btn ssg-folder-remove mod-warning",
			attr: {
				type: "button",
				"aria-label": config.removeLabel,
				title: config.removeLabel,
			},
		});
		setIcon(removeButton, "trash-2");
		removeButton.onclick = (evt) => {
			evt.stopPropagation();
			this.folderSettings.splice(index, 1);
			this.draft.markDirty();
			this.renderMiddleColumn();
		};

		const contentDiv = folderDiv.createDiv({ cls: "folder-content" });
		const pathSetting = new Setting(contentDiv)
			.setName(config.folderPathSettingName)
			.setClass("ssg-setting-row");
		this.addRequiredMark(pathSetting);
		const inlineHelp = contentDiv.createDiv({ cls: "ssg-inline-help" });
		const updateFolderTitle = () => {
			const currentPath = folderPathValue(folder, config.folderPathKey);
			const label = `${config.folderHeaderPrefix}${currentPath ? `: ${currentPath}` : ""}`;
			titleText.setText(label);
			titleText.setAttribute("title", currentPath || config.folderPathSettingName);
			header.setAttribute("aria-label", label);
		};
		pathSetting.addText((text) => {
			text.setPlaceholder(config.folderPathPlaceholder)
				.setValue(pathValue)
				.onChange((val) => {
					folder[config.folderPathKey] = val;
					updateFolderTitle();
					this.draft.markDirty();
				});
			this.addFocusListener(text.inputEl, config.folderPathOption, inlineHelp);
		});
		pathSetting.addButton((button) => {
			button
				.setButtonText(t(config.kind === "Sync" ? "GENERATOR_VIEW_BTN_BROWSE" : "FETCH_GENERATOR_VIEW_BTN_BROWSE"))
				.setIcon("folder")
				.onClick(() => {
					new FolderPickerModal(this.app, (selectedFolder) => {
						folder[config.folderPathKey] = selectedFolder.path;
						this.draft.markDirty();
						this.renderMiddleColumn();
					}).open();
				});
		});

		const folderOptions = config.options
			.filter(
				(opt) =>
					opt.level === "Folder" &&
					opt.name !== config.folderPathKey &&
					(opt.platforms.includes(this.platform) || opt.platforms.length === 0),
			)
			.sort((a, b) => optionGroupOrder(a) - optionGroupOrder(b));
		if (config.groupFolder) {
			this.renderGroupedOptions(
				contentDiv,
				folderOptions,
				folder as unknown as SettingMap,
				"Folder",
				`folder:${index}`,
			);
		} else {
			folderOptions.forEach((opt) =>
				this.renderOption(contentDiv, opt, folder as unknown as SettingMap, "Folder"),
			);
		}
	}

	protected addFocusListener(el: HTMLElement, opt: TOption, inlineHelpEl?: HTMLElement) {
		const activate = () => {
			this.activeOption = opt;
			this.renderRightColumn();
			this.showInlineHelp(inlineHelpEl, opt);
		};
		el.addEventListener("focus", activate);
		el.addEventListener("click", activate);
	}

	private showInlineHelp(inlineHelpEl: HTMLElement | undefined, opt: TOption) {
		if (!inlineHelpEl) return;
		this.contentEl.findAll(".ssg-inline-help.is-visible").forEach((el) => el.removeClass("is-visible"));
		const config = this.getUiConfig();
		inlineHelpEl.empty();
		const head = inlineHelpEl.createDiv({ cls: "ssg-inline-help-head" });
		head.createSpan({ cls: "ssg-inline-help-title", text: opt.title || opt.name });
		head.createSpan({
			cls: "help-badge",
			text: config.levelBadge[opt.level] || opt.level,
		});
		inlineHelpEl.createDiv({ cls: "help-key", text: opt.name });
		inlineHelpEl.createDiv({ cls: "help-desc", text: opt.description });
		if (opt.example) {
			inlineHelpEl.createEl("h5", { text: config.exampleUsageTitle });
			inlineHelpEl.createEl("pre", { cls: "help-example", text: opt.example });
		}
		inlineHelpEl.addClass("is-visible");
	}

	private addRequiredMark(setting: Setting) {
		const mark = setting.nameEl.createSpan({ cls: "ssg-required-mark", text: "*" });
		mark.setAttribute("aria-label", t("GENERATOR_UI_REQUIRED_MARK_TOOLTIP"));
		mark.setAttribute("title", t("GENERATOR_UI_REQUIRED_MARK_TOOLTIP"));
	}

	protected renderOption(
		container: HTMLElement,
		opt: TOption,
		target: SettingMap,
		section: string,
	) {
		const wrapper = container.createDiv({ cls: "ssg-option-row" });
		this.renderOptionContent(wrapper, opt, target, section);
	}

	private renderOptionContent(
		wrapper: HTMLElement,
		opt: TOption,
		target: SettingMap,
		section: string,
	) {
		const s = new Setting(wrapper)
			.setName(opt.title || opt.name)
			.setClass("ssg-setting-row");
		if (opt.required) this.addRequiredMark(s);

		const inlineHelp = wrapper.createDiv({ cls: "ssg-inline-help" });
		const handleFocus = (el: HTMLElement) => this.addFocusListener(el, opt, inlineHelp);
		const markDirty = () => this.draft.markDirty();
		const rerenderRow = () => {
			wrapper.empty();
			this.renderOptionContent(wrapper, opt, target, section);
		};
		addAttachmentSourceControl(s, target, opt.name, section, rerenderRow, markDirty, this.platform);
		const sourceSelect = s.controlEl.querySelector("select");
		if (sourceSelect instanceof HTMLElement) handleFocus(sourceSelect);

		const currentSource = target[opt.name];
		const followsGlobal =
			!!currentSource &&
			typeof currentSource === "object" &&
			!Array.isArray(currentSource) &&
			"kind" in currentSource &&
			currentSource.kind === "globalSetting";
		if (followsGlobal) {
			s.addText((text) => text.setValue(t("attachment.source.global")).setDisabled(true));
			handleFocus(s.controlEl);
			return;
		}

		if (opt.valueType === "boolean") {
			s.addToggle((toggle) => {
				toggle
					.setValue(Boolean(target[opt.name] ?? opt.defaultValue === "true"))
					.onChange((val) => {
						target[opt.name] = val;
						markDirty();
					});
				handleFocus(toggle.toggleEl);
			});
		} else if (opt.valueType === "object") {
			this.renderJsonField(s, wrapper, opt, target, markDirty, handleFocus, false);
		} else if (opt.valueType === "array") {
			this.renderJsonField(s, wrapper, opt, target, markDirty, handleFocus, true);
		} else if (opt.valueType === "number") {
			s.addText((text) => {
				text.inputEl.type = "number";
				const placeholder = opt.example || (opt.defaultValue !== "无" ? opt.defaultValue : "");
				text.setPlaceholder(placeholder)
					.setValue(attachmentDisplayValue(target, opt.name, opt.defaultValue))
					.onChange((val) => {
						applyAttachmentNumberInput(target, opt.name, val);
						markDirty();
					});
				handleFocus(text.inputEl);
			});
		} else {
			s.addText((text) => {
				const fallback = opt.defaultValue === "无" ? "" : opt.defaultValue;
				text.setPlaceholder(opt.example || fallback)
					.setValue(attachmentDisplayValue(target, opt.name, fallback))
					.onChange((val) => {
						target[opt.name] = val;
						markDirty();
					});
				handleFocus(text.inputEl);
			});
		}
	}

	private renderJsonField(
		s: Setting,
		wrapper: HTMLElement,
		opt: TOption,
		target: SettingMap,
		markDirty: () => void,
		handleFocus: (el: HTMLElement) => void,
		isArray: boolean,
	) {
		s.addExtraButton((btn) => {
			btn
				.setIcon("pencil")
				.setTooltip(
					t(isArray ? "GENERATOR_VIEW_TOOLTIP_EDIT_ARRAY" : "GENERATOR_VIEW_TOOLTIP_EDIT_OBJECT"),
				)
				.onClick(() => {
					if (isArray) {
						let currentData = target[opt.name];
						if (typeof currentData === "string") {
							try {
								currentData = JSON.parse(currentData) as SettingValue;
							} catch {
								currentData = [];
							}
						}
						if (!Array.isArray(currentData)) currentData = [];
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
					} else {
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
					}
				});
		});

		const errorEl = wrapper.createDiv({ cls: "ssg-field-error" });
		s.addTextArea((text) => {
			let displayValue = "";
			if (isArray && this.getUiConfig().kind === "Fetch") {
				displayValue = attachmentDisplayValue(target, opt.name, opt.defaultValue);
			} else {
				displayValue = target[opt.name] ? JSON.stringify(target[opt.name], null, 2) : "";
			}
			text
				.setPlaceholder(opt.example || "")
				.setValue(displayValue)
				.onChange((val) => {
					try {
						const parsed = JSON.parse(val) as SettingValue;
						text.inputEl.removeClass("is-invalid");
						errorEl.removeClass("is-visible");
						errorEl.empty();
						target[opt.name] = parsed;
						markDirty();
					} catch {
						text.inputEl.addClass("is-invalid");
						errorEl.addClass("is-visible");
						errorEl.setText(t("GENERATOR_UI_INVALID_JSON"));
					}
				});
			handleFocus(text.inputEl);
		});
	}

	private isDrawerWidth(): boolean {
		const width = this.contentEl.clientWidth;
		return width > 760 && width <= 1000;
	}

	renderRightColumn() {
		if (!this.rightContainer) return;
		const config = this.getUiConfig();
		const grid = this.gridEl ?? this.rightContainer.closest(".sync-generator-grid");
		if (grid) {
			if (this.rightPanelCollapsed) grid.addClass("right-collapsed");
			else grid.removeClass("right-collapsed");
		}
		this.rightContainer.empty();

		if (this.rightPanelCollapsed) {
			this.rightContainer.addClass("is-collapsed");
			this.rightContainer.removeClass("is-expanded");
			const toggleOnly = this.rightContainer.createEl("button", {
				cls: "help-toggle-only",
				attr: {
					type: "button",
					"aria-label": t("GENERATOR_UI_TOGGLE_HELP"),
					title: t("GENERATOR_UI_TOGGLE_HELP"),
				},
			});
			setIcon(toggleOnly, "chevrons-left");
			toggleOnly.onclick = () => {
				this.rightPanelCollapsed = false;
				if (this.isDrawerWidth()) this.rightContainer.addClass("is-expanded");
				this.persistUiState();
				this.renderRightColumn();
			};
			return;
		}

		this.rightContainer.removeClass("is-collapsed");
		if (!this.isDrawerWidth()) this.rightContainer.removeClass("is-expanded");

		const header = this.rightContainer.createDiv({ cls: "help-header" });
		header.createEl("h3", { text: config.descTitle });
		const expanded = this.rightContainer.hasClass("is-expanded");
		const toggle = header.createEl("button", {
			cls: "help-toggle",
			attr: {
				type: "button",
				"aria-label": t("GENERATOR_UI_TOGGLE_HELP"),
				title: t("GENERATOR_UI_TOGGLE_HELP"),
			},
		});
		setIcon(toggle, expanded ? "chevrons-left" : "chevrons-right");
		toggle.onclick = () => {
			if (this.isDrawerWidth()) {
				const nowExpanded = this.rightContainer.hasClass("is-expanded")
					? (this.rightContainer.removeClass("is-expanded"), false)
					: (this.rightContainer.addClass("is-expanded"), true);
				setIcon(toggle, nowExpanded ? "chevrons-left" : "chevrons-right");
				return;
			}
			this.rightPanelCollapsed = true;
			this.persistUiState();
			this.renderRightColumn();
		};

		if (this.activeOption) {
			const opt = this.activeOption;
			const wrapper = this.rightContainer.createDiv({ cls: "help-content" });
			wrapper.createEl("h4", {
				text: opt.title || opt.name,
				cls: "help-title",
			});
			wrapper.createSpan({
				cls: "help-badge",
				text: config.levelBadge[opt.level] || opt.level,
			});
			wrapper.createDiv({ cls: "help-key", text: opt.name });
			wrapper.createDiv({ text: opt.description, cls: "help-desc" });
			if (opt.example) {
				wrapper.createEl("h5", { text: config.exampleUsageTitle });
				wrapper.createEl("pre", { text: opt.example, cls: "help-example" });
			}
			return;
		}

		const overview = this.rightContainer.createDiv({ cls: "help-content help-overview" });
		overview.createDiv({
			cls: "help-section-title",
			text: `${config.tabLabels[this.activeTab]}${config.settingsSuffix}`,
		});
		overview.createEl("p", {
			cls: "help-overview-desc",
			text: config.tabOverviews[this.activeTab],
		});
		overview.createEl("h5", { text: t("GENERATOR_UI_HELP_TIPS_TITLE") });
		const tips = overview.createEl("ul", { cls: "help-tips" });
		[
			t("GENERATOR_UI_HELP_TIP_CLICK"),
			t("GENERATOR_UI_HELP_TIP_REQUIRED"),
			t("GENERATOR_UI_HELP_TIP_AUTOSAVE"),
		].forEach((tip) => tips.createEl("li", { text: tip }));
		overview.createEl("h5", { text: t("GENERATOR_UI_HELP_SUMMARY_TITLE") });
		const summary = overview.createDiv({ cls: "help-summary" });
		this.addSummaryRow(summary, t("GENERATOR_UI_HELP_SUMMARY_PLATFORM"), this.platform);
		this.addSummaryRow(
			summary,
			t("GENERATOR_UI_HELP_SUMMARY_FOLDERS"),
			String(this.folderSettings.length),
		);
		this.addSummaryRow(
			summary,
			t("GENERATOR_UI_HELP_SUMMARY_SOURCE"),
			this.getTemplateDisplayName(),
		);
	}

	private addSummaryRow(container: HTMLElement, label: string, value: string) {
		const row = container.createDiv({ cls: "help-summary-row" });
		row.createSpan({ cls: "help-summary-label", text: label });
		row.createSpan({ cls: "help-summary-value", text: value });
	}

	async importTemplate(file: TFile) {
		if (
			this.draft.hasDirty() &&
			!(await confirmAction(
				this.app,
				t("GENERATOR_UI_CONFIRM_IMPORT_TITLE"),
				t("GENERATOR_UI_CONFIRM_IMPORT_MESSAGE"),
				t("GENERATOR_UI_CONFIRM_IMPORT_ACCEPT"),
			))
		) {
			return;
		}
		await this.draft.flush();
		let content: string;
		try {
			content = await this.app.vault.read(file);
		} catch (error) {
			new Notice(t("GENERATOR_UI_NOTICE_READ_FAILED").replace("${error}", String(error)));
			return;
		}
		const result = this.parseTemplateContent(content, file.path, file.stat.mtime);
		if (!result.ok) {
			new Notice(t("GENERATOR_UI_NOTICE_IMPORT_FAILED").replace("${error}", result.error));
			return;
		}
		const config = this.getUiConfig();
		this.platform = result.platform;
		this.rootSettings = result.rootSettings;
		this.vaultSettings = normalizeAttachmentSettings(result.vaultSettings, this.platform, "Vault");
		this.folderSettings = result.folderSettings;
		this.importedFile = file;
		this.source = result.source;
		this.draft.setSource(result.source);
		this.unsafeUpdate = result.unsafeUpdate;
		this.activeOption = null;
		this.groupCollapsed.clear();
		this.guideCardDismissed = false;

		const message = result.unsafeUpdate
			? t("GENERATOR_UI_NOTICE_UNSAFE_IMPORTED").replace("${file}", file.basename)
			: config.importedNotice.replace("${file}", file.basename);
		new Notice(message);
		for (const warning of result.warnings) new Notice(warning);

		this.setActivePlatform(this.platform);
		this.renderPlatformList(this.leftContainer);
		this.renderMiddleColumn();
		this.renderRightColumn();
		this.draft.markDirty();
	}

	protected applyPresetState(
		platform: Platform,
		rootSettings: Record<string, string>,
		vaultSettings: SettingMap,
		folderSettings: TFolderSetting[],
	) {
		this.platform = platform;
		this.rootSettings = { ...rootSettings };
		this.vaultSettings = normalizeAttachmentSettings(
			stripUiConfigMap(vaultSettings),
			platform,
			"Vault",
		);
		this.folderSettings = sanitizeFolderSettingsForUi(
			JSON.parse(JSON.stringify(folderSettings)) as Record<string, unknown>[],
		) as TFolderSetting[];
		this.importedFile = null;
		this.source = null;
		this.draft.setSource(null);
		this.activeOption = null;
		this.unsafeUpdate = false;
		this.groupCollapsed.clear();

		this.setActivePlatform(this.platform);
		this.renderPlatformList(this.leftContainer);
		this.renderMiddleColumn();
		this.renderRightColumn();
		this.draft.markDirty();
	}

	protected resolveSearchRoots(): string[] {
		const ioto = new IotoSettingsService(this.app);
		return templateSearchRoots({
			templaterRoot: new TemplaterServices(this.app).getTemplatesFolder(),
			frameworkRoot: ioto.getFrameworkPath(),
			prefix: normalizePrefix(ioto.getUserTemplatePrefix()),
		});
	}
}
