import { describe, expect, test } from "vitest";
import {
	mergeTitles,
	readPageTitle,
	urlsWithoutTitle,
} from "./link-cards-plan.ts";

describe("urlsWithoutTitle", () => {
	test("JSON にない URL と title が空の URL だけを、書いた順に 1 回ずつ返す", () => {
		expect(
			urlsWithoutTitle({
				cards: {
					"https://example.com/empty": { title: "" },
					"https://example.com/titled": { title: "書いてある" },
				},
				urls: [
					"https://example.com/new",
					"https://example.com/titled",
					"https://example.com/empty",
					"https://example.com/new",
				],
			}),
		).toEqual(["https://example.com/new", "https://example.com/empty"]);
	});
});

describe("mergeTitles", () => {
	test("書いてあるタイトルは変えない", () => {
		const cards = { "https://example.com/a": { title: "手で書いた" } };

		expect(
			mergeTitles({
				cards,
				pages: [{ title: "取れた", url: "https://example.com/a" }],
			}),
		).toEqual(cards);
		expect(
			mergeTitles({
				cards,
				pages: [{ title: undefined, url: "https://example.com/a" }],
			}),
		).toEqual(cards);
	});

	test("取れたタイトルを足し、取れなかったものは空にして、URL の順に並べる", () => {
		const merged = mergeTitles({
			cards: {
				"https://example.com/a": { title: "" },
				"https://example.com/c": { title: "手で直した" },
			},
			pages: [
				{ title: undefined, url: "https://example.com/d" },
				{ title: "B", url: "https://example.com/b" },
				{ title: "A", url: "https://example.com/a" },
			],
		});

		expect(Object.entries(merged)).toEqual([
			["https://example.com/a", { title: "A" }],
			["https://example.com/b", { title: "B" }],
			["https://example.com/c", { title: "手で直した" }],
			["https://example.com/d", { title: "" }],
		]);
	});
});

describe("readPageTitle", () => {
	test.each([
		[
			"og:title を <title> より優先する",
			'<meta property="og:title" content="投げ方"><title>投げ方 | ボウリング部</title>',
			"投げ方",
		],
		[
			"og:title が空なら <title> を使う",
			'<meta property="og:title" content=" "><title>投げ方</title>',
			"投げ方",
		],
		["文字参照を戻す", "<title>A &amp; B &#12354;</title>", "A & B あ"],
		[
			"改行と続いた空白を 1 つに詰め、前後は除く",
			"<title>\n  レーンの\n  オイル\n</title>",
			"レーンの オイル",
		],
		["どちらもなければ undefined", "<h1>投げ方</h1>", undefined],
		["<title> が空なら undefined", "<title> </title>", undefined],
		[
			"SVG の <title> は絵の名前なので使わない",
			"<svg><title>虫めがね</title></svg>",
			undefined,
		],
	])("%s", (_, html, title) => {
		expect(
			readPageTitle({
				body: new TextEncoder().encode(html),
				contentType: "text/html; charset=utf-8",
			}),
		).toBe(title);
	});

	const BOWLING_SHIFT_JIS = [
		0x83, 0x7b, 0x83, 0x45, 0x83, 0x8a, 0x83, 0x93, 0x83, 0x4f,
	];
	const BOWLING_EUC_JP = [
		0xa5, 0xdc, 0xa5, 0xa6, 0xa5, 0xea, 0xa5, 0xf3, 0xa5, 0xb0,
	];
	const BOWLING_UTF_8 = [...new TextEncoder().encode("ボウリング")];

	test.each([
		[
			"<meta charset> だけ",
			"text/html",
			'<meta charset="Shift_JIS">',
			BOWLING_SHIFT_JIS,
		],
		[
			"<meta http-equiv> だけ",
			"text/html",
			'<meta http-equiv="Content-Type" content="text/html; charset=Shift_JIS">',
			BOWLING_SHIFT_JIS,
		],
		[
			"<meta charset> がページの先頭から離れている",
			"text/html",
			`<!--${"-".repeat(2000)}--><meta charset="Shift_JIS">`,
			BOWLING_SHIFT_JIS,
		],
		["Content-Type", "text/html; charset=EUC-JP", "", BOWLING_EUC_JP],
		[
			"食い違っていれば Content-Type",
			"text/html; charset=EUC-JP",
			'<meta charset="utf-8">',
			BOWLING_EUC_JP,
		],
		["どこにもなければ UTF-8", null, "", BOWLING_UTF_8],
	])("文字コードを決める: %s", (_, contentType, meta, title) => {
		const body = Buffer.concat([
			Buffer.from(`${meta}<title>`),
			Buffer.from(title),
			Buffer.from("</title>"),
		]);

		expect(readPageTitle({ body, contentType })).toBe("ボウリング");
	});

	test("文字コードが分からず文字化けするタイトルは、返さずに投げる", () => {
		const body = Buffer.concat([
			Buffer.from("<title>"),
			Buffer.from(BOWLING_SHIFT_JIS),
			Buffer.from("</title>"),
		]);

		expect(() => readPageTitle({ body, contentType: "text/html" })).toThrow(
			"文字コードが分からない",
		);
	});
});
