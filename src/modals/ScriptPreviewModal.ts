import {
	App,
	Modal,
	Setting,
	Notice,
	TFile,
	Modifier,
	Platform,
	ButtonComponent,
} from "obsidian";
import { EditorView, keymap } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";
import { defaultKeymap } from "@codemirror/commands";
import { t } from "../lang/helpers";
import { SyncScriptGeneratorSettings } from "settings";
import { GENERATOR_VIEW_TYPE } from "models/constants";
import { FETCH_SCRIPT_GENERATOR_VIEW_TYPE } from "models/constantsFetch";

import { TemplaterServices } from "../services/templater-services";
import { IotoSettingsService } from "../services/ioto-settings-services";
import {
	normalizePrefix,
	resolveTemplateFolder,
	TEMPLATE_KIND_FOLDER_KEY,
	type TemplateKind,
} from "../services/template-path-services";
import { HotkeyService, HotkeyEntry } from "../services/hotkey-services";
import type { TemplateSource } from "../processors/parse-config";
import { mergeManagedConfig, hasOutsideManagedEdit } from "./template-update";
import { updateTemplateFile } from "./template-storage";

/** 外部设置插件里本模态框用到的字段。 */
interface PrefixSettingsPlugin {
	settings?: { userTemplatePrefix?: string };
}

export class ScriptPreviewModal extends Modal {
	private script: string;
	private platform: string;
	private importedFile: TFile | null;
	private source: TemplateSource | null;
	private unsafeUpdate: boolean;
	private settings: SyncScriptGeneratorSettings;
	private prefix: string;
	private type: string;
	private templateName: string;
	private targetFilePath: string;
	private hotkey?: HotkeyEntry | null;
	private isRecordingHotkey = false;
	private hotkeyBtn?: ButtonComponent;
	private targetHintEl?: HTMLElement;

	constructor(
		app: App,
		settings: SyncScriptGeneratorSettings,
		script: string,
		platform: string,
		type: string,
		importedFile: TFile | null,
		source: TemplateSource | null = null,
		unsafeUpdate = false,
		private onUpdated?: (source: TemplateSource) => void,
	) {
		super(app);
		this.script = script;
		this.platform = platform;
		this.importedFile = importedFile;
		this.settings = settings;
		this.source = source;
		this.unsafeUpdate = unsafeUpdate;
		if (source && importedFile) {
			const merged = mergeManagedConfig(source.content, script, source.content, source);
			if (merged.ok) this.script = merged.content;
			else this.switchToSaveCopy("模板无法安全更新，已改为另存副本");
		} else if (importedFile) {
			this.switchToSaveCopy("旧模板无法安全分区，已改为另存副本");
		}
		if (this.unsafeUpdate && this.importedFile) this.switchToSaveCopy("模板含未知字段，已改为另存副本");
		this.settings = settings;
		this.type = type;

		this.prefix = normalizePrefix(this.readPrefix()) ?? "";
		this.makeTemplateName();
		this.makeTargetFilePath();
	}

	/** 前缀每次现读：IOTO 走 ioto-settings 服务，ob-sync-with-mdb 保留裸读语义。 */
	private readPrefix(): string {
		if (this.settings.syncPlatform === "IOTO") {
			return new IotoSettingsService(this.app).getUserTemplatePrefix();
		}
		const plugin = this.app.plugins?.plugins?.["ob-sync-with-mdb"] as unknown as PrefixSettingsPlugin | undefined;
		return plugin?.settings?.userTemplatePrefix || "";
	}

