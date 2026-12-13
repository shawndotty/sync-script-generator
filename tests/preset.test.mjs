import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { normalizePreset, migratePreset, validatePreset } = await jiti.import('../src/models/preset-normalize.ts');
const { SUPPORTED_PLATFORMS, getRequiredSettingKeys } = await jiti.import('../src/models/platform-registry.ts');
const base = (platform = 'Notion') => ({ id: '1', name: '测试', platform, rootSettings: {}, vaultSettings: {}, folderSettings: [{ targetFolderPath: 'A' }], createdAt: 1, updatedAt: 1 });

test('9平台预设均通过规范化', () => {
	for (const platform of SUPPORTED_PLATFORMS) assert.equal(validatePreset(base(platform), 'Fetch').ok, true);
});
test('旧 Fetch 预设缺 Vault 时初始化为空，不沿用旧值', () => {
	const old = base(); delete old.vaultSettings;
	assert.deepEqual(normalizePreset(old, 'Fetch').vaultSettings, {});
});
test('非法平台与错误 Folder 结构拒绝加载', () => {
	assert.equal(validatePreset(base(''), 'Fetch').ok, false);
	assert.equal(validatePreset({ ...base(), folderSettings: 'bad' }, 'Fetch').ok, false);
});
test('迁移仅保留路径，不搬运凭据且原预设不变', () => {
	const source = { ...base('Airtable'), rootSettings: { apiKey: 'secret' }, vaultSettings: { fieldsNames: ['A'] }, folderSettings: [{ folderName: 'Notes', extra: 'x' }] };
	const migrated = migratePreset(source, 'Notion', 'Sync', '迁移');
	assert.deepEqual(migrated.rootSettings, {});
	assert.deepEqual(migrated.folderSettings, [{ folderName: 'Notes' }]);
	assert.equal(source.rootSettings.apiKey, 'secret');
	assert.equal(migrated.platform, 'Notion');
});
test('WPS/Notion 执行端键完整，WPS 必填仅四项业务标识', () => {
	const wps = getRequiredSettingKeys('Sync', 'WPS');
	assert.deepEqual([...wps].sort(), ['wpsAppIDForSync', 'wpsAppSecretForSync', 'wpsBaseIDForSync', 'wpsTableIDForSync'].sort());
	assert.ok(!wps.includes('wpsUserTokenForSync') && !wps.includes('wpsCliPath'));
	assert.ok(getRequiredSettingKeys('Fetch', 'Notion').includes('notionDataSourceIDForFetch'));
	for (const type of ['Sync', 'Fetch']) for (const platform of SUPPORTED_PLATFORMS) {
		assert.ok(getRequiredSettingKeys(type, platform).every((key) => /^[a-zA-Z]\w*$/.test(key)));
	}
});
