import {
	mkdirSync,
	mkdtempSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type HastPluginDefinition, markdownToHtml } from "satteri";
import { afterEach, describe, expect, test } from "vitest";
import { MEDIA_ORIGIN } from "../../consts.ts";
import { getExcerpt } from "../content/post.ts";
import { CAT_IMAGE, MANIFEST } from "../test-helpers.ts";
import { embedPlugin } from "./embed.ts";
import { createLinkCardPlugin, findExternalUrls } from "./link-card-plugin.ts";

const CARDS_PATH = "src/data/link-cards.json";
const HELLO_PATH = "src/content/posts/hello.md";

const toPost = ({
	body = "本文",
	frontmatter = [],
	title = "はじめに",
}: {
	body?: string;
	frontmatter?: string[];
	title?: string;
}): string =>
	[
		"---",
		`title: ${title}`,
		"publishedAt: 2026-11-30",
		...frontmatter,
		"---",
		"",
		body,
	].join("\n");

const toCards = (titles: Record<string, string>): string =>
	JSON.stringify(
		Object.fromEntries(
			Object.entries(titles).map(([url, title]) => [url, { title }]),
		),
	);

const FILES = {
	[CARDS_PATH]: toCards({
		"https://example.com/%E6%97%A5%E6%9C%AC?q=%E3%81%82": "日本のページ",
		"https://example.com/a": "Example",
		"https://example.com/symbols": "レーン & <b>オイル</b>",
		"https://www.instagram.com/iwazawa_e/": "Ema Iwazawa (@iwazawa_e)",
	}),
	[HELLO_PATH]: toPost({}),
};

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) {
		rmSync(root, { force: true, recursive: true });
	}
});

function writeRoot({
	files = {},
}: {
	files?: Record<string, string>;
} = {}): string {
	const root = mkdtempSync(join(tmpdir(), "link-card-"));
	roots.push(root);
	for (const [path, text] of Object.entries({ ...FILES, ...files })) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	return root;
}

const createPlugin = ({ root }: { root: string }): HastPluginDefinition =>
	createLinkCardPlugin({ manifest: MANIFEST, root });

async function toHtml({
	markdown,
	plugins,
}: {
	markdown: string;
	plugins: HastPluginDefinition[];
}): Promise<string> {
	const { html } = await markdownToHtml(markdown, {
		fileURL: pathToFileURL("src/content/posts/sample.md"),
		hastPlugins: plugins,
	});
	return html.trim();
}

const render = ({
	files,
	markdown,
}: {
	files?: Record<string, string>;
	markdown: string;
}): Promise<string> =>
	toHtml({ markdown, plugins: [createPlugin({ root: writeRoot({ files }) })] });

