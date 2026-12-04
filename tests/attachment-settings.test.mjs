import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { ScriptEngine } = await jiti.import('../src/processors/ScriptEngine.ts');
const { FetchScriptEngine } = await jiti.import('../src/processors/FetchScriptEngine.ts');
const { SYNC_OPTIONS } = await jiti.import('../src/models/constants.ts');
const { FETCH_OPTIONS } = await jiti.import('../src/models/constantsFetch.ts');
const { ATTACHMENT_DEFAULTS, normalizeAttachmentSettings, normalizeAttachmentValue } = await jiti.import('../src/models/attachment-settings.ts');
const { normalizePreset, migratePreset, previewPresetMigration } = await jiti.import('../src/models/preset-normalize.ts');
const { getRequiredSettingKeys } = await jiti.import('../src/models/platform-registry.ts');
const { applyAttachmentNumberInput } = await jiti.import('../src/ui/attachment-source-control.ts');
const { notices } = await jiti.import('./stubs/obsidian.mjs');

const fields = Object.keys(ATTACHMENT_DEFAULTS);
const globalSource = (key) => ({ kind: 'globalSetting', key });
const wrap = (type, body) => `<%*\nconst airtable = ${body};\nawait tp.user.ObSyncAirtable(tp, this.app, airtable${type === 'fetch' ? ', {fetchOnly: true}' : ''});\n_%>`;

