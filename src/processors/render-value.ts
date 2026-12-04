const TEMPLATE_LITERAL = /^`(?:\\.|[^`\\])*`$/;

/** 解析层对带插值的模板字符串保留反引号原文（parse-config.ts:97），这里保证幂等。 */
export function renderStringValue(value: string): string {
	if (TEMPLATE_LITERAL.test(value) && /\$\{/.test(value)) return value;
	if (/\$\{/.test(value)) return "`" + value + "`";
	return JSON.stringify(value);
}
