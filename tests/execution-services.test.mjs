import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { checkExecutionAvailability } = await jiti.import('../src/services/execution-services.ts');
const appFor = (plugins) => ({ plugins: { plugins } });

test('执行插件缺失时不可用并列出插件名', () => {
	const result = checkExecutionAvailability(appFor({}), 'IOTO', 'Sync', 'WPS');
	assert.equal(result.available, false);
	assert.equal(result.pluginId, 'ioto-settings');
});
test('设置键缺失只报告键名，不暴露凭据值', () => {
	const settings = { wpsAppIDForSync: 'secret' };
	const result = checkExecutionAvailability(appFor({ 'ioto-settings': { settings } }), 'IOTO', 'Sync', 'WPS');
	assert.equal(result.available, true);
	assert.ok(result.missingKeys.includes('wpsUserTokenForSync'));
	assert.ok(!JSON.stringify(result).includes('secret'));
});
test('执行方法可用时识别运行态能力', () => {
	globalThis.tp = { user: { ObSyncNotion() {} } };
	const result = checkExecutionAvailability(appFor({ 'ioto-settings': { settings: {} } }), 'IOTO', 'Fetch', 'Notion');
	assert.equal(result.methodAvailable, true);
	delete globalThis.tp;
});
