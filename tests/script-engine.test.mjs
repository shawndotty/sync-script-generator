import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { ScriptEngine } = await jiti.import('../src/processors/ScriptEngine.ts');
const { FetchScriptEngine } = await jiti.import('../src/processors/FetchScriptEngine.ts');
const { getExecutionMethodName } = await jiti.import('../src/models/platform-registry.ts');

const platforms = ['Airtable', 'Feishu', 'Vika', 'Lark', 'WPS', 'Ding', 'Baserow', 'NocoDB', 'Notion'];
for (const [kind, Engine] of [['Sync', ScriptEngine], ['Fetch', FetchScriptEngine]]) {
	for (const executor of ['IOTO', 'obSyncWithMDB']) {
		test(`${kind} 9平台×${executor}：引用变量均已声明`, () => {
			for (const platform of platforms) {
				const script = Engine.generate(platform, {}, {}, [], executor);
				const declared = new Set([...script.matchAll(/const \{([^}]+)\}/g)]
					.flatMap((match) => match[1].split(',').map((name) => name.trim())));
				const refs = [...script.matchAll(/\$\{(\w+)\}/g)].map((match) => match[1]);
				for (const ref of refs) assert.ok(declared.has(ref), `${platform} 未声明 ${ref}`);
				assert.ok(script.includes(`await tp.user.${getExecutionMethodName(platform)}(`));
				assert.ok(script.includes(`app.plugins.plugins["${executor === 'IOTO' ? 'ioto-settings' : 'ob-sync-with-mdb'}"]`));
			}
		});
	}
}

test('WPS Sync 用 CLI 路径且无令牌变量，Fetch 含 fetchOnly 与 ObSyncWps', () => {
	const sync = ScriptEngine.generate('WPS', {}, {}, []);
	assert.ok(sync.includes('wpsCliPath: `${wpsCliPath || ""}`'), 'WPS Root 应带空值回退');
	assert.ok(!sync.includes('wpsUserTokenFor') && !sync.includes('accessToken:'), '不应残留令牌变量');
	assert.ok(sync.includes('await tp.user.ObSyncWps('), '调用名应为 ObSyncWps');
	const fetch = FetchScriptEngine.generate('WPS', {}, {}, []);
	assert.ok(fetch.includes('{fetchOnly: true}'), 'Fetch 保留 fetchOnly');
	assert.ok(fetch.includes('await tp.user.ObSyncWps('));
	assert.ok(!fetch.includes('wpsUserTokenFor'));
});
