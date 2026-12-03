/**
 * `graphToMermaid` 纯函数用例：骨架、箭头方向、隐形布局约束与标签转义。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, { moduleCache: false });
const { graphToMermaid } = await jiti.import('../src/utils/mermaid.ts');

test('空图仍输出 flowchart 骨架与样式类', () => {
	const out = graphToMermaid({ nodes: [], edges: [] });
	assert.match(out, /^```mermaid\nflowchart LR/);
	assert.match(out, /subgraph Obsidian_Vault\[Obsidian Vault\]/);
	assert.match(out, /classDef highlight/);
	assert.match(out, /classDef dim/);
	assert.match(out, /```$/);
});

test('upload / download / both 三种边的箭头方向正确', () => {
	const graph = {
		nodes: [
			{ id: 'folder:A', type: 'folder', label: 'A' },
			{ id: 'remote:Airtable:b/t', type: 'remote', label: 'b/t' },
			{ id: 'remote:Vika:v', type: 'remote', label: 'v' },
		],
		edges: [
			{
				from: 'folder:A',
				to: 'remote:Airtable:b/t',
				direction: 'upload',
				platform: 'Airtable',
			},
			{
				from: 'remote:Vika:v',
				to: 'folder:A',
				direction: 'download',
				platform: 'Vika',
			},
			{
				from: 'folder:A',
				to: 'remote:Airtable:b/t',
				direction: 'both',
				platform: 'Airtable',
			},
		],
	};
	const out = graphToMermaid(graph);
	assert.match(out, /folder_A --> remote_Airtable_b_t/);
	assert.match(out, /remote_Vika_v --> folder_A/);
	assert.match(out, /folder_A <--> remote_Airtable_b_t/);
	// 隐形布局约束不产生可见边，不影响 edge 索引对应
	assert.match(out, /folder_A ~~~ remote_Airtable_b_t/);
});

test('label 中的双引号被转义', () => {
	const out = graphToMermaid({
		nodes: [{ id: 'folder:X', type: 'folder', label: 'say "hi"' }],
		edges: [],
	});
	assert.match(out, /say \\"hi\\"/);
});
