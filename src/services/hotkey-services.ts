import { App, Command, Modifier, Notice } from "obsidian";
import { t } from "../lang/helpers";

interface HotkeyManager {
	customKeys: Record<string, HotkeyEntry[]>;
	setHotkeys?: (commandId: string, hotkeys: HotkeyEntry[]) => void;
	save?: () => void;
}
type AppWithInternals = App & {
	hotkeyManager?: HotkeyManager;
	commands: App["commands"] & { findCommand?: (id: string) => Command | undefined };
};
export interface HotkeyEntry { modifiers: Modifier[]; key: string }
type HotkeysConfig = Record<string, HotkeyEntry[]>;

function manualHint(templatePath: string): string {
	return `请在设置 → 快捷键中搜索 templater-obsidian:${templatePath} 并手动绑定`;
}

export class HotkeyService {
	static async getTemplaterHotkey(app: App, templatePath: string): Promise<HotkeyEntry | null> {
		try {
			const path = `${app.vault.configDir}/hotkeys.json`;
			if (!(await app.vault.adapter.exists(path))) return null;
			const config = JSON.parse(await app.vault.adapter.read(path)) as HotkeysConfig;
			return config[`templater-obsidian:${templatePath}`]?.[0] ?? null;
		} catch (error) {
			new Notice(`读取热键失败：${String(error)}`);
			return null;
		}
	}

	static async checkHotkeyConflict(app: App, modifiers: Modifier[], key: string, ignoreCommandId?: string): Promise<boolean> {
		try {
			const path = `${app.vault.configDir}/hotkeys.json`;
			if (!(await app.vault.adapter.exists(path))) return false;
			const config = JSON.parse(await app.vault.adapter.read(path)) as HotkeysConfig;
			return Object.entries(config).some(([id, entries]) => id !== ignoreCommandId && entries?.some((entry) =>
				entry.key === key && entry.modifiers.length === modifiers.length && entry.modifiers.every((modifier) => modifiers.includes(modifier))));
		} catch (error) {
			new Notice(`检查热键冲突失败：${String(error)}`);
			return true;
		}
	}

	static async addTemplaterHotkey(app: App, templatePath: string, modifiers: Modifier[], key: string): Promise<void> {
		const commandId = `templater-obsidian:${templatePath}`;
		const internal = app as AppWithInternals;
		const manager = internal.hotkeyManager;
		if (!manager) throw new Error(`Obsidian 热键接口不可用。${manualHint(templatePath)}`);
		if (typeof internal.commands.findCommand !== "function" || !internal.commands.findCommand(commandId)) {
			throw new Error(`Templater 命令尚未注册。${manualHint(templatePath)}`);
		}
		const previous = manager.customKeys[commandId] ? [...manager.customKeys[commandId]] : [];
		const hotkeys = [...previous];
		if (!hotkeys.some((entry) => entry.key === key && entry.modifiers.length === modifiers.length && entry.modifiers.every((modifier) => modifiers.includes(modifier)))) {
			hotkeys.push({ modifiers, key });
		}
		try {
			manager.customKeys[commandId] = hotkeys;
			manager.setHotkeys?.(commandId, hotkeys);
			manager.save?.();
			new Notice(t("HOTKEY_APPLIED_SUCCESSFULLY", [commandId]));
		} catch (error) {
			manager.customKeys[commandId] = previous;
			throw new Error(`热键保存失败，已恢复原值：${String(error)}`);
		}
	}
}
