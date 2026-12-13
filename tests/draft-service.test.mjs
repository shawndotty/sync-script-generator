import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { DraftController } = await jiti.import('../src/services/draft-service.ts');
const state = () => ({ platform: 'Notion', rootSettings: { apiKey: 'draft' }, vaultSettings: { fieldsNames: { a: 'A' } }, folderSettings: [{ targetFolderPath: 'Notes' }] });
function host(settings, current, fileContent) {
	let restored = null;
	return {
		settings, restored: () => restored,
		controller: new DraftController({
			app: { vault: { getAbstractFileByPath: () => fileContent === undefined ? null : { path: 'Templates/a.md', stat: { mtime: 1 } }, read: async () => fileContent } },
			settings, kind: 'fetchDraft', save: async () => { settings.saved = JSON.parse(JSON.stringify(settings)); },
			getState: () => current,
			applyDraft: (draft, source) => { restored = { draft, source }; Object.assign(current, state(), draft); },
		}),
	};
}
test('编辑防抖保存后可由新实例恢复', async () => {
	const settings = {}; const current = state(); const h = host(settings, current);
	h.controller.markDirty(); await h.controller.flush();
	assert.equal(settings.fetchDraft.rootSettings.apiKey, 'draft');
	const next = state(); next.rootSettings = {}; const h2 = host(settings, next);
	await h2.controller.start();
	assert.equal(next.rootSettings.apiKey, 'draft');
	assert.deepEqual(JSON.parse(JSON.stringify(next.vaultSettings)), { fieldsNames: { a: 'A' } });
});
test('草稿往返保留附件全局来源与 Folder false', async () => {
	const settings = {}; const current = state();
	current.platform = 'Airtable';
	current.folderSettings = [{ targetFolderPath: 'A', attachmentSync: false }];
	current.vaultSettings = { attachmentSync: { kind: 'globalSetting', key: 'attachmentSyncForAirtable' } };
	const h = host(settings, current); h.controller.markDirty(); await h.controller.flush();
	const next = state(); next.vaultSettings = {}; next.folderSettings = [];
	const h2 = host(settings, next); await h2.controller.start();
	assert.deepEqual(next.vaultSettings.attachmentSync, { kind: 'globalSetting', key: 'attachmentSyncForAirtable' });
	assert.equal(next.folderSettings[0].attachmentSync, false);
});
test('损坏附件来源草稿拒绝恢复', async () => {
	const current = state(); current.platform = 'Airtable';
	current.vaultSettings = { attachmentSync: { kind: 'globalSetting', key: 'wrong' } };
	const settings = { fetchDraft: { schemaVersion: 1, ...current, editedAt: 1 } };
	const h = host(settings, state()); await h.controller.start();
	assert.equal(h.restored(), null);
});
test('来源文件变化时仅恢复表单，不恢复更新目标', async () => {
	const settings = { fetchDraft: { schemaVersion: 1, ...state(), editedAt: 1, sourcePath: 'Templates/a.md', sourceHash: 'old' } };
	const h = host(settings, state(), '外部修改'); await h.controller.start();
	assert.equal(h.restored().source, null);
});
test('恢复草稿不触发生成、写文件或热键绑定', async () => {
	const settings = { fetchDraft: { schemaVersion: 1, ...state(), editedAt: 1 } };
	const h = host(settings, state()); await h.controller.start();
	assert.equal(settings.saved, undefined);
	assert.ok(h.restored().draft);
});
test('WPS 草稿往返保留 ForWps 来源与 Folder false', async () => {
	const settings = {}; const current = state();
	current.platform = 'WPS';
	current.folderSettings = [{ targetFolderPath: 'A', attachmentSync: false }];
	current.vaultSettings = { attachmentSync: { kind: 'globalSetting', key: 'attachmentSyncForWps' } };
	const h = host(settings, current); h.controller.markDirty(); await h.controller.flush();
	const next = state(); next.vaultSettings = {}; next.folderSettings = [];
	const h2 = host(settings, next); await h2.controller.start();
	assert.deepEqual(next.vaultSettings.attachmentSync, { kind: 'globalSetting', key: 'attachmentSyncForWps' });
	assert.equal(next.folderSettings[0].attachmentSync, false);
});
