import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { ScriptEngine } = await jiti.import('../src/processors/ScriptEngine.ts');
const { FetchScriptEngine } = await jiti.import('../src/processors/FetchScriptEngine.ts');
const { SYNC_OPTIONS } = await jiti.import('../src/models/constants.ts');
const { FETCH_OPTIONS } = await jiti.import('../src/models/constantsFetch.ts');
const { ATTACHMENT_DEFAULTS, attachmentOptions, customAttachmentDefault, getGlobalAttachmentKey, isGlobalSettingSource, normalizeAttachmentSettings, normalizeAttachmentValue } = await jiti.import('../src/models/attachment-settings.ts');
const { attachmentLocales } = await jiti.import('../src/lang/attachment-locales.ts');
const { normalizePreset, migratePreset, previewPresetMigration } = await jiti.import('../src/models/preset-normalize.ts');
const { getRequiredSettingKeys, getExecutionMethodName, normalizePlatformName, getAttachmentFields } = await jiti.import('../src/models/platform-registry.ts');
const { applyAttachmentNumberInput } = await jiti.import('../src/ui/attachment-source-control.ts');
const { notices } = await jiti.import('./stubs/obsidian.mjs');

const fields = Object.keys(ATTACHMENT_DEFAULTS);
const globalSource = (key) => ({ kind: 'globalSetting', key });
const wrap = (type, body) => `<%*\nconst airtable = ${body};\nawait tp.user.ObSyncAirtable(tp, this.app, airtable${type === 'fetch' ? ', {fetchOnly: true}' : ''});\n_%>`;

