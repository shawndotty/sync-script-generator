import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { TemplaterServices } = await jiti.import('../src/services/templater-services.ts');
const { HotkeyService } = await jiti.import('../src/services/hotkey-services.ts');

const templaterApp = (templater) => ({ plugins: { plugins: templater ? { 'templater-obsidian': templater } : {} }, commands: { findCommand: () => undefined }, vault: { getAbstractFileByPath: () => null } });

test('Templater 缺失时明确报错', async () => {
	await assert.rejects(() => new TemplaterServices(templaterApp()).addTemplaterHotkeys(['a.md']), /Templater/);
});
test('Templater 保存失败恢复原设置', async () => {
	const templater = { settings: { enabled_templates_hotkeys: ['old.md'] }, save_settings: async () => { throw new Error('写入失败'); }, addCommand() {} };
	await assert.rejects(() => new TemplaterServices(templaterApp(templater)).addTemplaterHotkeys(['a.md']), /已恢复原值/);
	assert.deepEqual(templater.settings.enabled_templates_hotkeys, ['old.md']);
});
test('命令重复注册按ID去重', async () => {
	let added = 0;
	const templater = { settings: { enabled_templates_hotkeys: [] }, save_settings: async () => {}, addCommand: () => { added++; } };
	const app = templaterApp(templater);
	await new TemplaterServices(app).addTemplaterHotkeys(['a.md']);
	await new TemplaterServices(app).addTemplaterHotkeys(['a.md']);
	assert.equal(added, 1);
});
test('热键管理器缺失时不静默成功', async () => {
	await assert.rejects(() => HotkeyService.addTemplaterHotkey({}, 'a.md', ['Alt'], 'A'), /手动绑定/);
});
test('命令未注册时不写运行态热键', async () => {
	const app = { hotkeyManager: { customKeys: {}, save() {} }, commands: { findCommand: () => undefined } };
	await assert.rejects(() => HotkeyService.addTemplaterHotkey(app, 'a.md', ['Alt'], 'A'), /尚未注册/);
	assert.deepEqual(app.hotkeyManager.customKeys, {});
});
test('热键保存失败恢复原配置', async () => {
	const app = { hotkeyManager: { customKeys: { 'templater-obsidian:a.md': [{ key: 'B', modifiers: ['Alt'] }] }, save() { throw new Error('失败'); } }, commands: { findCommand: () => ({}) } };
	await assert.rejects(() => HotkeyService.addTemplaterHotkey(app, 'a.md', ['Alt'], 'A'), /已恢复原值/);
	assert.deepEqual(app.hotkeyManager.customKeys['templater-obsidian:a.md'], [{ key: 'B', modifiers: ['Alt'] }]);
});
