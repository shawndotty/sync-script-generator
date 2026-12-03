/**
 * 关系图纯函数用例：`buildSyncGraphFromState` / `buildFetchGraphFromState`。
 * 只覆盖能独立构造的数据函数；ScriptEngine / FetchScriptEngine 属 Obsidian 边界，留给真机。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false });
const {
	buildSyncGraphFromState,
	buildFetchGraphFromState,
} = await jiti.import('../src/models/relationship.ts');

test('普通模式：每个文件夹生成一个 both 边，remote 标签取根目录默认值', () => {
	const graph = buildSyncGraphFromState(
		'Airtable',
		{ defaultBaseID: 'app1', defaultTableID: 'tbl1' },
		[{ folderName: 'Notes' }],
	);
	assert.equal(graph.nodes.length, 2);
	assert.equal(graph.edges.length, 1);
	assert.equal(graph.edges[0].direction, 'both');
	assert.equal(graph.edges[0].from, 'folder:Notes');
	assert.equal(graph.edges[0].to, 'remote:Airtable:app1/tbl1');
});

test('分离模式：上传与下载各一条边，方向分别为 upload / download', () => {
	const graph = buildSyncGraphFromState(
		'Airtable',
		{ defaultBaseID: 'app1', defaultTableID: 'tbl1' },
		[
			{
				folderName: 'Notes',
				separateMode: true,
				downloadBaseID: 'app2',
				downloadTableID: 'tbl2',
			},
		],
	);
	assert.equal(graph.nodes.length, 3);
	assert.equal(graph.edges.length, 2);
	assert.deepEqual(graph.edges.map((e) => e.direction).sort(), ['download', 'upload']);
	assert.ok(graph.edges.some((e) => e.to === 'remote:Airtable:app1/tbl1'));
	assert.ok(graph.edges.some((e) => e.from === 'remote:Airtable:app2/tbl2'));
});

test('重复文件夹去重，不产生重复节点或边', () => {
	const settings = { defaultBaseID: 'app1', defaultTableID: 'tbl1' };
	const graph = buildSyncGraphFromState('Airtable', settings, [
		{ folderName: 'Notes' },
		{ folderName: 'Notes' },
	]);
	assert.equal(graph.nodes.length, 2);
	assert.equal(graph.edges.length, 1);
});

test('fetch 图：远程指向文件夹，direction 为 fetch', () => {
	const graph = buildFetchGraphFromState('Vika', {}, [
		{ targetFolderPath: 'Notes', tableID: 'tblv' },
	]);
	assert.equal(graph.nodes.length, 2);
	assert.equal(graph.edges.length, 1);
	assert.equal(graph.edges[0].direction, 'fetch');
	assert.equal(graph.edges[0].from, 'remote:Vika:tblv');
	assert.equal(graph.edges[0].to, 'folder:Notes');
});

test('空设置返回空图', () => {
	assert.deepEqual(buildSyncGraphFromState('Airtable', {}, []), {
		nodes: [],
		edges: [],
	});
	assert.deepEqual(buildFetchGraphFromState('Airtable', {}, []), {
		nodes: [],
		edges: [],
	});
});