describe("createLinkCardPlugin", () => {
	test("外部サイトの URL だけの行を、タイトルとドメインのカードにする", async () => {
		expect(await render({ markdown: "https://example.com/a" })).toBe(
			'<a class="link-card" href="https://example.com/a"><span class="link-card-body"><span class="link-card-title">Example</span><span class="link-card-meta">example.com</span></span></a>',
		);
	});

	test("日本語を含む URL は、エンコードした形で JSON から引く", async () => {
		const html = await render({ markdown: "https://example.com/日本?q=あ" });

		expect(html).toContain(
			'<a class="link-card" href="https://example.com/%E6%97%A5%E6%9C%AC?q=%E3%81%82">',
		);
		expect(html).toContain("日本のページ");
	});

	test("タイトルの記号を HTML として読ませない", async () => {
		expect(await render({ markdown: "https://example.com/symbols" })).toContain(
			"レーン &amp; &lt;b",
		);
	});

	test("JSON にタイトルのない外部サイトの URL は、リンクのまま残す", async () => {
		expect(await render({ markdown: "https://example.com/x" })).toBe(
			'<p><a href="https://example.com/x">https://example.com/x</a></p>',
		);
	});

	test.each([
		"https://www.instagram.com/iwazawa_e/",
		"https://instagram.com/iwazawa_e",
		"http://www.instagram.com/Iwazawa_E",
		"https://www.instagram.com/iwazawa_e/?igsh=abc#a",
	])(
		"Instagram のユーザーページ %s は、決まった URL のカードにする",
		async (markdown) => {
			expect(await render({ markdown })).toBe(
				'<a class="link-card" href="https://www.instagram.com/iwazawa_e/"><span class="link-card-body"><span class="link-card-title">Ema Iwazawa (@iwazawa_e)</span><span class="link-card-meta">www.instagram.com</span></span></a>',
			);
		},
	);

	test("このサイトの記事を、タイトル、公開日、既定の画像のカードにする", async () => {
		const html = await render({
			markdown: "https://bowling.sendo.page/posts/hello",
		});

		expect(html).toMatch(/^<a class="link-card" href="\/posts\/hello"><img /);
		expect(html).toContain('<span class="link-card-title">はじめに</span>');
		expect(html).toContain('<span class="link-card-meta">2026.11.30</span>');
		expect(html).toMatch(/ src="\/thumbnails\/ball-[a-z]+\.svg"/);
		expect(html).toContain(' alt=""');
		expect(html).not.toContain("<p>");
	});

	test.each([
		[
			"フロントマターの thumbnail",
			{ frontmatter: ["thumbnail: media:2026/kyoto/cat.jpg"] },
		],
		["本文の最初の画像", { body: "![](media:2026/kyoto/cat.jpg)" }],
	])("%s があれば、288px 角の切り抜きを出す", async (_, post) => {
		const html = await render({
			files: { [HELLO_PATH]: toPost(post) },
			markdown: "https://bowling.sendo.page/posts/hello",
		});

		expect(html).toContain(
			` src="${MEDIA_ORIGIN}/cdn-cgi/image/width=288,height=288,fit=cover,format=auto/${CAT_IMAGE.key}"`,
		);
		expect(html).toContain(' width="288"');
		expect(html).toContain(' height="288"');
	});

	test.each([
		["http://bowling.sendo.page/posts/hello", "/posts/hello"],
		["https://bowling.sendo.page/posts/hello/", "/posts/hello"],
		["https://bowling.sendo.page/posts/hello?utm_source=x", "/posts/hello"],
		["https://bowling.sendo.page/posts/hello#a", "/posts/hello#a"],
		["http://bowling.sendo.page/posts/hello/?utm_source=x#a", "/posts/hello#a"],
	])("%s は %s へのカードにする", async (markdown, href) => {
		const html = await render({ markdown });

		expect(html).toContain(`<a class="link-card" href="${href}">`);
		expect(html).toContain("はじめに");
	});

	test.each([
		["文中の URL", "詳しくは https://example.com/a を見て"],
		["リンク記法", "[例](https://example.com/a)"],
		["インラインコード", "`https://example.com/a`"],
		["コードブロック", "```\nhttps://example.com/a\n```"],
		["引用の中", "> https://example.com/a"],
		["リストの中", "- https://example.com/a"],
		["続けた 2 行の URL", "https://example.com/a\nhttps://example.com/a"],
	])("%s はカードにしない", async (_, markdown) => {
		expect(await render({ markdown })).not.toContain("link-card");
	});

	test.each([
		"https://www.instagram.com/",
		"https://www.instagram.com/explore/tags/bowling/",
		"https://www.instagram.com/stories/iwazawa_e/123/",
		"mailto:a@example.com",
		"https://bowling.sendo.page/",
		"https://bowling.sendo.page/memos",
		"https://bowling.sendo.page/posts",
		"https://bowling.sendo.page/posts/page/2",
	])("%s だけの行は、JSON に載っていてもリンクのまま残す", async (url) => {
		const html = await render({
			files: { [CARDS_PATH]: toCards({ [url]: "タイトル" }) },
			markdown: `<${url}>`,
		});

		expect(html).toContain("<a href=");
		expect(html).not.toContain("link-card");
	});

	test.each([
		["後", (card: HastPluginDefinition) => [embedPlugin, card]],
		["前", (card: HastPluginDefinition) => [card, embedPlugin]],
	])("埋め込みの%sに置いても、動画と投稿は埋め込みになる", async (_, order) => {
		const html = await toHtml({
			markdown:
				"https://youtu.be/dQw4w9WgXcQ\n\nhttps://www.instagram.com/reel/C1a2B3c4D5e/",
			plugins: order(createPlugin({ root: writeRoot() })),
		});

		expect(html.match(/<iframe/g)).toHaveLength(2);
		expect(html).not.toContain("link-card");
	});

	test.each([
		[
			"ない記事",
			"https://bowling.sendo.page/posts/nope",
			"リンク先の記事 src/content/posts/nope.md がない",
		],
		[
			"大文字と小文字の違う記事（macOS ではファイルを開けてしまう）",
			"https://bowling.sendo.page/posts/Hello",
			"リンク先の記事 src/content/posts/Hello.md がない",
		],
		[
			"下書き",
			"https://bowling.sendo.page/posts/_k3f9",
			"リンク先の記事 src/content/posts/_k3f9.md は下書き。公開するまでカードにできない",
		],
		[
			"フロントマターの正しくない記事",
			"https://bowling.sendo.page/posts/broken",
			"src/content/posts/broken.md: フロントマターが正しくない",
		],
	])(
		"%s は、書いたファイルと直すところを添えて投げる",
		async (_, markdown, message) => {
			await expect(
				render({
					files: {
						"src/content/posts/_k3f9.md": toPost({}),
						"src/content/posts/broken.md": toPost({ title: '""' }),
					},
					markdown,
				}),
			).rejects.toThrow(`src/content/posts/sample.md: ${message}`);
		},
	);

	test.each([
		["JSON として読めない", '{ "https://example.com/a": '],
		["title がない", '{ "https://example.com/a": {} }'],
		["title が空", '{ "https://example.com/a": { "title": "" } }'],
		[
			"知らない項目がある",
			'{ "https://example.com/a": { "title": "a", "image": "b" } }',
		],
	])(
		"link-cards.json が%sなら、そのファイルを添えて投げる",
		async (_, json) => {
			await expect(
				render({
					files: { [CARDS_PATH]: json },
					markdown: "https://example.com/a",
				}),
			).rejects.toThrow(
				"src/content/posts/sample.md: src/data/link-cards.json",
			);
		},
	);

	test("関係のない記事と下書きのフロントマターが壊れていても、ほかのカードは出る", async () => {
		const html = await render({
			files: {
				"src/content/posts/_draft.md": '---\ntitle: ""\n---\n',
				"src/content/posts/broken.md": '---\ntitle: "閉じていない\n---\n',
			},
			markdown:
				"https://example.com/a\n\nhttps://bowling.sendo.page/posts/hello",
		});

		expect(html.match(/class="link-card"/g)).toHaveLength(2);
	});

	test("JSON のタイトルを直すと、同じプラグインの次の変換に出る", async () => {
		const root = writeRoot();
		const plugins = [createPlugin({ root })];
		const markdown = "https://example.com/a";
		expect(await toHtml({ markdown, plugins })).toContain("Example");

		writeFileSync(
			join(root, CARDS_PATH),
			toCards({ "https://example.com/a": "直したタイトル" }),
		);

		expect(await toHtml({ markdown, plugins })).toContain("直したタイトル");
	});

	test("カードの文は抜粋に入らない", async () => {
		const html = await render({
			markdown:
				"前の段落。\n\nhttps://bowling.sendo.page/posts/hello\n\n後の段落。",
		});

		expect(html).toContain("はじめに");
		expect(getExcerpt({ html })).toBe("前の段落。 後の段落。");
	});
});

