import { App, Command, Notice, TFile } from "obsidian";
import { t } from "../lang/helpers";

interface TemplaterCore {
	write_template_to_active_file?: (file: TFile) => Promise<void>;
	append_template_to_active_file?: (file: TFile) => Promise<void>;
}
interface TemplaterPlugin {
	settings?: { templates_folder?: string; enabled_templates_hotkeys?: string[]; [key: string]: unknown };
	save_settings?: () => Promise<void>;
	addCommand?: (command: Command) => void;
	templater?: TemplaterCore;
}

export class TemplaterServices {
	constructor(private app: App) {}

	private getTemplater(): TemplaterPlugin | undefined {
		return this.app.plugins.plugins["templater-obsidian"] as unknown as TemplaterPlugin | undefined;
	}

	/** Templater 的模板根目录；未装/未配置返回空串（调用方据此决定是否分流）。 */
	public getTemplatesFolder(): string {
		return this.getTemplater()?.settings?.templates_folder ?? "";
	}

	async addTemplaterHotkeys(templatePaths: string[] = []): Promise<boolean> {
		const templater = this.getTemplater();
		if (!templater) throw new Error("未安装或未启用 Templater，请在命令面板手动绑定模板");
		if (!templater.settings) throw new Error("Templater 设置接口不可用");
		if (typeof templater.save_settings !== "function") throw new Error("Templater 保存接口不可用");
		if (typeof templater.addCommand !== "function") throw new Error("Templater 命令注册接口不可用，请重启 Templater 后重试");
		const settings = templater.settings;
		const previous = Array.isArray(settings.enabled_templates_hotkeys) ? [...settings.enabled_templates_hotkeys] : [];
		const enabledPaths = [...previous];
		settings.enabled_templates_hotkeys = enabledPaths;
		const newPaths = templatePaths.filter((path) => !enabledPaths.includes(path));
		if (!newPaths.length) { new Notice(t("TEMPLATES_ALREADY_EXIST")); return false; }
		for (const path of newPaths) enabledPaths.push(path);
		try {
			await templater.save_settings();
			for (const path of newPaths) this.registerTemplaterCommand(path, templater);
		} catch (error) {
			settings.enabled_templates_hotkeys = previous;
			try { await templater.save_settings(); } catch { /* 保留原值并报告首次错误 */ }
			throw new Error(`Templater 配置保存失败，已恢复原值：${String(error)}`);
		}
		new Notice(`${t("ADDED")} ${newPaths.length} ${t("TEMPLATES_TO_TEMPLATER_HOTKEYS")}`);
		return true;
	}

	private registerTemplaterCommand(templatePath: string, templater: TemplaterPlugin): void {
		const commandId = `templater-obsidian:${templatePath}`;
		const commands = this.app.commands as App["commands"] & { findCommand?: (id: string) => Command | undefined };
		if (commands.findCommand?.(commandId)) return;
		if (typeof templater.addCommand !== "function") throw new Error("Templater 命令注册接口不可用");
		templater.addCommand({
			id: templatePath,
			name: `插入模板 ${templatePath}`,
			callback: async () => {
				const core = templater.templater;
				if (!core) { new Notice("模板插件执行接口不可用，请检查插件状态"); return; }
				const file = this.app.vault.getAbstractFileByPath(templatePath);
				if (!(file instanceof TFile)) { new Notice(`模板不存在：${templatePath}`); return; }
				if (core.write_template_to_active_file) await core.write_template_to_active_file(file);
				else if (core.append_template_to_active_file) await core.append_template_to_active_file(file);
				else new Notice("Templater 执行方法不可用，请检查版本");
			},
		});
	}
}
