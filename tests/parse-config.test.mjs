import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { ScriptEngine } = await jiti.import('../src/processors/ScriptEngine.ts');
const { FetchScriptEngine } = await jiti.import('../src/processors/FetchScriptEngine.ts');

const wrap = (type, body) => `<%*\nconst airtable = ${body};\nawait tp.user.ObSyncAirtable(tp, this.app, airtable${type === 'fetch' ? ', {fetchOnly: true}' : ''});\n_%>`;

test('导入配置绝不执行表达式（无害全局计数器探针）', () => {
	globalThis.__ssgProbe = 0;
	for (const Engine of [ScriptEngine, FetchScriptEngine]) {
		const script = wrap('sync', '{ apiKey: (globalThis.__ssgProbe++, "x") }');
		Engine.parse(script);
		assert.equal(globalThis.__ssgProbe, 0, '解析执行了配置表达式');
	}
	delete globalThis.__ssgProbe;
});

test('字符串、注释中的括号不截断配置', () => {
	const script = wrap('sync', '{ apiKey: "} // [", syncSettings: { note: "/* } */" }, tables: [{ folderName: "}" }] }');
	const result = ScriptEngine.parse(script);
	assert.equal(result.rootSettings.apiKey, '} // [');
	assert.equal(result.vaultSettings.note, '/* } */');
	assert.equal(result.folderSettings[0].folderName, '}');
});

test('损坏配置失败关闭，不返回部分成功', () => {
	const result = ScriptEngine.parse(wrap('sync', '{ apiKey: "x", syncSettings: [], tables: "bad" }'));
	assert.equal(result.ok, false);
	assert.equal(result.rootSettings.apiKey, undefined);
});
