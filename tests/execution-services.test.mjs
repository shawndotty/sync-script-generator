import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { checkExecutionAvailability, checkExecutionScriptFile, getExecutionWarnings } = await jiti.import('../src/services/execution-services.ts');

const appFor = (plugins, files = [], { lookupError = false } = {}) => {
	const lookups = [];
	return {
		plugins: { plugins },
		vault: {
			getFileByPath(path) {
				lookups.push(path);
				if (lookupError) throw new Error('路径不可读');
				return files.includes(path) ? { path } : null;
			},
		},
		lookups,
	};
};
const notionSyncKeys = ['notionAPIKeyForSync', 'notionDataSourceIDForSync'];
const notionFetchKeys = ['notionAPIKeyForFetch', 'notionDataSourceIDForFetch'];
const completeNotion = (extra = {}) => Object.fromEntries(notionSyncKeys.map((key) => [key, 'secret']));

test('无 globalThis.tp 且条件齐全时通过，不包含运行态字段', () => {
	const result = checkExecutionAvailability(appFor({ 'ioto-settings': { settings: completeNotion() } }), 'IOTO', 'Sync', 'Notion');
	assert.deepEqual(result, { pluginId: 'ioto-settings', available: true, missingKeys: [] });
	assert.equal('tp' in globalThis, false);
});

test('无 globalThis.tp 且文件存在时无需确认', async () => {
	const app = appFor({ 'ioto-settings': { settings: { ...completeNotion(), IOTOFrameworkPath: '0-辅助/IOTO' } } }, ['0-辅助/IOTO/Scripts/ObSyncNotion.js']);
	const check = checkExecutionAvailability(app, 'IOTO', 'Sync', 'Notion');
	const file = await checkExecutionScriptFile(app, 'IOTO', 'Notion');
	assert.deepEqual(file, { status: 'present', path: '0-辅助/IOTO/Scripts/ObSyncNotion.js' });
	assert.deepEqual(getExecutionWarnings(check, file), []);
	assert.deepEqual(app.lookups, ['0-辅助/IOTO/Scripts/ObSyncNotion.js']);
	assert.equal('tp' in globalThis, false);
});

test('无 globalThis.tp 但文件缺失时只产生一条可继续确认', async () => {
	const app = appFor({ 'ioto-settings': { settings: { ...completeNotion(), IOTOFrameworkPath: '0-辅助/IOTO' } } });
	const check = checkExecutionAvailability(app, 'IOTO', 'Sync', 'Notion');
	const file = await checkExecutionScriptFile(app, 'IOTO', 'Notion');
	assert.equal(check.available, true);
	assert.equal(file.status, 'missing');
	const warnings = getExecutionWarnings(check, file);
	assert.equal(warnings.length, 1);
	assert.match(warnings[0], /0-辅助\/IOTO\/Scripts\/ObSyncNotion\.js/);
	assert.match(warnings[0], /Templater 运行结果/);
});

test('执行插件缺失时不可用并列出全部必需键', () => {
	const result = checkExecutionAvailability(appFor({}), 'IOTO', 'Sync', 'Notion');
	assert.equal(result.available, false);
	assert.equal(result.pluginId, 'ioto-settings');
	assert.deepEqual(result.missingKeys, notionSyncKeys);
});

test('插件存在但 settings 为空仍不可用', () => {
	const result = checkExecutionAvailability(appFor({ 'ioto-settings': {} }), 'IOTO', 'Fetch', 'Notion');
	assert.equal(result.available, false);
	assert.deepEqual(result.missingKeys, notionFetchKeys);
});

test('设置键缺失只报告键名，不暴露凭据值', () => {
	const settings = { notionAPIKeyForSync: 'secret' };
	const result = checkExecutionAvailability(appFor({ 'ioto-settings': { settings } }), 'IOTO', 'Sync', 'Notion');
	assert.equal(result.available, true);
	assert.deepEqual(result.missingKeys, ['notionDataSourceIDForSync']);
	assert.ok(!JSON.stringify(result).includes('secret'));
});

test('设置键与脚本文件同时缺失时合并为一次确认的明细', async () => {
	const app = appFor({ 'ioto-settings': { settings: { IOTOFrameworkPath: '0-辅助/IOTO' } } });
	const check = checkExecutionAvailability(app, 'IOTO', 'Sync', 'Notion');
	const warnings = getExecutionWarnings(check, await checkExecutionScriptFile(app, 'IOTO', 'Notion'));
	assert.equal(warnings.length, notionSyncKeys.length + 1);
	assert.ok(warnings.slice(0, -1).every((warning) => warning.startsWith('缺少设置键 ')));
	assert.match(warnings.at(-1), /未找到脚本文件/);
	assert.ok(!JSON.stringify(warnings).includes('secret'));
});

