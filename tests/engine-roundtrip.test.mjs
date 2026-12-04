import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';
const jiti = createJiti(import.meta.url, { moduleCache: false, alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname } });
const { ScriptEngine } = await jiti.import('../src/processors/ScriptEngine.ts');
const { FetchScriptEngine } = await jiti.import('../src/processors/FetchScriptEngine.ts');
const { SUPPORTED_PLATFORMS } = await jiti.import('../src/models/platform-registry.ts');
const { SYNC_OPTIONS } = await jiti.import('../src/models/constants.ts');
const { FETCH_OPTIONS } = await jiti.import('../src/models/constantsFetch.ts');

for (const [type, Engine] of [['Sync', ScriptEngine], ['Fetch', FetchScriptEngine]]) {
	test(`${type} 9平台标准模板往返语义一致`, () => {
		for (const platform of SUPPORTED_PLATFORMS) {
			const rootField = (type === 'Sync' ? SYNC_OPTIONS : FETCH_OPTIONS).find((option) => option.level === 'Root' && option.platforms.includes(platform))?.name;
			const root = { [rootField]: 'literal' };
			const option = (type === 'Sync' ? SYNC_OPTIONS : FETCH_OPTIONS).find((item) => item.level === 'Vault' && (item.platforms.length === 0 || item.platforms.includes(platform)));
			const field = option?.name;
			const value = option?.valueType === 'object' ? { text: '值 } /* 注释 */' } : option?.valueType === 'array' ? ['值 }'] : option?.valueType === 'boolean' ? true : option?.valueType === 'number' ? 2 : '值 } /* 注释 */';
			const vault = { [field]: value };
			const folders = type === 'Sync' ? [{ folderName: '笔记 }', customFlag: true }] : [{ targetFolderPath: '笔记 }', customFlag: true }];
			const generated = Engine.generate(platform, root, vault, folders);
			const result = Engine.parse(generated);
			assert.equal(result.ok, true, `${platform}: ${result.error}`);
			assert.deepEqual(result.rootSettings, root);
			assert.equal(JSON.stringify(result.vaultSettings[field]), JSON.stringify(vault[field]));
			assert.equal(result.folderSettings[0].customFlag, true);
			assert.equal(Engine.generate(platform, result.rootSettings, result.vaultSettings, result.folderSettings), generated);
		}
	});
}

test('Sync/Fetch 混用被拒绝且不返回部分配置', () => {
	const script = FetchScriptEngine.generate('Notion', { apiKey: 'x' }, {}, []);
	const result = ScriptEngine.parse(script);
	assert.equal(result.ok, false);
	assert.equal(result.code, 'TYPE_MISMATCH');
	assert.deepEqual(result.rootSettings, {});
});