for (const [type, options, Engine] of [['Sync', SYNC_OPTIONS, ScriptEngine], ['Fetch', FETCH_OPTIONS, FetchScriptEngine]]) {
	test(`${type} 附件字段按平台取子集：Airtable/Feishu 七项、WPS/Ding/Vika/Baserow/Notion 五项且层级齐全`, () => {
		const wpsFields = ['attachmentSync', 'attachmentFieldName', 'attachmentExtensions', 'skipAttachmentDownload', 'batchDelayMs'];
		for (const field of fields) {
			const defs = options.filter((option) => option.name === field);
			const allowed = wpsFields.includes(field) ? ['Airtable', 'Feishu', 'WPS', 'Ding', 'Vika', 'Baserow', 'Notion'] : ['Airtable', 'Feishu'];
			assert.deepEqual(defs.map((option) => option.level).sort(), allowed.flatMap(() => ['Folder', 'Vault']).sort());
			assert.deepEqual(defs.map((option) => option.platforms[0]).sort(), allowed.flatMap((platform) => [platform, platform]).sort());
			for (const option of defs) {
				assert.equal(option.platforms.length, 1);
				assert.ok(allowed.includes(option.platforms[0]));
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
		assert.deepEqual(normalizeAttachmentSettings({ attachmentSync: globalSource('attachmentSyncForAirtable') }, 'NocoDB', 'Vault').attachmentSync.kind, 'globalSetting', '无附件平台不做归一化');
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

test('Feishu 两份默认模板夹具可导入且来源不冻结', () => {
	for (const [Engine, name] of [[ScriptEngine, 'My-TP-OBSyncFeishu.md'], [FetchScriptEngine, 'My-TP-OBFetchFeishu.md']]) {
		const content = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
		const result = Engine.parse(content);
		assert.equal(result.ok, true, result.error);
		assert.equal(result.platform, 'Feishu');
		assert.equal(result.unsafeUpdate, false);
		assert.ok(result.source.managedRange, 'MyIOTO 模板带托管标记');
		assert.deepEqual(result.vaultSettings.attachmentSync, globalSource('attachmentSyncForFeishu'));
		const generated = Engine.generate(result.platform, result.rootSettings, result.vaultSettings, result.folderSettings);
		assert.match(generated, /attachmentSyncForFeishu/);
		assert.doesNotMatch(generated, /ForAirtable/);
		assert.equal(Engine.parse(generated).ok, true);
	}
});

test('Feishu 生成按平台输出绑定键与七项，Fetch 保留 fetchOnly', () => {
	for (const [type, Engine] of [['Sync', ScriptEngine], ['Fetch', FetchScriptEngine]]) {
		const vault = normalizeAttachmentSettings({}, 'Feishu', 'Vault');
		assert.deepEqual(vault.attachmentSync, globalSource('attachmentSyncForFeishu'));
		assert.deepEqual(vault.attachmentFieldName, globalSource('attachmentFieldNameForFeishu'));
		assert.deepEqual(vault.attachmentExtensions, globalSource('attachmentExtensionsForFeishu'));
		const folders = type === 'Sync'
			? [{ folderName: 'A', attachmentSync: false, chunkSize: 19922944 }]
			: [{ targetFolderPath: 'A', attachmentSync: false, chunkSize: 19922944 }];
		const generated = Engine.generate('Feishu', {}, vault, folders);
		assert.match(generated, /attachmentSync: `\$\{attachmentSyncForFeishu\}` === "true"/);
		assert.match(generated, /\.\.\.\(attachmentFieldNameForFeishu \? \{ attachmentFieldName: `\$\{attachmentFieldNameForFeishu\}` \} : \{\}\)/);
		assert.match(generated, /attachmentExtensions: `\$\{attachmentExtensionsForFeishu \|\| "pdf,png,jpg,jpeg"\}`/);
		assert.match(generated, /chunkSize: 19922944/);
		assert.doesNotMatch(generated, /ForAirtable/);
		if (type === 'Fetch') assert.match(generated, /\{fetchOnly: true\}/);
		const parsed = Engine.parse(generated);
		assert.equal(parsed.ok, true, parsed.error);
		assert.deepEqual(parsed.vaultSettings, vault);
		assert.equal(parsed.folderSettings[0].attachmentSync, false);
		assert.equal(parsed.folderSettings[0].chunkSize, 19922944);
		assert.equal(Engine.generate('Feishu', parsed.rootSettings, parsed.vaultSettings, parsed.folderSettings), generated);
	}
});

test('chunkSize 默认值按平台，自定义切换不串台', () => {
	for (const type of ['Sync', 'Fetch']) {
		const options = attachmentOptions(type).filter((option) => option.name === 'chunkSize' && option.level === 'Vault');
		assert.equal(options.find((option) => option.platforms[0] === 'Airtable').defaultValue, '3600000');
		assert.equal(options.find((option) => option.platforms[0] === 'Feishu').defaultValue, '19922944');
	}
	assert.equal(customAttachmentDefault('chunkSize', 'Airtable'), 3600000);
	assert.equal(customAttachmentDefault('chunkSize', 'Feishu'), 19922944);
	assert.equal(getGlobalAttachmentKey('attachmentSync', 'Feishu'), 'attachmentSyncForFeishu');
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForFeishu'), 'Airtable'), false);
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForFeishu')), true);
});

test('跨平台来源键在归一化与静态解析中失败关闭', () => {
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForFeishu'), 'Vault', 'Airtable'));
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForAirtable'), 'Vault', 'Feishu'));
	assert.throws(() => normalizeAttachmentSettings({ attachmentSync: globalSource('attachmentSyncForAirtable') }, 'Feishu', 'Vault'));
	const cross = '<%*\nconst feishu = {syncSettings:{attachmentSync: `${attachmentSyncForAirtable}` === "true"}};\nawait tp.user.ObSyncFeishu(tp, this.app, feishu);\n_%>';
	const parsed = ScriptEngine.parse(cross);
	assert.equal(parsed.ok, false);
	assert.deepEqual(parsed.vaultSettings, {});
});

test('Feishu 预设往返保留来源，Feishu↔Airtable 迁移丢弃附件', () => {
	const feishu = { id: '1', name: '飞书', platform: 'Feishu', rootSettings: {}, vaultSettings: normalizeAttachmentSettings({ attachmentSync: false, attachmentExtensions: ['pdf'] }, 'Feishu', 'Vault'), folderSettings: [{ folderName: 'A', attachmentSync: false, chunkSize: 19922944 }], createdAt: 1, updatedAt: 1 };
	const normalized = normalizePreset(feishu, 'Sync');
	assert.equal(normalized.vaultSettings.attachmentSync, false);
	assert.equal(previewPresetMigration(normalized, 'Feishu', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '保留');
	const same = migratePreset(normalized, 'Feishu', 'Sync', '同平台');
	assert.equal(same.vaultSettings.attachmentSync, false);
	assert.equal(same.folderSettings[0].chunkSize, 19922944);
	const cross = migratePreset(normalized, 'Airtable', 'Sync', '跨平台');
	assert.equal(cross.vaultSettings.attachmentSync, undefined);
	assert.deepEqual(cross.folderSettings, [{ folderName: 'A' }]);
	assert.equal(previewPresetMigration(normalized, 'Airtable', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '丢弃');
});

test('附件三语文案无 Airtable 硬编码且说明两平台默认值', () => {
	for (const locale of Object.values(attachmentLocales)) {
		for (const [key, text] of Object.entries(locale)) {
			if (key.startsWith('attachment.attachmentSync.') || key.startsWith('attachment.attachmentFieldName.')) assert.doesNotMatch(text, /Airtable/, key);
		}
		assert.match(locale['attachment.chunkSize.vault.desc'], /19922944/);
		assert.match(locale['attachment.chunkSize.vault.desc'], /3600000/);
		assert.match(locale['attachment.chunkSize.vault.desc'], /20971520/);
	}
});

test('Feishu obSyncWithMDB 不读取附件全局设置', () => {
	const generated = ScriptEngine.generate('Feishu', {}, normalizeAttachmentSettings({}, 'Feishu', 'Vault'), [], 'obSyncWithMDB');
	assert.doesNotMatch(generated, /attachmentSyncForFeishu/);
	assert.doesNotMatch(generated, /ioto-settings/);
	assert.ok(generated.includes('ob-sync-with-mdb'));
});

// ===== 新版 WPS（Plan-20261213-175754）=====

test('WPS 平台名与执行函数名归一化，附件字段取五项子集', () => {
	assert.equal(normalizePlatformName('Wps'), 'WPS');
	assert.equal(normalizePlatformName('WPS'), 'WPS');
	assert.equal(normalizePlatformName('Airtable'), 'Airtable');
	assert.equal(normalizePlatformName('Unknown'), undefined);
	assert.equal(getExecutionMethodName('WPS'), 'ObSyncWps');
	assert.equal(getExecutionMethodName('Feishu'), 'ObSyncFeishu');
	assert.deepEqual(getAttachmentFields('WPS'), ['attachmentSync', 'attachmentFieldName', 'attachmentExtensions', 'skipAttachmentDownload', 'batchDelayMs']);
	assert.equal(getAttachmentFields('WPS').includes('chunkSize'), false);
	assert.equal(customAttachmentDefault('chunkSize', 'WPS'), undefined, 'WPS 不初始化分片字段');
	assert.equal(getGlobalAttachmentKey('attachmentSync', 'WPS'), 'attachmentSyncForWps');
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForWps'), 'WPS'), true);
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForFeishu'), 'WPS'), false, '跨平台来源被拒绝');
});

test('WPS 两份默认模板夹具可导入：平台 WPS、三键 ForWps、仅 Sync 带托管标记', () => {
	for (const [Engine, name] of [[ScriptEngine, 'My-TP-OBSyncWPS.md'], [FetchScriptEngine, 'My-TP-OBFetchWPS.md']]) {
		const content = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
		const result = Engine.parse(content);
		assert.equal(result.ok, true, result.error);
		assert.equal(result.platform, 'WPS');
		assert.equal(result.unsafeUpdate, false);
		assert.deepEqual(result.vaultSettings.attachmentSync, globalSource('attachmentSyncForWps'));
		assert.deepEqual(result.vaultSettings.attachmentExtensions, globalSource('attachmentExtensionsForWps'));
		if (Engine === ScriptEngine) assert.ok(result.source.managedRange, 'Sync 模板带托管标记');
		else assert.equal(result.source.managedRange, undefined, 'Fetch 模板无托管标记');
		const generated = Engine.generate(result.platform, result.rootSettings, result.vaultSettings, result.folderSettings);
		assert.ok(generated.includes('attachmentSyncForWps'));
		assert.ok(!generated.includes('ForFeishu') && !generated.includes('ForAirtable'));
		assert.equal(Engine.parse(generated).ok, true);
	}
});

test('WPS 生成输出 ObSyncWps、四 Root + wpsCliPath 与五项受限表达式', () => {
	for (const [type, Engine] of [['Sync', ScriptEngine], ['Fetch', FetchScriptEngine]]) {
		const vault = normalizeAttachmentSettings({}, 'WPS', 'Vault');
		assert.deepEqual(vault.attachmentSync, globalSource('attachmentSyncForWps'));
		assert.deepEqual(vault.attachmentFieldName, globalSource('attachmentFieldNameForWps'));
		assert.deepEqual(vault.attachmentExtensions, globalSource('attachmentExtensionsForWps'));
		const folders = type === 'Sync'
			? [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }]
			: [{ targetFolderPath: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }];
		const generated = Engine.generate('WPS', {}, vault, folders);
		assert.ok(generated.includes('attachmentSync: `${attachmentSyncForWps}` === "true"'));
		assert.ok(generated.includes('...(attachmentFieldNameForWps ? { attachmentFieldName: `${attachmentFieldNameForWps}` } : {})'));
		assert.ok(generated.includes('attachmentExtensions: `${attachmentExtensionsForWps || "pdf,png,jpg,jpeg"}`'));
		assert.ok(generated.includes('appID: `${wpsAppIDFor'), '四个业务 Root 存在');
		assert.ok(generated.includes('wpsCliPath: `${wpsCliPath || ""}`'), 'CLI 路径带空值回退');
		assert.ok(!generated.includes('wpsUserTokenFor') && !generated.includes('accessToken:'), '无令牌变量');
		assert.ok(!generated.includes('chunkSize') && !generated.includes('maxAttachmentChunks'), 'WPS 不产出分片字段');
		assert.ok(generated.includes('await tp.user.ObSyncWps('));
		if (type === 'Fetch') assert.ok(generated.includes('{fetchOnly: true}'));
		const parsed = Engine.parse(generated);
		assert.equal(parsed.ok, true, parsed.error);
		assert.deepEqual(parsed.vaultSettings, vault);
		assert.equal(parsed.folderSettings[0].attachmentSync, false);
		assert.equal(parsed.folderSettings[0].batchDelayMs, 0);
		assert.equal(parsed.folderSettings[0].skipAttachmentDownload, true);
		assert.equal(Engine.generate('WPS', parsed.rootSettings, parsed.vaultSettings, parsed.folderSettings), generated, '再生成幂等');
	}
});

test('WPS 跨平台来源键失败关闭，预设迁移同平台保留、跨平台丢弃', () => {
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForFeishu'), 'Vault', 'WPS'));
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForAirtable'), 'Vault', 'WPS'));
	const cross = '<%*\nconst wps = {syncSettings:{attachmentSync: `${attachmentSyncForFeishu}` === "true"}};\nawait tp.user.ObSyncWps(tp, this.app, wps);\n_%>';
	const parsed = ScriptEngine.parse(cross);
	assert.equal(parsed.ok, false);
	assert.deepEqual(parsed.vaultSettings, {});

	const wps = { id: '1', name: 'WPS', platform: 'WPS', rootSettings: {}, vaultSettings: normalizeAttachmentSettings({ attachmentSync: false, attachmentExtensions: ['pdf'] }, 'WPS', 'Vault'), folderSettings: [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0 }], createdAt: 1, updatedAt: 1 };
	const normalized = normalizePreset(wps, 'Sync');
	assert.equal(normalized.vaultSettings.attachmentSync, false);
	assert.equal(previewPresetMigration(normalized, 'WPS', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '保留');
	const same = migratePreset(normalized, 'WPS', 'Sync', '同平台');
	assert.equal(same.vaultSettings.attachmentSync, false);
	assert.equal(same.folderSettings[0].batchDelayMs, 0);
	const other = migratePreset(normalized, 'Airtable', 'Sync', '跨平台');
	assert.equal(other.vaultSettings.attachmentSync, undefined);
	assert.deepEqual(other.folderSettings, [{ folderName: 'A' }]);
	assert.equal(previewPresetMigration(normalized, 'Feishu', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '丢弃');
});

test('WPS obSyncWithMDB 不读取附件全局设置', () => {
	const generated = ScriptEngine.generate('WPS', {}, normalizeAttachmentSettings({}, 'WPS', 'Vault'), [], 'obSyncWithMDB');
	assert.doesNotMatch(generated, /attachmentSyncForWps/);
	assert.doesNotMatch(generated, /ioto-settings/);
	assert.ok(generated.includes('ob-sync-with-mdb'));
});

// ===== 新版 Ding（Coding Plan-20261215-053059）=====

test('Ding 平台名归一化，附件字段取五项子集且不含分片字段', () => {
	assert.equal(normalizePlatformName('Ding'), 'Ding');
	assert.equal(getExecutionMethodName('Ding'), 'ObSyncDing');
	assert.deepEqual(getAttachmentFields('Ding'), ['attachmentSync', 'attachmentFieldName', 'attachmentExtensions', 'skipAttachmentDownload', 'batchDelayMs']);
	assert.equal(getAttachmentFields('Ding').includes('chunkSize'), false);
	assert.equal(getAttachmentFields('Ding').includes('maxAttachmentChunks'), false);
	assert.equal(customAttachmentDefault('chunkSize', 'Ding'), undefined, 'Ding 不初始化分片字段');
	assert.equal(customAttachmentDefault('maxAttachmentChunks', 'Ding'), undefined, 'Ding 不初始化分片字段');
	assert.equal(getGlobalAttachmentKey('attachmentSync', 'Ding'), 'attachmentSyncForDing');
	assert.equal(getGlobalAttachmentKey('attachmentFieldName', 'Ding'), 'attachmentFieldNameForDing');
	assert.equal(getGlobalAttachmentKey('attachmentExtensions', 'Ding'), 'attachmentExtensionsForDing');
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForDing'), 'Ding'), true);
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForWps'), 'Ding'), false, '跨平台来源被拒绝');
});

test('Ding 生成输出 ObSyncDing、三键全局引用，Fetch 保留 fetchOnly 且无分片字段', () => {
	for (const [type, Engine] of [['Sync', ScriptEngine], ['Fetch', FetchScriptEngine]]) {
		const vault = normalizeAttachmentSettings({}, 'Ding', 'Vault');
		assert.deepEqual(vault.attachmentSync, globalSource('attachmentSyncForDing'));
		assert.deepEqual(vault.attachmentFieldName, globalSource('attachmentFieldNameForDing'));
		assert.deepEqual(vault.attachmentExtensions, globalSource('attachmentExtensionsForDing'));
		const folders = type === 'Sync'
			? [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }]
			: [{ targetFolderPath: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }];
		const generated = Engine.generate('Ding', {}, vault, folders);
		assert.ok(generated.includes('attachmentSync: `${attachmentSyncForDing}` === "true"'));
		assert.ok(generated.includes('...(attachmentFieldNameForDing ? { attachmentFieldName: `${attachmentFieldNameForDing}` } : {})'));
		assert.ok(generated.includes('attachmentExtensions: `${attachmentExtensionsForDing || "pdf,png,jpg,jpeg"}`'));
		assert.ok(generated.includes(type === 'Sync' ? 'defaultSheetID: `${dingTableIDForSync}`' : 'defaultSheetID: `${dingTableIDForFetch}`'), 'Root 选项名 defaultSheetID 不应丢失');
		assert.ok(!generated.includes('ForAirtable') && !generated.includes('ForFeishu') && !generated.includes('ForWps'), '无其它平台来源键');
		assert.ok(!generated.includes('chunkSize') && !generated.includes('maxAttachmentChunks'), 'Ding 不产出分片字段');
		assert.ok(generated.includes('await tp.user.ObSyncDing('));
		if (type === 'Fetch') assert.ok(generated.includes('{fetchOnly: true}'));
		const parsed = Engine.parse(generated);
		assert.equal(parsed.ok, true, parsed.error);
		assert.deepEqual(parsed.vaultSettings, vault);
		assert.equal(parsed.folderSettings[0].attachmentSync, false);
		assert.equal(parsed.folderSettings[0].batchDelayMs, 0);
		assert.equal(parsed.folderSettings[0].skipAttachmentDownload, true);
		assert.equal(Engine.generate('Ding', parsed.rootSettings, parsed.vaultSettings, parsed.folderSettings), generated, '再生成幂等');
	}
});

test('Ding 跨平台来源键失败关闭，预设迁移同平台保留、跨平台丢弃', () => {
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForWps'), 'Vault', 'Ding'));
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForAirtable'), 'Vault', 'Ding'));
	const cross = '<%*\nconst ding = {syncSettings:{attachmentSync: `${attachmentSyncForFeishu}` === "true"}};\nawait tp.user.ObSyncDing(tp, this.app, ding);\n_%>';
	const parsed = ScriptEngine.parse(cross);
	assert.equal(parsed.ok, false);
	assert.deepEqual(parsed.vaultSettings, {});

	const ding = { id: '1', name: 'Ding', platform: 'Ding', rootSettings: {}, vaultSettings: normalizeAttachmentSettings({ attachmentSync: false, attachmentExtensions: ['pdf'] }, 'Ding', 'Vault'), folderSettings: [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0 }], createdAt: 1, updatedAt: 1 };
	const normalized = normalizePreset(ding, 'Sync');
	assert.equal(normalized.vaultSettings.attachmentSync, false);
	assert.equal(previewPresetMigration(normalized, 'Ding', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '保留');
	const same = migratePreset(normalized, 'Ding', 'Sync', '同平台');
	assert.equal(same.vaultSettings.attachmentSync, false);
	assert.equal(same.folderSettings[0].batchDelayMs, 0);
	const other = migratePreset(normalized, 'Airtable', 'Sync', '跨平台');
	assert.equal(other.vaultSettings.attachmentSync, undefined);
	assert.deepEqual(other.folderSettings, [{ folderName: 'A' }]);
	assert.equal(previewPresetMigration(normalized, 'Airtable', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '丢弃');
});

test('Ding obSyncWithMDB 不读取附件全局设置', () => {
	const generated = ScriptEngine.generate('Ding', {}, normalizeAttachmentSettings({}, 'Ding', 'Vault'), [], 'obSyncWithMDB');
	assert.doesNotMatch(generated, /attachmentSyncForDing/);
	assert.doesNotMatch(generated, /ioto-settings/);
	assert.ok(generated.includes('ob-sync-with-mdb'));
});

// ===== 新版 Vika（Coding Plan-20261215-094657）=====

test('Vika 平台名归一化，附件字段取五项子集且不含分片字段', () => {
	assert.equal(normalizePlatformName('Vika'), 'Vika');
	assert.equal(getExecutionMethodName('Vika'), 'ObSyncVika');
	assert.deepEqual(getAttachmentFields('Vika'), ['attachmentSync', 'attachmentFieldName', 'attachmentExtensions', 'skipAttachmentDownload', 'batchDelayMs']);
	assert.equal(getAttachmentFields('Vika').includes('chunkSize'), false);
	assert.equal(getAttachmentFields('Vika').includes('maxAttachmentChunks'), false);
	assert.equal(customAttachmentDefault('chunkSize', 'Vika'), undefined, 'Vika 不初始化分片字段');
	assert.equal(customAttachmentDefault('maxAttachmentChunks', 'Vika'), undefined, 'Vika 不初始化分片字段');
	assert.equal(getGlobalAttachmentKey('attachmentSync', 'Vika'), 'attachmentSyncForVika');
	assert.equal(getGlobalAttachmentKey('attachmentFieldName', 'Vika'), 'attachmentFieldNameForVika');
	assert.equal(getGlobalAttachmentKey('attachmentExtensions', 'Vika'), 'attachmentExtensionsForVika');
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForVika'), 'Vika'), true);
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForDing'), 'Vika'), false, '跨平台来源被拒绝');
});

test('Vika 生成输出 ObSyncVika、三键全局引用，Fetch 保留 fetchOnly 且无分片字段', () => {
	for (const [type, Engine] of [['Sync', ScriptEngine], ['Fetch', FetchScriptEngine]]) {
		const vault = normalizeAttachmentSettings({}, 'Vika', 'Vault');
		assert.deepEqual(vault.attachmentSync, globalSource('attachmentSyncForVika'));
		assert.deepEqual(vault.attachmentFieldName, globalSource('attachmentFieldNameForVika'));
		assert.deepEqual(vault.attachmentExtensions, globalSource('attachmentExtensionsForVika'));
		const folders = type === 'Sync'
			? [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }]
			: [{ targetFolderPath: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }];
		const generated = Engine.generate('Vika', {}, vault, folders);
		assert.ok(generated.includes('attachmentSync: `${attachmentSyncForVika}` === "true"'));
		assert.ok(generated.includes('...(attachmentFieldNameForVika ? { attachmentFieldName: `${attachmentFieldNameForVika}` } : {})'));
		assert.ok(generated.includes('attachmentExtensions: `${attachmentExtensionsForVika || "pdf,png,jpg,jpeg"}`'));
		assert.ok(!generated.includes('ForAirtable') && !generated.includes('ForFeishu') && !generated.includes('ForWps') && !generated.includes('ForDing'), '无其它平台来源键');
		assert.ok(!generated.includes('chunkSize') && !generated.includes('maxAttachmentChunks'), 'Vika 不产出分片字段');
		assert.ok(generated.includes('await tp.user.ObSyncVika('));
		if (type === 'Fetch') assert.ok(generated.includes('{fetchOnly: true}'));
		const declaration = generated.match(/const \{([^}]+)\}/)[1].split(',').map((name) => name.trim());
		assert.equal(declaration.filter((name) => name === 'attachmentSyncForVika').length, 1, '全局变量只声明一次');
		const parsed = Engine.parse(generated);
		assert.equal(parsed.ok, true, parsed.error);
		assert.deepEqual(parsed.vaultSettings, vault);
		assert.equal(parsed.folderSettings[0].attachmentSync, false);
		assert.equal(parsed.folderSettings[0].batchDelayMs, 0);
		assert.equal(parsed.folderSettings[0].skipAttachmentDownload, true);
		assert.equal(Engine.generate('Vika', parsed.rootSettings, parsed.vaultSettings, parsed.folderSettings), generated, '再生成幂等');
	}
});

test('Vika 跨平台来源键失败关闭，预设迁移同平台保留、跨平台丢弃', () => {
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForDing'), 'Vault', 'Vika'));
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForAirtable'), 'Vault', 'Vika'));
	const cross = '<%*\nconst vika = {syncSettings:{attachmentSync: `${attachmentSyncForFeishu}` === "true"}};\nawait tp.user.ObSyncVika(tp, this.app, vika);\n_%>';
	const parsed = ScriptEngine.parse(cross);
	assert.equal(parsed.ok, false);
	assert.deepEqual(parsed.vaultSettings, {});

	const vika = { id: '1', name: 'Vika', platform: 'Vika', rootSettings: {}, vaultSettings: normalizeAttachmentSettings({ attachmentSync: false, attachmentExtensions: ['pdf'] }, 'Vika', 'Vault'), folderSettings: [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0 }], createdAt: 1, updatedAt: 1 };
	const normalized = normalizePreset(vika, 'Sync');
	assert.equal(normalized.vaultSettings.attachmentSync, false);
	assert.equal(previewPresetMigration(normalized, 'Vika', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '保留');
	const same = migratePreset(normalized, 'Vika', 'Sync', '同平台');
	assert.equal(same.vaultSettings.attachmentSync, false);
	assert.equal(same.folderSettings[0].batchDelayMs, 0);
	const other = migratePreset(normalized, 'Airtable', 'Sync', '跨平台');
	assert.equal(other.vaultSettings.attachmentSync, undefined);
	assert.deepEqual(other.folderSettings, [{ folderName: 'A' }]);
	assert.equal(previewPresetMigration(normalized, 'Airtable', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '丢弃');
});

test('Vika obSyncWithMDB 不读取附件全局设置', () => {
	const generated = ScriptEngine.generate('Vika', {}, normalizeAttachmentSettings({}, 'Vika', 'Vault'), [], 'obSyncWithMDB');
	assert.doesNotMatch(generated, /attachmentSyncForVika/);
	assert.doesNotMatch(generated, /ioto-settings/);
	assert.ok(generated.includes('ob-sync-with-mdb'));
});

// ===== 新版 Baserow（Coding Plan-20261215-225844）=====

test('Baserow 平台名归一化，附件字段取五项子集且不含分片字段', () => {
	assert.equal(normalizePlatformName('Baserow'), 'Baserow');
	assert.equal(getExecutionMethodName('Baserow'), 'ObSyncBaserow');
	assert.deepEqual(getAttachmentFields('Baserow'), ['attachmentSync', 'attachmentFieldName', 'attachmentExtensions', 'skipAttachmentDownload', 'batchDelayMs']);
	assert.equal(getAttachmentFields('Baserow').includes('chunkSize'), false);
	assert.equal(getAttachmentFields('Baserow').includes('maxAttachmentChunks'), false);
	assert.equal(customAttachmentDefault('chunkSize', 'Baserow'), undefined, 'Baserow 不初始化分片字段');
	assert.equal(customAttachmentDefault('maxAttachmentChunks', 'Baserow'), undefined, 'Baserow 不初始化分片字段');
	assert.equal(getGlobalAttachmentKey('attachmentSync', 'Baserow'), 'attachmentSyncForBaserow');
	assert.equal(getGlobalAttachmentKey('attachmentFieldName', 'Baserow'), 'attachmentFieldNameForBaserow');
	assert.equal(getGlobalAttachmentKey('attachmentExtensions', 'Baserow'), 'attachmentExtensionsForBaserow');
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForBaserow'), 'Baserow'), true);
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForVika'), 'Baserow'), false, '跨平台来源被拒绝');
});

test('Baserow 生成输出 ObSyncBaserow、三键全局引用，Fetch 保留 fetchOnly 且无分片字段', () => {
	for (const [type, Engine] of [['Sync', ScriptEngine], ['Fetch', FetchScriptEngine]]) {
		const vault = normalizeAttachmentSettings({}, 'Baserow', 'Vault');
		assert.deepEqual(vault.attachmentSync, globalSource('attachmentSyncForBaserow'));
		assert.deepEqual(vault.attachmentFieldName, globalSource('attachmentFieldNameForBaserow'));
		assert.deepEqual(vault.attachmentExtensions, globalSource('attachmentExtensionsForBaserow'));
		const folders = type === 'Sync'
			? [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }]
			: [{ targetFolderPath: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }];
		const generated = Engine.generate('Baserow', {}, vault, folders);
		assert.ok(generated.includes('attachmentSync: `${attachmentSyncForBaserow}` === "true"'));
		assert.ok(generated.includes('...(attachmentFieldNameForBaserow ? { attachmentFieldName: `${attachmentFieldNameForBaserow}` } : {})'));
		assert.ok(generated.includes('attachmentExtensions: `${attachmentExtensionsForBaserow || "pdf,png,jpg,jpeg"}`'));
		assert.ok(!generated.includes('ForAirtable') && !generated.includes('ForFeishu') && !generated.includes('ForWps') && !generated.includes('ForDing') && !generated.includes('ForVika'), '无其它平台来源键');
		assert.ok(!generated.includes('chunkSize') && !generated.includes('maxAttachmentChunks'), 'Baserow 不产出分片字段');
		assert.ok(generated.includes('await tp.user.ObSyncBaserow('));
		if (type === 'Fetch') assert.ok(generated.includes('{fetchOnly: true}'));
		const declaration = generated.match(/const \{([^}]+)\}/)[1].split(',').map((name) => name.trim());
		assert.equal(declaration.filter((name) => name === 'attachmentSyncForBaserow').length, 1, '全局变量只声明一次');
		const parsed = Engine.parse(generated);
		assert.equal(parsed.ok, true, parsed.error);
		assert.deepEqual(parsed.vaultSettings, vault);
		assert.equal(parsed.folderSettings[0].attachmentSync, false);
		assert.equal(parsed.folderSettings[0].batchDelayMs, 0);
		assert.equal(parsed.folderSettings[0].skipAttachmentDownload, true);
		assert.equal(Engine.generate('Baserow', parsed.rootSettings, parsed.vaultSettings, parsed.folderSettings), generated, '再生成幂等');
	}
});

test('Baserow 跨平台来源键失败关闭，预设迁移同平台保留、跨平台丢弃', () => {
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForVika'), 'Vault', 'Baserow'));
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForAirtable'), 'Vault', 'Baserow'));
	const cross = '<%*\nconst baserow = {syncSettings:{attachmentSync: `${attachmentSyncForFeishu}` === "true"}};\nawait tp.user.ObSyncBaserow(tp, this.app, baserow);\n_%>';
	const parsed = ScriptEngine.parse(cross);
	assert.equal(parsed.ok, false);
	assert.deepEqual(parsed.vaultSettings, {});

	const baserow = { id: '1', name: 'Baserow', platform: 'Baserow', rootSettings: {}, vaultSettings: normalizeAttachmentSettings({ attachmentSync: false, attachmentExtensions: ['pdf'] }, 'Baserow', 'Vault'), folderSettings: [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0 }], createdAt: 1, updatedAt: 1 };
	const normalized = normalizePreset(baserow, 'Sync');
	assert.equal(normalized.vaultSettings.attachmentSync, false);
	assert.equal(previewPresetMigration(normalized, 'Baserow', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '保留');
	const same = migratePreset(normalized, 'Baserow', 'Sync', '同平台');
	assert.equal(same.vaultSettings.attachmentSync, false);
	assert.equal(same.folderSettings[0].batchDelayMs, 0);
	const other = migratePreset(normalized, 'Airtable', 'Sync', '跨平台');
	assert.equal(other.vaultSettings.attachmentSync, undefined);
	assert.deepEqual(other.folderSettings, [{ folderName: 'A' }]);
	assert.equal(previewPresetMigration(normalized, 'Airtable', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '丢弃');
});

test('Baserow obSyncWithMDB 不读取附件全局设置', () => {
	const generated = ScriptEngine.generate('Baserow', {}, normalizeAttachmentSettings({}, 'Baserow', 'Vault'), [], 'obSyncWithMDB');
	assert.doesNotMatch(generated, /attachmentSyncForBaserow/);
	assert.doesNotMatch(generated, /ioto-settings/);
	assert.ok(generated.includes('ob-sync-with-mdb'));
});

// ===== Notion 附件接线（Coding Plan-20261215-234230 Phase 6）=====

test('Notion 平台名归一化，附件字段取五项子集且不含分片字段', () => {
	assert.equal(normalizePlatformName('Notion'), 'Notion');
	assert.equal(getExecutionMethodName('Notion'), 'ObSyncNotion');
	assert.deepEqual(getAttachmentFields('Notion'), ['attachmentSync', 'attachmentFieldName', 'attachmentExtensions', 'skipAttachmentDownload', 'batchDelayMs']);
	assert.equal(getAttachmentFields('Notion').includes('chunkSize'), false);
	assert.equal(getAttachmentFields('Notion').includes('maxAttachmentChunks'), false);
	assert.equal(customAttachmentDefault('chunkSize', 'Notion'), undefined, 'Notion 不初始化分片字段');
	assert.equal(customAttachmentDefault('maxAttachmentChunks', 'Notion'), undefined, 'Notion 不初始化分片字段');
	assert.equal(getGlobalAttachmentKey('attachmentSync', 'Notion'), 'attachmentSyncForNotion');
	assert.equal(getGlobalAttachmentKey('attachmentFieldName', 'Notion'), 'attachmentFieldNameForNotion');
	assert.equal(getGlobalAttachmentKey('attachmentExtensions', 'Notion'), 'attachmentExtensionsForNotion');
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForNotion'), 'Notion'), true);
	assert.equal(isGlobalSettingSource(globalSource('attachmentSyncForBaserow'), 'Notion'), false, '跨平台来源被拒绝');
});

test('Notion 生成输出 ObSyncNotion、三键全局引用，Fetch 保留 fetchOnly 且无分片字段', () => {
	for (const [type, Engine] of [['Sync', ScriptEngine], ['Fetch', FetchScriptEngine]]) {
		const vault = normalizeAttachmentSettings({}, 'Notion', 'Vault');
		assert.deepEqual(vault.attachmentSync, globalSource('attachmentSyncForNotion'));
		assert.deepEqual(vault.attachmentFieldName, globalSource('attachmentFieldNameForNotion'));
		assert.deepEqual(vault.attachmentExtensions, globalSource('attachmentExtensionsForNotion'));
		const folders = type === 'Sync'
			? [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }]
			: [{ targetFolderPath: 'A', attachmentSync: false, batchDelayMs: 0, skipAttachmentDownload: true }];
		const generated = Engine.generate('Notion', {}, vault, folders);
		assert.ok(generated.includes('attachmentSync: `${attachmentSyncForNotion}` === "true"'));
		assert.ok(generated.includes('...(attachmentFieldNameForNotion ? { attachmentFieldName: `${attachmentFieldNameForNotion}` } : {})'));
		assert.ok(generated.includes('attachmentExtensions: `${attachmentExtensionsForNotion || "pdf,png,jpg,jpeg"}`'));
		assert.ok(!generated.includes('ForAirtable') && !generated.includes('ForFeishu') && !generated.includes('ForWps') && !generated.includes('ForDing') && !generated.includes('ForBaserow'), '无其它平台来源键');
		assert.ok(!generated.includes('chunkSize') && !generated.includes('maxAttachmentChunks'), 'Notion 不产出分片字段');
		assert.ok(generated.includes('await tp.user.ObSyncNotion('));
		if (type === 'Fetch') assert.ok(generated.includes('{fetchOnly: true}'));
		const declaration = generated.match(/const \{([^}]+)\}/)[1].split(',').map((name) => name.trim());
		assert.equal(declaration.filter((name) => name === 'attachmentSyncForNotion').length, 1, '全局变量只声明一次');
		const parsed = Engine.parse(generated);
		assert.equal(parsed.ok, true, parsed.error);
		assert.deepEqual(parsed.vaultSettings, vault);
		assert.equal(parsed.folderSettings[0].attachmentSync, false);
		assert.equal(parsed.folderSettings[0].batchDelayMs, 0);
		assert.equal(parsed.folderSettings[0].skipAttachmentDownload, true);
		assert.equal(Engine.generate('Notion', parsed.rootSettings, parsed.vaultSettings, parsed.folderSettings), generated, '再生成幂等');
	}
});

test('Notion 跨平台来源键失败关闭，预设迁移同平台保留、跨平台丢弃', () => {
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForBaserow'), 'Vault', 'Notion'));
	assert.throws(() => normalizeAttachmentValue('attachmentSync', globalSource('attachmentSyncForAirtable'), 'Vault', 'Notion'));
	const cross = '<%*\nconst notion = {syncSettings:{attachmentSync: `${attachmentSyncForBaserow}` === "true"}};\nawait tp.user.ObSyncNotion(tp, this.app, notion);\n_%>';
	const parsed = ScriptEngine.parse(cross);
	assert.equal(parsed.ok, false);
	assert.deepEqual(parsed.vaultSettings, {});

	const notion = { id: '1', name: 'Notion', platform: 'Notion', rootSettings: {}, vaultSettings: normalizeAttachmentSettings({ attachmentSync: false, attachmentExtensions: ['pdf'] }, 'Notion', 'Vault'), folderSettings: [{ folderName: 'A', attachmentSync: false, batchDelayMs: 0 }], createdAt: 1, updatedAt: 1 };
	const normalized = normalizePreset(notion, 'Sync');
	assert.equal(normalized.vaultSettings.attachmentSync, false);
	assert.equal(previewPresetMigration(normalized, 'Notion', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '保留');
	const same = migratePreset(normalized, 'Notion', 'Sync', '同平台');
	assert.equal(same.vaultSettings.attachmentSync, false);
	assert.equal(same.folderSettings[0].batchDelayMs, 0);
	const other = migratePreset(normalized, 'Airtable', 'Sync', '跨平台');
	assert.equal(other.vaultSettings.attachmentSync, undefined);
	assert.deepEqual(other.folderSettings, [{ folderName: 'A' }]);
	assert.equal(previewPresetMigration(normalized, 'Airtable', 'Sync').find((row) => row.field === 'Vault.attachmentSync').action, '丢弃');
});

test('Notion obSyncWithMDB 不读取附件全局设置', () => {
	const generated = ScriptEngine.generate('Notion', {}, normalizeAttachmentSettings({}, 'Notion', 'Vault'), [], 'obSyncWithMDB');
	assert.doesNotMatch(generated, /attachmentSyncForNotion/);
	assert.doesNotMatch(generated, /ioto-settings/);
	assert.ok(generated.includes('ob-sync-with-mdb'));
});
