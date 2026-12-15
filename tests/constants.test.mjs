/**
 * 常量结构一致性：SYNC_OPTIONS / FETCH_OPTIONS 每项字段齐全、枚举值合法、视图类型稳定。
 * constants.ts 会调用 t()（经 helpers.ts 读 obsidian 的 moment），因此必须用 obsidian 桩。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { SYNC_OPTIONS, GENERATOR_VIEW_TYPE } = await jiti.import(
	'../src/models/constants.ts',
);
const { FETCH_OPTIONS, FETCH_SCRIPT_GENERATOR_VIEW_TYPE } = await jiti.import(
	'../src/models/constantsFetch.ts',
);

const LEVELS = new Set(['Root', 'Vault', 'Folder', 'Note']);
const VALUE_TYPES = new Set(['string', 'boolean', 'array', 'object', 'number']);
const PLATFORMS = new Set([
	'Airtable', 'Feishu', 'Vika', 'Lark', 'WPS', 'Ding', 'Baserow', 'NocoDB', 'Notion',
]);

function assertOptionShape(option, where) {
	assert.equal(typeof option.name, 'string', `${where}.name 应为字符串`);
	assert.notEqual(option.name.trim(), '', `${where}.name 不应为空`);
	assert.equal(typeof option.title, 'string', `${where}.title 应为字符串`);
	assert.notEqual(option.title.trim(), '', `${where}.title 不应为空`);
	assert.equal(typeof option.description, 'string', `${where}.description 应为字符串`);
	assert.notEqual(option.description.trim(), '', `${where}.description 不应为空`);
	assert.ok(Array.isArray(option.platforms), `${where}.platforms 应为数组`);
	assert.ok(option.platforms.length > 0, `${where}.platforms 不应为空`);
	for (const platform of option.platforms) {
		assert.ok(PLATFORMS.has(platform), `${where}.platforms 含未知平台 ${platform}`);
	}
	assert.ok(LEVELS.has(option.level), `${where}.level 非法: ${option.level}`);
	assert.equal(typeof option.required, 'boolean', `${where}.required 应为布尔`);
	assert.ok(Object.hasOwn(option, 'defaultValue'), `${where}.defaultValue 应存在`);
	assert.ok(VALUE_TYPES.has(option.valueType), `${where}.valueType 非法: ${option.valueType}`);
}

test('SYNC_OPTIONS 每项结构一致', () => {
	assert.ok(Array.isArray(SYNC_OPTIONS) && SYNC_OPTIONS.length > 0);
	SYNC_OPTIONS.forEach((option, i) => assertOptionShape(option, `SYNC_OPTIONS[${i}]`));
});

test('FETCH_OPTIONS 每项结构一致', () => {
	assert.ok(Array.isArray(FETCH_OPTIONS) && FETCH_OPTIONS.length > 0);
	FETCH_OPTIONS.forEach((option, i) => assertOptionShape(option, `FETCH_OPTIONS[${i}]`));
});

test('附件字典按平台取子集：Airtable/Feishu 七项、WPS/Ding/Vika/Baserow/Notion 五项', () => {
	const seven = ['attachmentSync', 'attachmentFieldName', 'attachmentExtensions', 'chunkSize', 'maxAttachmentChunks', 'skipAttachmentDownload', 'batchDelayMs'];
	const five = ['attachmentSync', 'attachmentFieldName', 'attachmentExtensions', 'skipAttachmentDownload', 'batchDelayMs'];
	for (const options of [SYNC_OPTIONS, FETCH_OPTIONS]) {
		for (const name of seven) {
			const defs = options.filter((option) => option.name === name);
			const allowed = five.includes(name) ? ['Airtable', 'Feishu', 'WPS', 'Ding', 'Vika', 'Baserow', 'Notion'] : ['Airtable', 'Feishu'];
			assert.deepEqual(defs.map((option) => option.level).sort(), allowed.flatMap(() => ['Folder', 'Vault']).sort());
			assert.deepEqual(defs.map((option) => option.platforms[0]).sort(), allowed.flatMap((platform) => [platform, platform]).sort());
			assert.ok(defs.every((option) => option.required === false && option.platforms.length === 1));
		}
		assert.equal(options.filter((option) => option.platforms[0] === 'WPS' && ['chunkSize', 'maxAttachmentChunks'].includes(option.name)).length, 0, 'WPS 不出现分片字段');
		assert.equal(options.filter((option) => option.platforms[0] === 'Ding' && ['chunkSize', 'maxAttachmentChunks'].includes(option.name)).length, 0, 'Ding 不出现分片字段');
		assert.equal(options.filter((option) => option.platforms[0] === 'Vika' && ['chunkSize', 'maxAttachmentChunks'].includes(option.name)).length, 0, 'Vika 不出现分片字段');
		assert.equal(options.filter((option) => option.platforms[0] === 'Baserow' && ['chunkSize', 'maxAttachmentChunks'].includes(option.name)).length, 0, 'Baserow 不出现分片字段');
		assert.equal(options.filter((option) => option.platforms[0] === 'Notion' && ['chunkSize', 'maxAttachmentChunks'].includes(option.name)).length, 0, 'Notion 不出现分片字段');
	}
	const hint = SYNC_OPTIONS.find((option) => option.name === 'fieldsNames').description;
	for (const key of ['attachmentChunks', 'attachmentSize', 'attachmentHash']) assert.ok(hint.includes(key));
});

test('视图类型常量稳定', () => {
	assert.equal(GENERATOR_VIEW_TYPE, 'sync-script-generator-view');
	assert.equal(typeof FETCH_SCRIPT_GENERATOR_VIEW_TYPE, 'string');
	assert.notEqual(FETCH_SCRIPT_GENERATOR_VIEW_TYPE.trim(), '');
});
