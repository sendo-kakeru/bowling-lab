import { type DefaultTreeAdapterMap, html, parse } from "parse5";
import type { LinkCards } from "../../src/lib/content/link-cards.ts";
import { getInstagramUsername } from "../../src/lib/markdown/link-card-plugin.ts";

interface FetchedPage {
	url: string;
	title: string | undefined;
}

/**
 * 取りに行ったページだけを載せた、新しい link-cards.json。タイトルを取れなかったページは前回のタイトルを残し、
 * それもなければ載せない。差分が安定するよう、URL の順に並べる
 */
export function buildLinkCards({
	pages,
	previous,
}: {
	pages: readonly FetchedPage[];
	previous: LinkCards;
}): LinkCards {
	const sorted = pages.toSorted((a, b) => (a.url < b.url ? -1 : 1));
	const cards: LinkCards = {};
	for (const { title, url } of sorted) {
		const card = title === undefined ? previous[url] : { title };
		if (card) cards[url] = card;
	}
	return cards;
}

function decodeHtml({
	body,
	contentType,
}: {
	body: Uint8Array;
	contentType: string | null;
}): string {
	const ascii = new TextDecoder("latin1").decode(body);
	const charset =
		/charset\s*=\s*["']?([^\s"';]+)/i.exec(contentType ?? "")?.[1] ??
		/<meta[^>]+charset\s*=\s*["']?([^\s"';/>]+)/i.exec(ascii)?.[1] ??
		"utf-8";
	return new TextDecoder(charset).decode(body);
}

type HtmlNode = DefaultTreeAdapterMap["node"];
type HtmlElement = DefaultTreeAdapterMap["element"];

function listElements({ node }: { node: HtmlNode }): HtmlElement[] {
	if (!("childNodes" in node)) return [];
	return node.childNodes.flatMap((child) => [
		...("tagName" in child ? [child] : []),
		...listElements({ node: child }),
	]);
}

/**
 * カードに出すページのタイトル。og:title、なければ <title>。どちらも空なら undefined。文字コードが分からなければ投げる。
 * Instagram のユーザーページは (@ユーザー名) までを返し、それがなければ undefined
 */
export function readPageTitle({
	body,
	contentType,
	url,
}: {
	body: Uint8Array;
	contentType: string | null;
	url: string;
}): string | undefined {
	const elements = listElements({
		node: parse(decodeHtml({ body, contentType })),
	});
	const ogTitle = elements
		.find(
			({ attrs, tagName }) =>
				tagName === "meta" &&
				attrs.some(
					({ name, value }) => name === "property" && value === "og:title",
				),
		)
		?.attrs.find(({ name }) => name === "content")?.value;
	// SVG の中の <title> は絵の名前
	const title = elements
		.find(
			({ namespaceURI, tagName }) =>
				tagName === "title" && namespaceURI === html.NS.HTML,
		)
		?.childNodes.map((node) => ("value" in node ? node.value : ""))
		.join("");
	const found = [ogTitle, title]
		.map((text) => text?.replace(/\s+/g, " ").trim())
		.find(Boolean);
	// 読めないバイトは U+FFFD になる
	if (found?.includes("\uFFFD")) throw new Error("文字コードが分からない");
	const username = getInstagramUsername({ href: url });
	if (found === undefined || username === undefined) return found;
	// Instagram は、いないユーザーやログインの画面でも 200 を返し、タイトルは「Instagram」などになる
	const handle = `(@${username})`;
	const start = found.indexOf(handle);
	return start === -1 ? undefined : found.slice(0, start + handle.length);
}
