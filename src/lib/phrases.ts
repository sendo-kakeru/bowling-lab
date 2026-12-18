import { loadDefaultJapaneseParser } from "budoux";

const parser = loadDefaultJapaneseParser();

/** 文を文節で分ける（BudouX）。半角の空白は文節の中に残る */
export function splitPhrases({ text }: { text: string }): string[] {
	return parser.parse(text);
}
