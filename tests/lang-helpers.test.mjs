/**
 * `lang/helpers.ts` 的 `t()` 语言选择与回退行为。
 *
 * 本插件 `localeMap` 只登记 en / zh-cn / zh-tw（与 text-popup 不同），所以：
 * - zh-hk / zh-mo 不在表内，实测回退英文，不照抄 text-popup 的「归一到繁体」断言。
 * - en-gb / ja / fr 等未登记语言一律走英文兜底。
 * 断言的是「返回对应词典原值或 en 兜底值」，而不是翻译文案本身是否相异，
 * 避免词典微调时假绿。桩重导出真实 moment，语言代码归一化是真的被验到。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { createJiti } from 'jiti';

const jiti = createJiti(import.meta.url, {
	moduleCache: false,
	alias: { obsidian: new URL('./stubs/obsidian.mjs', import.meta.url).pathname },
});
const { moment } = await jiti.import('obsidian');
const { t } = await jiti.import('../src/lang/helpers.ts');
const en = (await jiti.import('../src/lang/locale/en.ts')).default;
const zhCN = (await jiti.import('../src/lang/locale/zh-cn.ts')).default;
const zhTW = (await jiti.import('../src/lang/locale/zh-tw.ts')).default;

const KEY = 'ACCESS_TOKEN_ROOT_WPS_TITLE';

/** 在指定语言下取文案；用完复位 en，避免用例之间互相影响。 */
function tIn(locale, key = KEY) {
	moment.locale(locale);
	const value = t(key);
	moment.locale('en');
	return value;
}

test('英文取得英文词典原值', () => {
	assert.equal(tIn('en'), en[KEY]);
});

test('简繁各自取对应词典值，缺键时由 en 兜底', () => {
	assert.equal(tIn('zh-cn'), zhCN[KEY] ?? en[KEY]);
	assert.equal(tIn('zh-tw'), zhTW[KEY] ?? en[KEY]);
});

test('Obsidian 实际使用的 zh-TW 大小写形态走繁体', () => {
	assert.equal(tIn('zh-TW'), tIn('zh-tw'));
});

test('未登记的语言回退英文（含 zh-hk，本插件 localeMap 未登记）', () => {
	assert.equal(tIn('ja'), en[KEY]);
	assert.equal(tIn('fr'), en[KEY]);
	assert.equal(tIn('zh-hk'), en[KEY]);
});

test('带地区的英文变体回退英文', () => {
	assert.equal(tIn('en-gb'), en[KEY]);
});

test('三语下已知键均返回非空字符串', () => {
	for (const locale of ['en', 'zh-cn', 'zh-tw']) {
		const value = tIn(locale);
		assert.equal(typeof value, 'string', `${locale} 应为字符串`);
		assert.notEqual(value.trim(), '', `${locale} 不应为空`);
	}
});
