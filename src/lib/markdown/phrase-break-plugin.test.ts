import { markdownToHtml } from "satteri";
import { describe, expect, test } from "vitest";
import { phraseBreakPlugin } from "./phrase-break-plugin.ts";

const toHtml = (markdown: string): string =>
	markdownToHtml(markdown, { hastPlugins: [phraseBreakPlugin] }).html.trim();

describe("phraseBreakPlugin", () => {
	test("見出しの文節の間に <wbr> を挟む", () => {
		expect(toHtml("## よくある自宅練習は物足りない")).toBe(
			"<h2>よく<wbr>ある<wbr>自宅練習は<wbr>物足りない</h2>",
		);
	});

	test("強調の中も分け、コードは分けない", () => {
		expect(toHtml("### **肘の曲がり**と`elbowBend`")).toBe(
			"<h3><strong>肘の<wbr>曲がり</strong>と<code>elbowBend</code></h3>",
		);
	});

	test("英字だけの見出しと、見出しでない文は変えない", () => {
		expect(toHtml("# Hello, Sendo Bowling Lab")).toBe(
			"<h1>Hello, Sendo Bowling Lab</h1>",
		);
		expect(toHtml("よくある自宅練習は物足りない")).toBe(
			"<p>よくある自宅練習は物足りない</p>",
		);
	});
});
