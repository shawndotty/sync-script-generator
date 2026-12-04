import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { ScriptEngine } = await jiti.import('../src/processors/ScriptEngine.ts');
const { FetchScriptEngine } = await jiti.import('../src/processors/FetchScriptEngine.ts');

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
				assert.ok(script.includes(`await tp.user.ObSync${platform}(`));
				assert.ok(script.includes(`app.plugins.plugins["${executor === 'IOTO' ? 'ioto-settings' : 'ob-sync-with-mdb'}"]`));
			}
		});
	}
}

test('WPS Sync 空 Token 引用已声明变量，Fetch 包含 fetchOnly', () => {
	assert.match(ScriptEngine.generate('WPS', {}, {}, []), /accessToken: `\$\{wpsUserTokenForSync\}`/);
	assert.match(FetchScriptEngine.generate('Notion', {}, {}, []), /\{fetchOnly: true\}/);
});
