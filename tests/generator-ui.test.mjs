import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const {
	PLATFORM_ABBREVIATIONS,
	platformAbbreviation,
	isPlatformActive,
	groupCollapseKey,
	isUiConfigKey,
	stripUiConfigFields,
	stripUiConfigMap,
	sanitizeFolderSettingsForUi,
	isSettingValueArray,
} = await jiti.import('../src/models/generator-ui.ts');
const { normalizePreset } = await jiti.import('../src/models/preset-normalize.ts');

test('折叠态平台缩写均为两字符且互相唯一', () => {
	const platforms = Object.keys(PLATFORM_ABBREVIATIONS);
	const abbreviations = platforms.map((platform) => platformAbbreviation(platform));
	assert.equal(platforms.length, 9);
	assert.ok(abbreviations.every((abbr) => abbr.length === 2));
	assert.equal(new Set(abbreviations).size, platforms.length);
	assert.notEqual(platformAbbreviation('Notion'), platformAbbreviation('NocoDB'));
});

test('未知平台缩写回退到前两个字符', () => {
	assert.equal(platformAbbreviation('UnknownPlatform'), 'Un');
});

test('平台激活态按 id 精确匹配而非展示文本', () => {
	assert.equal(isPlatformActive('Notion', 'Notion'), true);
	assert.equal(isPlatformActive('NocoDB', 'Notion'), false);
	assert.equal(isPlatformActive(null, 'Notion'), false);
	assert.equal(isPlatformActive(undefined, 'Notion'), false);
	assert.equal(isPlatformActive('', ''), true);
});

test('分组折叠 key 区分 Vault 与不同文件夹的作用域', () => {
	assert.equal(groupCollapseKey('vault', 'Basic'), 'vault::Basic');
	assert.notEqual(groupCollapseKey('vault', 'Basic'), groupCollapseKey('folder:0', 'Basic'));
	assert.notEqual(groupCollapseKey('folder:0', 'Basic'), groupCollapseKey('folder:1', 'Basic'));
});

test('UI 脏字段判定与清理不修改原对象', () => {
	const source = {
		keep: 'value',
		_group_collapsed_Basic: true,
		'!legacy': 1,
		nested: { untouched: true },
	};
	assert.equal(isUiConfigKey('_anything'), true);
	assert.equal(isUiConfigKey('!anything'), true);
	assert.equal(isUiConfigKey('normal'), false);
	const cleaned = stripUiConfigFields(source);
	assert.deepEqual(cleaned, { keep: 'value', nested: { untouched: true } });
	assert.ok('_group_collapsed_Basic' in source);
	const cleanedMap = stripUiConfigMap(source);
	assert.equal('!legacy' in cleanedMap, false);
	assert.equal(cleanedMap.keep, 'value');
});

test('文件夹设置数组逐项清理 UI 字段', () => {
	const folders = [
		{ folderName: 'A', _group_collapsed_Basic: true, '!legacy': 'x', extra: 1 },
		{ folderName: 'B', collapsed: true },
	];
	const sanitized = sanitizeFolderSettingsForUi(folders);
	assert.deepEqual(sanitized, [
		{ folderName: 'A', extra: 1 },
		{ folderName: 'B', collapsed: true },
	]);
	assert.ok('_group_collapsed_Basic' in folders[0]);
	assert.equal(isSettingValueArray(['a']), true);
	assert.equal(isSettingValueArray('a'), false);
});

test('normalizePreset 清理旧预设里的折叠键与 ! 前缀脏字段', () => {
	const preset = {
		id: 'p1',
		name: 'Preset',
		platform: 'Airtable',
		rootSettings: {},
		vaultSettings: {
			_group_collapsed_Basic: true,
			'!legacy': 'x',
			keepMe: 'value',
		},
		folderSettings: [
			{
				folderName: 'Projects/A',
				_group_collapsed_Basic: true,
				'!legacy': 'x',
				folderOnly: 'value',
			},
		],
		createdAt: 1,
		updatedAt: 1,
	};
	const normalized = normalizePreset(preset, 'Sync');
	assert.equal('_group_collapsed_Basic' in normalized.vaultSettings, false);
	assert.equal('!legacy' in normalized.vaultSettings, false);
	assert.equal(normalized.vaultSettings.keepMe, 'value');
	assert.equal('_group_collapsed_Basic' in normalized.folderSettings[0], false);
	assert.equal('!legacy' in normalized.folderSettings[0], false);
	assert.equal(normalized.folderSettings[0].folderName, 'Projects/A');
	assert.equal(normalized.folderSettings[0].folderOnly, 'value');
	assert.ok('_group_collapsed_Basic' in preset.vaultSettings);
});