for (const [type, options, Engine] of [['Sync', SYNC_OPTIONS, ScriptEngine], ['Fetch', FETCH_OPTIONS, FetchScriptEngine]]) {
	test(`${type} 七项附件字段仅 Airtable 可见且层级齐全`, () => {
		for (const field of fields) {
			const defs = options.filter((option) => option.name === field);
			assert.deepEqual(defs.map((option) => option.level).sort(), ['Folder', 'Vault']);
			for (const option of defs) {
				assert.deepEqual(option.platforms, ['Airtable']);
				assert.equal(option.required, false);
			}
		}
	});

	test(`${type} 新表单默认三个来源且不进必填凭据`, () => {
		const vault = normalizeAttachmentSettings({}, 'Airtable', 'Vault');
		assert.deepEqual(vault.attachmentSync, globalSource('attachmentSyncForAirtable'));
		assert.deepEqual(vault.attachmentFieldName, globalSource('attachmentFieldNameForAirtable'));
		assert.deepEqual(vault.attachmentExtensions, globalSource('attachmentExtensionsForAirtable'));
		assert.deepEqual(getRequiredSettingKeys(type, 'Airtable'), ['airtableAPIKeyForSync', 'airtableBaseIDForSync', 'airtableTableIDForSync'].map((key) => key.replace('ForSync', type === 'Fetch' ? 'ForFetch' : 'ForSync')));
		assert.deepEqual(normalizeAttachmentSettings({ attachmentSync: globalSource('attachmentSyncForAirtable') }, 'Notion', 'Vault').attachmentSync.kind, 'globalSetting');
	});

	test(`${type} 全局引用生成、解析、再生成保持来源`, () => {
		const vault = normalizeAttachmentSettings({}, 'Airtable', 'Vault');
		const folders = type === 'Sync' ? [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0 }] : [{ targetFolderPath: 'A', attachmentSync: false, batchDelayMs: 0 }];
		const generated = Engine.generate('Airtable', {}, vault, folders);
		assert.match(generated, /attachmentSync: `\$\{attachmentSyncForAirtable\}` === "true"/);
		assert.match(generated, /\.\.\.\(attachmentFieldNameForAirtable \? \{ attachmentFieldName: `\$\{attachmentFieldNameForAirtable\}` \} : \{\}\)/);
		assert.match(generated, /attachmentExtensions: `\$\{attachmentExtensionsForAirtable \|\| "pdf,png,jpg,jpeg"\}`/);
		assert.match(generated, /attachmentSync: false/);
		assert.match(generated, /batchDelayMs: 0/);
		const parsed = Engine.parse(generated);
		assert.equal(parsed.ok, true, parsed.error);
		assert.deepEqual(parsed.vaultSettings, vault);
		assert.equal(parsed.folderSettings[0].attachmentSync, false);
		assert.equal(parsed.folderSettings[0].batchDelayMs, 0);
		assert.equal(Engine.generate('Airtable', parsed.rootSettings, parsed.vaultSettings, parsed.folderSettings), generated);
		const declaration = generated.match(/const \{([^}]+)\}/)[1].split(',').map((name) => name.trim());
		assert.equal(declaration.filter((name) => name === 'attachmentSyncForAirtable').length, 1, '全局变量只声明一次');
	});

	test(`${type} 七项字面量类型与省略规则往返`, () => {
		const vault = { attachmentSync: false, attachmentFieldName: '', attachmentExtensions: ['PDF', '.png', 'pdf'], chunkSize: '3600000', maxAttachmentChunks: 30, skipAttachmentDownload: true, batchDelayMs: 0, fieldsNames: { attachmentChunks: 'AttachmentChunks', attachmentSize: 'AttachmentSize', attachmentHash: 'AttachmentHash' } };
		const folders = type === 'Sync' ? [{ folderName: 'A', attachmentSync: false, chunkSize: 0, maxAttachmentChunks: 2 }] : [{ targetFolderPath: 'A', attachmentSync: false, chunkSize: 0, maxAttachmentChunks: 2 }];
		const generated = Engine.generate('Airtable', {}, vault, folders);
		assert.match(generated, /attachmentSync: false/);
		assert.match(generated, /attachmentExtensions: \[\s*"pdf",\s*"png"\s*\]/);
		assert.match(generated, /chunkSize: 3600000/);
		assert.match(generated, /skipAttachmentDownload: true/);
		assert.doesNotMatch(generated, /attachmentFieldName:/);
		assert.doesNotMatch(generated, /chunkSize: "3600000"/);
		const parsed = Engine.parse(generated);
		assert.equal(parsed.ok, true, parsed.error);
		assert.deepEqual(parsed.vaultSettings.attachmentExtensions, ['pdf', 'png']);
		assert.equal(parsed.vaultSettings.chunkSize, 3600000);
		assert.equal(parsed.vaultSettings.attachmentSync, false);
		assert.equal(parsed.folderSettings[0].chunkSize, undefined, '非法分片大小省略');
		assert.deepEqual(parsed.vaultSettings.fieldsNames.attachmentChunks, 'AttachmentChunks');
	});

	test(`${type} 当前默认模板夹具可导入且不冻结全局设置`, () => {
		const name = type === 'Sync' ? 'My-TP-OBSyncAirtable.md' : 'My-TP-OBFetchAirtable.md';
		const content = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
		const result = Engine.parse(content);
		assert.equal(result.ok, true, result.error);
		assert.equal(result.unsafeUpdate, false);
		assert.equal(result.source.managedRange, undefined);
		assert.deepEqual(result.vaultSettings.attachmentSync, globalSource('attachmentSyncForAirtable'));
		const generated = Engine.generate(result.platform, result.rootSettings, result.vaultSettings, result.folderSettings);
		assert.match(generated, /attachmentSync: `\$\{attachmentSyncForAirtable\}` === "true"/);
		assert.equal(Engine.parse(generated).ok, true);
	});

	test(`${type} obSyncWithMDB 不读取附件全局设置`, () => {
		const generated = Engine.generate('Airtable', {}, normalizeAttachmentSettings({}, 'Airtable', 'Vault'), [], 'obSyncWithMDB');
		assert.doesNotMatch(generated, /attachmentSyncForAirtable/);
		assert.doesNotMatch(generated, /ioto-settings/);
		assert.ok(generated.includes('ob-sync-with-mdb'));
	});
}

test('附件归一化拒绝损坏来源与非法数值', () => {
	assert.throws(() => normalizeAttachmentValue('attachmentSync', { kind: 'globalSetting', key: 'bad' }, 'Vault'));
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForAirtable'), 'Folder'));
	assert.equal(normalizeAttachmentValue('maxAttachmentChunks', 0, 'Vault'), undefined);
	assert.equal(normalizeAttachmentValue('chunkSize', -1, 'Vault'), undefined);
	assert.equal(normalizeAttachmentValue('chunkSize', 1.5, 'Vault'), undefined);
	assert.equal(normalizeAttachmentValue('batchDelayMs', 1.5, 'Vault'), 1.5);
	assert.deepEqual(normalizeAttachmentValue('attachmentExtensions', '.PDF,png,pdf', 'Vault'), ['pdf', 'png']);
});

