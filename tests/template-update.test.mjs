import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { mergeManagedConfig, hasOutsideManagedEdit, locateManagedRange } = await jiti.import('../src/modals/template-update.ts');

const original = '前言\n// SSG:BEGIN CONFIG\n旧配置\n// SSG:END CONFIG\n手工代码\n';
const generated = '<%*\n// SSG:BEGIN CONFIG\nconst airtable = {\n    apiKey: "新值"\n};\n// SSG:END CONFIG\nawait tp.user.ObSyncAirtable(tp, this.app, airtable);\n_%>';
test('更新仅替换托管配置，块外逐字保留', () => {
	const result = mergeManagedConfig(original, generated, original, null);
	assert.ok(result.ok);
	assert.ok(result.content.startsWith('前言\n'));
	assert.ok(result.content.endsWith('\n手工代码\n'));
	assert.match(result.content, /新值/);
	assert.doesNotMatch(result.content, /旧配置/);
});

test('外部修改产生冲突，不返回可覆盖内容', () => {
	const result = mergeManagedConfig(original, generated, original + '外部编辑\n', null);
	assert.equal(result.ok, false);
	assert.equal(result.code, 'CONFLICT');
});

test('无标记旧模板不能安全分区时拒绝覆盖', () => {
	const result = mergeManagedConfig('旧模板全文', generated, '旧模板全文', null);
	assert.equal(result.ok, false);
	assert.equal(result.code, 'UNMANAGED');
});

test('source 缺 managedRange 且块外未改时不误报（误报 bug 回归）', () => {
	const source = { content: original, managedRange: undefined };
	assert.equal(hasOutsideManagedEdit(original, original, source), false);
});

test('source 带 managedRange 时块外编辑仍被拦下（安全边界不放松）', () => {
	const source = { content: original, managedRange: locateManagedRange(original) };
	const edited = original.replace('前言', '篡改');
	assert.equal(hasOutsideManagedEdit(original, edited, source), true);
});

test('无 source 回退定位托管块，块外未改时不误报', () => {
	assert.equal(hasOutsideManagedEdit(original, original, null), false);
});

test('无 source 回退定位托管块，块外被改时仍拦下', () => {
	const edited = original.replace('前言', '篡改');
	assert.equal(hasOutsideManagedEdit(original, edited, null), true);
});