test('IOTO 框架路径带首尾斜杠或空白时规范化后命中唯一路径', async () => {
	const app = appFor({ 'ioto-settings': { settings: { IOTOFrameworkPath: '  /0-辅助/IOTO/  ' } } }, ['0-辅助/IOTO/Scripts/ObSyncNotion.js']);
	assert.deepEqual(await checkExecutionScriptFile(app, 'IOTO', 'Notion'), { status: 'present', path: '0-辅助/IOTO/Scripts/ObSyncNotion.js' });
	assert.deepEqual(app.lookups, ['0-辅助/IOTO/Scripts/ObSyncNotion.js']);
});

test('IOTO 框架路径为空或只有斜杠时返回未检查', async () => {
	for (const IOTOFrameworkPath of [undefined, '', '   ', '///']) {
		const app = appFor({ 'ioto-settings': { settings: { IOTOFrameworkPath } } });
		assert.deepEqual(await checkExecutionScriptFile(app, 'IOTO', 'Notion'), { status: 'not-configured', path: null });
		assert.deepEqual(app.lookups, []);
	}
});

test('WPS 检测用正确的 ObSyncWps.js，忽略大写的 ObSyncWPS.js', async () => {
	const wrong = '0-辅助/IOTO/Scripts/ObSyncWPS.js';
	const right = '0-辅助/IOTO/Scripts/ObSyncWps.js';
	const settings = { IOTOFrameworkPath: '0-辅助/IOTO' };
	// 磁盘上只有大写旧名时，不能被当成存在
	const appWrong = appFor({ 'ioto-settings': { settings } }, [wrong]);
	assert.deepEqual(await checkExecutionScriptFile(appWrong, 'IOTO', 'WPS'), { status: 'missing', path: right });
	assert.deepEqual(appWrong.lookups, [right]);
	// 磁盘上是实际正确名时命中
	const appRight = appFor({ 'ioto-settings': { settings } }, [right]);
	assert.deepEqual(await checkExecutionScriptFile(appRight, 'IOTO', 'WPS'), { status: 'present', path: right });
	assert.deepEqual(appRight.lookups, [right]);
});

test('OB Sync With MDB 使用自己的脚本目录且不追加 Scripts', async () => {
	const app = appFor({
		'ioto-settings': { settings: { IOTOFrameworkPath: '0-辅助/IOTO' } },
		'ob-sync-with-mdb': { settings: { templaterScriptsFolder: '/自定义脚本/' } },
	}, ['自定义脚本/ObSyncVika.js']);
	assert.deepEqual(await checkExecutionScriptFile(app, 'obSyncWithMDB', 'Vika'), { status: 'present', path: '自定义脚本/ObSyncVika.js' });
	assert.deepEqual(app.lookups, ['自定义脚本/ObSyncVika.js']);
});

test('两个执行插件均缺失或路径不可读时不抛异常', async () => {
	assert.deepEqual(await checkExecutionScriptFile(appFor({}), 'IOTO', 'Notion'), { status: 'not-configured', path: null });
	assert.deepEqual(await checkExecutionScriptFile(appFor({}), 'obSyncWithMDB', 'Vika'), { status: 'not-configured', path: null });
	const app = appFor({ 'ioto-settings': { settings: { IOTOFrameworkPath: '0-辅助/IOTO' } } }, [], { lookupError: true });
	assert.deepEqual(await checkExecutionScriptFile(app, 'IOTO', 'Notion'), { status: 'not-configured', path: '0-辅助/IOTO/Scripts/ObSyncNotion.js' });
});

test('插件设置不可读时降级为未检查', async () => {
	const plugin = { get settings() { throw new Error('不可读'); } };
	const app = appFor({ 'ioto-settings': plugin });
	assert.deepEqual(await checkExecutionScriptFile(app, 'IOTO', 'Notion'), { status: 'not-configured', path: null });
});

test('文件存在或未检查时不增加确认明细', () => {
	const check = { pluginId: 'ioto-settings', available: true, missingKeys: [] };
	assert.deepEqual(getExecutionWarnings(check, { status: 'present', path: 'a.js' }), []);
	assert.deepEqual(getExecutionWarnings(check, { status: 'not-configured', path: null }), []);
});

for (const [name, mode] of [['GeneratorView', 'Sync'], ['FetchGeneratorView', 'Fetch']]) {
	test(`${name} 不再引用生成期运行态方法探测，并共用一次确认流程`, () => {
		const source = readFileSync(new URL(`../src/views/${name}.ts`, import.meta.url), 'utf8');
		assert.ok(!source.includes('methodAvailable'));
		assert.ok(!source.includes('globalThis.tp'));
		assert.ok(!source.includes('运行态缺少'));
		assert.ok(source.includes('await checkExecutionScriptFile'));
		assert.ok(source.includes('getExecutionWarnings(check, scriptFile)'));
		const generate = source.slice(source.indexOf('\tasync generateScript()'), source.indexOf('\tprivate openPreview()'));
		assert.equal((generate.match(/await confirmAction\(/g) ?? []).length, 1);
		assert.ok(generate.includes(`"${mode}"`));
	});
}