test('数字输入保留合法 number，非法值删除并提示', () => {
	const target = { chunkSize: 10 };
	applyAttachmentNumberInput(target, 'chunkSize', '2048');
	assert.equal(target.chunkSize, 2048);
	applyAttachmentNumberInput(target, 'chunkSize', '-1');
	assert.equal(target.chunkSize, undefined);
	assert.ok(notices.some((notice) => notice.includes('chunkSize') && notice.includes('已从生成配置中省略')));
	applyAttachmentNumberInput(target, 'batchDelayMs', '1.5');
	assert.equal(target.batchDelayMs, 1.5);
});

test('未知变量、比较、回退、函数调用与任意展开均失败关闭', () => {
	const expressions = [
		'attachmentSync: `${other}` === "true"',
		'attachmentSync: `${attachmentSyncForAirtable}` === "false"',
		'attachmentSync: (globalThis.__ssgProbe++, true)',
		'attachmentExtensions: `${attachmentExtensionsForAirtable || "zip"}`',
		'attachmentFieldName: `${attachmentFieldNameForAirtable}`.trim()',
		'...unknownSpread',
		'...(other ? { attachmentFieldName: `${other}` } : {})',
	];
	for (const expression of expressions) {
		globalThis.__ssgProbe = 0;
		const result = ScriptEngine.parse(wrap('sync', `{syncSettings:{${expression}}}`));
		assert.equal(result.ok, false, expression);
		assert.deepEqual(result.vaultSettings, {});
		assert.equal(globalThis.__ssgProbe, 0, expression);
	}
	delete globalThis.__ssgProbe;
});

test('未知附件字段继续提示且不能直接覆盖', () => {
	const result = ScriptEngine.parse(wrap('sync', '{syncSettings:{attachmentUnknown:true}}'));
	assert.equal(result.ok, true);
	assert.equal(result.unsafeUpdate, true);
	assert.ok(result.warnings.some((warning) => warning.includes('attachmentUnknown')));
});

const preset = (platform = 'Airtable') => ({ id: '1', name: '附件预设', platform, rootSettings: {}, vaultSettings: normalizeAttachmentSettings({ attachmentSync: false, attachmentExtensions: ['pdf'] }, platform, 'Vault'), folderSettings: [{ folderName: 'A', attachmentSync: false, attachmentExtensions: ['png'] }], createdAt: 1, updatedAt: 1 });

test('预设往返保留来源，同平台迁移保留附件，跨平台丢弃', () => {
	const normalized = normalizePreset(preset(), 'Sync');
	assert.deepEqual(normalized.vaultSettings.attachmentSync, false);
	assert.deepEqual(normalized.vaultSettings.attachmentExtensions, ['pdf']);
	assert.deepEqual(normalizePreset(normalizePreset({ ...preset(), vaultSettings: {} }, 'Sync'), 'Sync').vaultSettings.attachmentSync.kind, 'globalSetting');
	assert.equal(previewPresetMigration(normalized, 'Airtable', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '保留');
	const migrated = migratePreset(normalized, 'Airtable', 'Sync', '同平台');
	assert.equal(migrated.vaultSettings.attachmentSync, false);
	assert.equal(migrated.folderSettings[0].attachmentExtensions[0], 'png');
	const other = migratePreset(normalized, 'Notion', 'Sync', '跨平台');
	assert.equal(other.vaultSettings.attachmentSync, undefined);
	assert.deepEqual(other.folderSettings, [{ folderName: 'A' }]);
	assert.equal(previewPresetMigration(normalized, 'Notion', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '丢弃');
});

test('非法来源预设与草稿基础校验拒绝加载', () => {
	const broken = preset();
	broken.vaultSettings.attachmentSync = { kind: 'globalSetting', key: 'wrong' };
	assert.throws(() => normalizePreset(broken, 'Sync'), /来源无效|来源损坏/);
	broken.vaultSettings.attachmentSync = globalSource('attachmentSyncForAirtable');
	broken.folderSettings[0].attachmentSync = globalSource('attachmentSyncForAirtable');
	assert.throws(() => normalizePreset(broken, 'Sync'), /来源无效|来源损坏/);
});