	onOpen() {
		this.modalEl.addClass("mod-script-preview");
		this.titleEl.setText(t("SCRIPT_PREVIEW_TITLE"));

		const editorContainer = this.contentEl.createDiv({
			cls: "script-editor-container",
		});

		const state = EditorState.create({
			doc: this.script,
			extensions: [
				keymap.of(defaultKeymap),
				javascript(),
				oneDark,
				EditorView.lineWrapping,
			],
		});

		const view = new EditorView({
			state,
			parent: editorContainer,
		});

		const previewSetting = new Setting(this.contentEl);
		previewSetting.infoEl.hide();

		if (!this.importedFile) {
			previewSetting.addText(
				(text) =>
					(text
						.setPlaceholder(this.templateName)
						.setValue(this.templateName)
						.onChange((value) => {
							this.templateName = value;
							this.makeTargetFilePath();
						})
						.inputEl.setCssProps({ width: "100%" })),
			);
			this.targetHintEl = this.contentEl.createDiv({
				cls: "ioto-ssg-target-hint",
			});
			this.updateTargetHint();
		}

		previewSetting.addButton((btn) => {
			this.hotkeyBtn = btn;
			this.updateHotkeyButton();
			btn.onClick(() => this.toggleHotkeyRecording());
		});

		previewSetting
			.addButton((btn) => {
				btn.setButtonText(t("SCRIPT_PREVIEW_BTN_MAXIMIZE")).onClick(
					() => {
						if (this.modalEl.hasClass("is-maximized")) {
							this.modalEl.removeClass("is-maximized");
							btn.setButtonText(t("SCRIPT_PREVIEW_BTN_MAXIMIZE"));
						} else {
							this.modalEl.addClass("is-maximized");
							btn.setButtonText(t("SCRIPT_PREVIEW_BTN_RESTORE"));
						}
					},
				);
			})
			.addButton((btn) => {
				btn.setButtonText(t("SCRIPT_PREVIEW_BTN_COPY")).onClick(() => {
					const content = view.state.doc.toString();
					void navigator.clipboard.writeText(content);
					new Notice(t("SCRIPT_PREVIEW_NOTICE_COPIED"));
				});
			})
			.addButton((btn) => {
				const label = this.importedFile
					? t("SCRIPT_PREVIEW_BTN_UPDATE").replace(
							"${file}",
							this.importedFile.basename,
						)
					: t("SCRIPT_PREVIEW_BTN_SAVE_AS");
				btn.setButtonText(label)
					.setCta()
					.onClick(async () => {
						const content = view.state.doc.toString();
						if (this.importedFile) {
							try {
								if (!this.source) throw new Error("缺少来源快照，已停止更新");
								if (hasOutsideManagedEdit(this.script, content, this.source)) throw new Error("预览中修改了托管块外内容，请仅编辑配置块，或关闭后另存副本");
								const merged = mergeManagedConfig(this.source.content, content, await this.app.vault.read(this.importedFile), this.source);
								if (!merged.ok) throw new Error(merged.code === "CONFLICT" ? "模板已被外部修改，请重新导入或另存副本" : "旧模板无法安全更新，请另存副本");
								this.source = await updateTemplateFile(this.app, this.importedFile, this.source, merged.content, Date.now());
								this.onUpdated?.(this.source);
								new Notice(`${t("SCRIPT_PREVIEW_NOTICE_UPDATED").replace("${path}", this.importedFile.path)}（已备份）`);
							} catch (error) {
								new Notice(`更新失败：${String(error)}`);
								return;
							}
						} else {
							// 保存这一刻重算：文件名或前缀可能刚被改过
							this.makeTargetFilePath();
							if (this.app.vault.getAbstractFileByPath(this.targetFilePath)) {
								new Notice("目标文件已存在，请更换文件名");
								return;
							}
							try {
								await ensureFolder(this.app, parentFolderOf(this.targetFilePath));
								await this.app.vault.create(this.targetFilePath, content);
							} catch (error) {
								new Notice(`保存失败：${String(error)}`);
								return;
							}
							new Notice(
								t("SCRIPT_PREVIEW_NOTICE_SAVED").replace(
									"${file}",
									this.targetFilePath,
								),
							);

							const hotkey = this.hotkey;
							if (
								hotkey &&
								typeof hotkey === "object" &&
								hotkey.key
							) {
								try {
									const modifiers = hotkey.modifiers || [
										"Alt",
									];
									const key = hotkey.key;

									// 1. Add to Templater
									const templaterService =
										new TemplaterServices(this.app);
									await templaterService.addTemplaterHotkeys([
										this.targetFilePath,
									]);

									// 2. Add hotkey
									await HotkeyService.addTemplaterHotkey(
										this.app,
										this.targetFilePath,
										modifiers,
										key,
									);
								} catch (error) {
									new Notice(`模板已保存，但热键绑定失败：${String(error)}。请在命令面板手动绑定 templater-obsidian:${this.targetFilePath}`);
								}
							}
						}
						this.close();
					});
			});
	}

	private switchToSaveCopy(reason: string) {
		const originalName = this.importedFile?.basename ?? this.templateName ?? "模板";
		this.importedFile = null;
		this.source = null;
		this.templateName = `${originalName}-副本-${Date.now()}`;
		this.makeTargetFilePath();
		new Notice(reason);
	}

	makeTemplateName() {
		if (this.importedFile) {
			this.templateName = `${this.importedFile.basename}`;
		} else {
			const fileNamePrefix = this.prefix ? `${this.prefix}-` : "";
			this.templateName = `${fileNamePrefix}TP-OB${this.type}${
				this.platform
			}-${Date.now()}`;
		}
	}

	makeTargetFilePath() {
		if (this.importedFile) {
			this.targetFilePath = this.importedFile.path;
		} else {
			const configured =
				this.type === "Sync"
					? this.settings.syncTemplateFolder || ""
					: this.settings.fetchTemplateFolder || "";
			const kind: TemplateKind = this.type === "Fetch" ? "Fetch" : "Sync";
			const iotoSettings = new IotoSettingsService(this.app);
			const folder = resolveTemplateFolder({
				name: this.templateName,
				kind,
				prefix: normalizePrefix(this.readPrefix()),
				configuredFolder: configured,
				templaterRoot: new TemplaterServices(this.app).getTemplatesFolder(),
				frameworkRoot: iotoSettings.getFrameworkPath(),
				kindFolderName: t(TEMPLATE_KIND_FOLDER_KEY[kind]),
			}).replace(/\/+$/, "");
			this.targetFilePath = folder
				? `${folder}/${this.templateName}.md`
				: `${this.templateName}.md`;
		}
		this.updateTargetHint();
	}

