import { describe, expect, test } from "vitest";
import { buildLinkCards, readPageTitle } from "./link-cards-plan.ts";

describe("buildLinkCards", () => {
	test("取れたタイトル、なければ前回のタイトルを載せ、どちらもない URL は載せない", () => {
		expect(
			buildLinkCards({
				pages: [
					{ title: "新しい", url: "https://example.com/changed" },
					{ title: undefined, url: "https://example.com/failed" },
					{ title: undefined, url: "https://example.com/unknown" },
				],
				previous: {
					"https://example.com/changed": { title: "古い" },
					"https://example.com/failed": { title: "前回" },
				},
			}),
		).toEqual({
			"https://example.com/changed": { title: "新しい" },
			"https://example.com/failed": { title: "前回" },
		});
	});

	test("もう書かれていない URL は消える", () => {
		expect(
			buildLinkCards({
				pages: [{ title: "A", url: "https://example.com/a" }],
				previous: { "https://example.com/removed": { title: "消した" } },
			}),
		).toEqual({ "https://example.com/a": { title: "A" } });
	});

	test("URL の順に並べる", () => {
		const cards = buildLinkCards({
			pages: [
				{ title: "C", url: "https://example.com/c" },
				{ title: undefined, url: "https://example.com/a" },
				{ title: "B", url: "https://example.com/b" },
			],
			previous: { "https://example.com/a": { title: "A" } },
		});

		expect(Object.keys(cards)).toEqual([
			"https://example.com/a",
			"https://example.com/b",
			"https://example.com/c",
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
				url: "https://example.com/a",
			}),
		).toBe(title);
	});

	test.each([
		[
			"英語",
			"Ema Iwazawa (&#064;iwazawa_e) &#x2022; Instagram photos and videos",
			"Ema Iwazawa (@iwazawa_e)",
		],
		[
			"日本語",
			"Ema Iwazawa(&#064;iwazawa_e) &#x2022; Instagram写真と動画",
			"Ema Iwazawa(@iwazawa_e)",
		],
		["いないユーザー", "Instagram", undefined],
		["ログインの画面", "Login &#x2022; Instagram", undefined],
		[
			"ほかのユーザー",
			"Ema (&#064;iwazawa) &#x2022; Instagram photos and videos",
			undefined,
		],
	])(
		"Instagram のユーザーページは (@ユーザー名) までを返す: %s",
		(_, ogTitle, title) => {
			expect(
				readPageTitle({
					body: new TextEncoder().encode(
						`<meta property="og:title" content="${ogTitle}">`,
					),
					contentType: "text/html; charset=utf-8",
					url: "https://www.instagram.com/iwazawa_e/",
				}),
			).toBe(title);
		},
	);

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

		expect(
			readPageTitle({ body, contentType, url: "https://example.com/a" }),
		).toBe("ボウリング");
	});

	test("文字コードが分からず文字化けするタイトルは、返さずに投げる", () => {
		const body = Buffer.concat([
			Buffer.from("<title>"),
			Buffer.from(BOWLING_SHIFT_JIS),
			Buffer.from("</title>"),
		]);

		expect(() =>
			readPageTitle({
				body,
				contentType: "text/html",
				url: "https://example.com/a",
			}),
		).toThrow("文字コードが分からない");
	});
});
