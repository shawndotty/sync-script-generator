import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { updateTemplateFile } = await jiti.import('../src/modals/template-storage.ts');
const { hashContent } = await jiti.import('../src/processors/parse-config.ts');

function fixture(current = '原文') {
	const writes = []; const backups = [];
	const file = { path: 'Templates/a.md', basename: 'a' };
	const vault = {
		read: async () => current,
		adapter: { exists: async () => true, write: async (path, content) => backups.push({ path, content }) },
		process: async (_file, fn) => { const content = fn(current); writes.push(content); return content; },
	};
	return { app: { vault }, file, writes, backups };
}
const source = (content) => ({ path: 'Templates/a.md', content, hash: hashContent(content), mtime: 1, size: content.length, managedRange: { start: 0, end: content.length } });

test('写入前备份，备份内容与原文件一致', async () => {
	const f = fixture(); const next = await updateTemplateFile(f.app, f.file, source('原文'), '新内容', 2);
	assert.equal(f.backups[0].content, '原文');
	assert.deepEqual(f.writes, ['新内容']);
	assert.equal(next.hash, hashContent('新内容'));
});
test('外部改动不备份不写入', async () => {
	const f = fixture('外部编辑');
	await assert.rejects(() => updateTemplateFile(f.app, f.file, source('原文'), '新内容', 2), /外部修改/);
	assert.equal(f.backups.length, 0); assert.equal(f.writes.length, 0);
});
test('备份失败终止写入', async () => {
	const f = fixture(); f.app.vault.adapter.write = async () => { throw new Error('磁盘已满'); };
	await assert.rejects(() => updateTemplateFile(f.app, f.file, source('原文'), '新内容', 2), /磁盘已满/);
	assert.equal(f.writes.length, 0);
});
