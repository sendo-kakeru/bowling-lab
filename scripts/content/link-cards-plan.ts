import { type DefaultTreeAdapterMap, html, parse } from "parse5";
import type { LinkCards } from "../../src/lib/content/link-cards.ts";

export interface FetchedPage {
	url: string;
	title: string | undefined;
}

/** タイトルのない（link-cards.json にないか、title が空の）URL を、渡した順に返す。重複は除く */
export function urlsWithoutTitle({
	cards,
	urls,
}: {
	cards: LinkCards;
	urls: readonly string[];
}): string[] {
	return [...new Set(urls)].filter((url) => !cards[url]?.title);
}

/**
 * 取りに行ったページを足した、新しい link-cards.json。書いてあるタイトルは変えず、取れなかったタイトルは空にする。
 * 差分が安定するよう、URL の順に並べる
 */
export function mergeTitles({
	cards,
	pages,
}: {
	cards: LinkCards;
	pages: readonly FetchedPage[];
}): LinkCards {
	const next = { ...cards };
	for (const { title = "", url } of pages) {
		if (!next[url]?.title) next[url] = { title };
	}
	return Object.fromEntries(
		Object.entries(next).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
	);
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

/** ページのタイトル。og:title、なければ <title>。どちらも空なら undefined。文字コードが分からなければ投げる */
export function readPageTitle({
	body,
	contentType,
}: {
	body: Uint8Array;
	contentType: string | null;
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
	return found;
}
