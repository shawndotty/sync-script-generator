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

	test(`${type} 模板字面量 Folder 生成恰好一层反引号`, () => {
		const pathKey = type === 'Sync' ? 'folderName' : 'targetFolderPath';
		const literal = type === 'Sync' ? '`${inputFolder}`' : '`${outcomeFolder}/IOTO-Docs`';
		for (const platform of SUPPORTED_PLATFORMS) {
			const generated = Engine.generate(platform, {}, {}, [{ [pathKey]: literal }]);
			assert.ok(generated.includes(`${pathKey}: ${literal}`), `${platform}: 未生成单反引号字面量`);
			assert.ok(!generated.includes(`${pathKey}: \`\``), `${platform}: 出现双反引号`);
			assert.ok(!generated.includes(`${pathKey}: "${literal.slice(1, -1)}"`), `${platform}: 回退为双引号普通字符串`);
		}
	});

	test(`${type} 模板字面量可二次 parse 且生成幂等`, () => {
		const pathKey = type === 'Sync' ? 'folderName' : 'targetFolderPath';
		const literal = type === 'Sync' ? '`${inputFolder}`' : '`${outcomeFolder}/IOTO-Docs`';
		for (const platform of SUPPORTED_PLATFORMS) {
			const generated = Engine.generate(platform, {}, {}, [{ [pathKey]: literal }]);
			const parsed = Engine.parse(generated);
			assert.equal(parsed.ok, true, `${platform}: ${parsed.error}`);
			assert.equal(parsed.folderSettings[0][pathKey], literal, `${platform}: 二次 parse 值被改写`);
			const regenerated = Engine.generate(platform, parsed.rootSettings, parsed.vaultSettings, parsed.folderSettings);
			assert.equal(regenerated, generated, `${platform}: 二次生成不幂等`);
		}
	});

	test(`${type} 裸插值兼容且普通字符串仍走 JSON.stringify`, () => {
		const pathKey = type === 'Sync' ? 'folderName' : 'targetFolderPath';
		const literal = type === 'Sync' ? '`${inputFolder}`' : '`${outcomeFolder}/IOTO-Docs`';
		for (const platform of SUPPORTED_PLATFORMS) {
			const bare = literal.slice(1, -1);
			const bareGenerated = Engine.generate(platform, {}, {}, [{ [pathKey]: bare }]);
			assert.ok(bareGenerated.includes(`${pathKey}: ${literal}`), `${platform}: 裸插值未补单反引号`);
			const bareParsed = Engine.parse(bareGenerated);
			assert.equal(bareParsed.ok, true, `${platform}: ${bareParsed.error}`);
			const plain = '笔记 } /* 注释 */';
			const plainGenerated = Engine.generate(platform, {}, {}, [{ [pathKey]: plain }]);
			assert.ok(plainGenerated.includes(`${pathKey}: ${JSON.stringify(plain)}`), `${platform}: 普通字符串未走 JSON.stringify`);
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