	private updateTargetHint() {
		if (!this.targetHintEl || this.importedFile) return;
		this.targetHintEl.setText(`${t("SCRIPT_PREVIEW_SAVE_TO")}${this.targetFilePath}`);
	}

	updateHotkeyButton() {
		if (this.hotkeyBtn === undefined) return;

		const btnEl = this.hotkeyBtn.buttonEl;
		btnEl.removeClass("mod-warning");

		if (this.isRecordingHotkey) {
			this.hotkeyBtn.setButtonText(t("SCRIPT_PREVIEW_BTN_PRESS_HOTKEY"));
			this.hotkeyBtn.setCta();
		} else if (this.hotkey) {
			const modifiers = this.hotkey.modifiers.join("+");
			const key = this.hotkey.key.toUpperCase();
			this.hotkeyBtn.setButtonText(`${modifiers}+${key}`);
			this.hotkeyBtn.removeCta();
		} else {
			this.hotkeyBtn.setButtonText(t("SCRIPT_PREVIEW_BTN_ADD_HOTKEY"));
			this.hotkeyBtn.removeCta();
		}
	}

	toggleHotkeyRecording() {
		if (this.isRecordingHotkey) {
			this.stopRecording();
		} else {
			this.startRecording();
		}
	}

	startRecording() {
		this.isRecordingHotkey = true;
		this.updateHotkeyButton();
		document.addEventListener("keydown", this.handleKeyDown);
	}

	stopRecording() {
		this.isRecordingHotkey = false;
		document.removeEventListener("keydown", this.handleKeyDown);
		this.updateHotkeyButton();
	}

	handleKeyDown = (e: KeyboardEvent) => {
		void this.processKeyDown(e);
	};

	private async processKeyDown(e: KeyboardEvent) {
		e.preventDefault();
		e.stopPropagation();

		if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;

		const finalModifiers: Modifier[] = [];

		if (Platform.isMacOS) {
			if (e.metaKey) finalModifiers.push("Mod");
			if (e.ctrlKey) finalModifiers.push("Ctrl");
			if (e.altKey) finalModifiers.push("Alt");
			if (e.shiftKey) finalModifiers.push("Shift");
		} else {
			if (e.ctrlKey) finalModifiers.push("Mod");
			if (e.metaKey) finalModifiers.push("Meta");
			if (e.altKey) finalModifiers.push("Alt");
			if (e.shiftKey) finalModifiers.push("Shift");
		}

		let key = e.key.toUpperCase();

		// Handle Alt+Key behavior on macOS where it produces special characters
		if (e.code.startsWith("Digit")) {
			key = e.code.replace("Digit", "");
		} else if (e.code.startsWith("Key")) {
			key = e.code.replace("Key", "");
		} else if (e.code.startsWith("Numpad")) {
			key = e.code.replace("Numpad", "");
		} else if (e.code === "Minus") {
			key = "-";
		} else if (e.code === "Equal") {
			key = "=";
		} else if (e.code === "BracketLeft") {
			key = "[";
		} else if (e.code === "BracketRight") {
			key = "]";
		} else if (e.code === "Backslash") {
			key = "\\";
		} else if (e.code === "Semicolon") {
			key = ";";
		} else if (e.code === "Quote") {
			key = "'";
		} else if (e.code === "Comma") {
			key = ",";
		} else if (e.code === "Period") {
			key = ".";
		} else if (e.code === "Slash") {
			key = "/";
		} else if (e.code === "Backquote") {
			key = "`";
		}

		const conflict = await HotkeyService.checkHotkeyConflict(
			this.app,
			finalModifiers,
			key,
			`templater-obsidian:${this.targetFilePath}`,
		);

		if (conflict) {
			this.hotkey = { modifiers: finalModifiers, key };
			this.stopRecording();
			this.hotkeyBtn?.buttonEl.addClass("mod-warning");
			new Notice(t("SCRIPT_PREVIEW_HOTKEY_CONFLICT"));
		} else {
			this.hotkey = { modifiers: finalModifiers, key };
			this.stopRecording();
		}
	}

	onClose() {
		document.removeEventListener("keydown", this.handleKeyDown);
		this.contentEl.empty();
	}
}

function parentFolderOf(path: string): string {
	const index = path.lastIndexOf("/");
	return index > 0 ? path.slice(0, index) : "";
}

/**
 * 逐级建目录：`createFolder` 不会递归建父目录，
 * `<前缀>IOTO/同步模板` 首次保存时两级都不存在。
 */
async function ensureFolder(app: App, folder: string): Promise<void> {
	const path = folder.replace(/^\/+|\/+$/g, "");
	if (!path) return;

	let current = "";
	for (const segment of path.split("/")) {
		if (!segment) continue;
		current = current ? `${current}/${segment}` : segment;
		if (await app.vault.adapter.exists(current)) continue;
		try {
			await app.vault.createFolder(current);
		} catch (error) {
			// 并发保存可能同时建同一层：确实是「刚被别人建好」才吞掉
			if (!(await app.vault.adapter.exists(current))) throw error;
		}
	}
}
