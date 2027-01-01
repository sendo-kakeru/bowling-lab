import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Element, ElementContent } from "hast";
import {
	defineHastPlugin,
	type HastPluginDefinition,
	type HastVisitorContext,
	markdownToHtml,
} from "satteri";
import { POST_DIR, SITE_ORIGIN } from "../../consts.ts";
import { LINK_CARDS_PATH, readLinkCards } from "../content/link-cards.ts";
import {
	DRAFT_PREFIX,
	LINK_CARD_CLASS,
	parsePostMeta,
} from "../content/post.ts";
import { formatDotDate } from "../date.ts";
import { errorMessage } from "../error.ts";
import type { MediaManifest } from "../media/media-manifest.ts";
import { getThumbnailImage } from "../media/thumbnail.ts";
import { describeFile } from "./describe-file.ts";
import { parseEmbed, readBareUrl } from "./embed.ts";

type CardTarget =
	| {
			kind: "post";
			href: string;
			slug: string;
	  }
	| {
			kind: "external";
			href: string;
			host: string;
	  };

interface CardImage {
	src: string;
	width: number;
	height: number;
}

interface CardContent {
	title: string;
	meta: string;
	image?: CardImage;
}

const SITE_HOST = new URL(SITE_ORIGIN).host;

const INSTAGRAM_HOSTS: ReadonlySet<string> = new Set([
	"instagram.com",
	"www.instagram.com",
]);

const INSTAGRAM_USER_PATH_REGEX = /^\/([\w.]+)\/?$/;

const POST_PATH_REGEX = /^\/posts\/([^/]+)\/?$/;

/** Instagram のユーザーページの URL なら、小文字にしたユーザー名を返す。ほかの URL なら undefined */
export function getInstagramUsername({
	href,
}: {
	href: string;
}): string | undefined {
	const url = new URL(href);
	if (!INSTAGRAM_HOSTS.has(url.host)) return undefined;
	return INSTAGRAM_USER_PATH_REGEX.exec(url.pathname)?.[1]?.toLowerCase();
}

function toCardTarget({ href }: { href: string }): CardTarget | undefined {
	const url = new URL(href);
	if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
	if (parseEmbed({ href })) return undefined;
	if (INSTAGRAM_HOSTS.has(url.host)) {
		const username = getInstagramUsername({ href });
		return username === undefined
			? undefined
			: {
					host: "www.instagram.com",
					href: `https://www.instagram.com/${username}/`,
					kind: "external",
				};
	}
	if (url.host !== SITE_HOST) {
		return { host: url.host, href: url.href, kind: "external" };
	}
	const slug = POST_PATH_REGEX.exec(url.pathname)?.[1];
	return slug === undefined
		? undefined
		: { href: `/posts/${slug}${url.hash}`, kind: "post", slug };
}

function matchCardTarget({
	paragraph,
	ctx,
}: {
	paragraph: Readonly<Element>;
	ctx: HastVisitorContext;
}): CardTarget | undefined {
	const href = readBareUrl({ ctx, paragraph });
	return href === undefined ? undefined : toCardTarget({ href });
}

function listPostFiles({ root }: { root: string }): string[] {
	return globSync(`${POST_DIR}/*.md`, { cwd: root });
}

function readPostContent({
	manifest,
	root,
	slug,
}: {
	manifest: MediaManifest;
	root: string;
	slug: string;
}): CardContent {
	const filePath = `${POST_DIR}/${slug}.md`;
	// existsSync で調べると、macOS では大文字と小文字の違いを見逃し、手元だけ通って CI で落ちる
	if (!listPostFiles({ root }).includes(filePath)) {
		throw new Error(`リンク先の記事 ${filePath} がない`);
	}
	if (slug.startsWith(DRAFT_PREFIX)) {
		throw new Error(
			`リンク先の記事 ${filePath} は下書き。公開するまでカードにできない`,
		);
	}
	const { title, publishedAt, thumbnail } = parsePostMeta({
		filePath,
		manifest,
		source: readFileSync(join(root, filePath), "utf8"),
	});
	const image = getThumbnailImage({ slug, thumbnail });
	return {
		image: image.kind === "crops" ? image.crops.square : image,
		meta: formatDotDate({ date: publishedAt }),
		title,
	};
}

