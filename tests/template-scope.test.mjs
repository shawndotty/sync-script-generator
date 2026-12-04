/**
 * 导入模板范围过滤：文件名语义 = 平台 + 工具 + `-TP-`。
 * 纯函数测试，不依赖 obsidian 桩。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false });
const { matchTemplateScope } = await jiti.import('../src/models/template-scope.ts');

const sync = (platform) => ({ platform, type: 'Sync' });
const fetch = (platform) => ({ platform, type: 'Fetch' });

test('Sync + Airtable 命中自建与默认模板', () => {
	for (const name of ['My-TP-OBSyncAirtable', 'JL-TP-OBSyncAirtable']) {
		assert.equal(matchTemplateScope(name, sync('Airtable')), true, name);
	}
});

test('Fetch + Airtable 只认 Fetch 模板', () => {
	assert.equal(matchTemplateScope('My-TP-OBFetchAirtable', fetch('Airtable')), true);
	assert.equal(matchTemplateScope('My-TP-OBSyncAirtable', fetch('Airtable')), false);
});

test('平台维度生效', () => {
	assert.equal(matchTemplateScope('My-TP-OBSyncFeishu', sync('Feishu')), true);
	assert.equal(matchTemplateScope('My-TP-OBSyncAirtable', sync('Feishu')), false);
});

test('缺 -TP- 不命中', () => {
	assert.equal(matchTemplateScope('MyOBSyncAirtable', sync('Airtable')), false);
});

test('无模板平台在 Sync/Fetch 下均为空结果', () => {
	const templates = [
		'My-TP-OBSyncAirtable', 'My-TP-OBSyncFeishu', 'My-TP-OBSyncVika',
		'My-TP-OBFetchAirtable', 'My-TP-OBFetchFeishu', 'My-TP-OBFetchVika',
		'JL-TP-OBSyncAirtable', 'TP-OBSyncAirtable',
	];
	for (const platform of ['Lark', 'NocoDB', 'WPS']) {
		for (const scope of [sync(platform), fetch(platform)]) {
			for (const name of templates) {
				assert.equal(matchTemplateScope(name, scope), false, `${name} / ${scope.platform}-${scope.type}`);
			}
		}
	}
});