// Astro は設定を文字列にして前回と比べ、変わっていたら記事を描画し直す
describe("設定に載る文字列", () => {
	const stringify = ({ root }: { root: string }): string =>
		JSON.stringify(createPlugin({ root }));

	test("何も変わらなければ同じ", () => {
		const root = writeRoot();

		expect(stringify({ root })).toBe(stringify({ root }));
	});

	test.each<[string, (root: string) => void]>([
		[
			"link-cards.json のタイトル",
			(root) =>
				writeFileSync(
					join(root, CARDS_PATH),
					toCards({ "https://example.com/a": "直したタイトル" }),
				),
		],
		[
			"記事の中身",
			(root) =>
				writeFileSync(join(root, HELLO_PATH), toPost({ title: "直した" })),
		],
		[
			"記事のファイル名",
			(root) =>
				renameSync(
					join(root, HELLO_PATH),
					join(root, "src/content/posts/renamed.md"),
				),
		],
	])("%s が変わると変わる", (_, change) => {
		const root = writeRoot();
		const before = stringify({ root });

		change(root);

		expect(stringify({ root })).not.toBe(before);
	});
});

describe("findExternalUrls", () => {
	test("メモ 1 ファイルから、カードになる外部サイトの URL だけを返す", () => {
		const source = [
			"---",
			"# pinned: true",
			"---",
			"",
			"## 2026-11-06 21:14",
			"",
			"- https://example.com/in-list",
			"",
			"https://youtu.be/dQw4w9WgXcQ",
			"",
			"## 2026-11-07 08:00",
			"",
			"https://example.com/日本",
			"",
			"https://bowling.sendo.page/posts/hello",
			"",
		].join("\n");

		expect(findExternalUrls({ source })).toEqual([
			"https://example.com/%E6%97%A5%E6%9C%AC",
		]);
	});

	test("Instagram はユーザーページだけを、書き方によらず同じ URL で返す", () => {
		const source = [
			"https://www.instagram.com/iwazawa_e/",
			"https://instagram.com/Iwazawa_E?igsh=abc",
			"https://www.instagram.com/explore/tags/bowling/",
			"https://www.instagram.com/reel/C1a2B3c4D5e/",
		].join("\n\n");

		expect(findExternalUrls({ source })).toEqual([
			"https://www.instagram.com/iwazawa_e/",
			"https://www.instagram.com/iwazawa_e/",
		]);
	});
});