function readExternalContent({
	host,
	href,
	root,
}: {
	host: string;
	href: string;
	root: string;
}): CardContent | undefined {
	const card = readLinkCards({ root })[href];
	return card && { meta: host, title: card.title };
}

function toImage({ image }: { image: CardImage }): Element {
	const { src, width, height } = image;
	return {
		children: [],
		properties: {
			alt: "",
			decoding: "async",
			height,
			loading: "lazy",
			src,
			width,
		},
		tagName: "img",
		type: "element",
	};
}

function toSpan({
	children,
	className,
}: {
	children: ElementContent[];
	className: string;
}): Element {
	return {
		children,
		properties: { className: [className] },
		tagName: "span",
		type: "element",
	};
}

function toCardElement({
	content: { image, meta, title },
	href,
}: {
	content: CardContent;
	href: string;
}): Element {
	const body = toSpan({
		children: [
			toSpan({
				children: [{ type: "text", value: title }],
				className: "link-card-title",
			}),
			toSpan({
				children: [{ type: "text", value: meta }],
				className: "link-card-meta",
			}),
		],
		className: "link-card-body",
	});
	return {
		children: image ? [toImage({ image }), body] : [body],
		properties: { className: [LINK_CARD_CLASS], href },
		tagName: "a",
		type: "element",
	};
}

function digestCardSources({ root }: { root: string }): string {
	const hash = createHash("sha256");
	for (const path of [LINK_CARDS_PATH, ...listPostFiles({ root })]) {
		hash
			.update(path)
			.update("\0")
			.update(readFileSync(join(root, path)))
			.update("\0");
	}
	return hash.digest("hex").slice(0, 16);
}

/**
 * URL だけの行をリンクカードにする。root はリポジトリのルートの絶対パス。
 * タイトルのない外部サイトの URL は、リンクのまま残す。ない記事と下書きの URL は、書いたファイルを添えて投げる
 */
export function createLinkCardPlugin({
	manifest,
	root,
}: {
	manifest: MediaManifest;
	root: string;
}): HastPluginDefinition {
	return defineHastPlugin({
		// Astro は設定を文字列にした値が前回と違うと、描画済みの記事のキャッシュを捨てる。
		// カードの中身になるファイルのハッシュを設定に載せて、タイトルやリンク先の記事を変えたら描画し直させる。
		// satteri は知らないキーを読まない
		cardSources: digestCardSources({ root }),
		element: {
			filter: ["p"],
			visit(node, ctx) {
				const target = matchCardTarget({ ctx, paragraph: node });
				if (target === undefined) return;
				let content: CardContent | undefined;
				try {
					content =
						target.kind === "post"
							? readPostContent({ manifest, root, slug: target.slug })
							: readExternalContent({
									host: target.host,
									href: target.href,
									root,
								});
				} catch (error) {
					throw new Error(
						`${describeFile({ fileURL: ctx.fileURL })}: ${errorMessage({ error })}`,
						{ cause: error },
					);
				}
				if (content === undefined) return;
				ctx.replaceNode(node, toCardElement({ content, href: target.href }));
			},
		},
		name: "link-card",
	});
}

/** 記事かメモの md 1 ファイルから、タイトルがあればカードになる外部サイトの URL（link-cards.json のキー）を書いた順に返す */
export function findExternalUrls({ source }: { source: string }): string[] {
	const urls: string[] = [];
	markdownToHtml(source, {
		hastPlugins: [
			defineHastPlugin({
				element: {
					filter: ["p"],
					visit(node, ctx) {
						const target = matchCardTarget({ ctx, paragraph: node });
						if (target?.kind === "external") urls.push(target.href);
					},
				},
				name: "find-external-urls",
			}),
		],
	});
	return urls;
}
