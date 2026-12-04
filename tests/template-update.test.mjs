import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { mergeManagedConfig } = await jiti.import('../src/modals/template-update.ts');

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
