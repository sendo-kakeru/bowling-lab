import { glob, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { MEMO_DIR, POST_DIR } from "../../src/consts.ts";
import {
	LINK_CARDS_PATH,
	readLinkCards,
} from "../../src/lib/content/link-cards.ts";
import { errorMessage } from "../../src/lib/error.ts";
import { findExternalUrls } from "../../src/lib/markdown/link-card-plugin.ts";
import { ROOT } from "../root.ts";
import { buildLinkCards, readPageTitle } from "./link-cards-plan.ts";

const FETCH_TIMEOUT_MS = 10_000;

try {
	await main();
} catch (error) {
	console.error(errorMessage({ error }));
	process.exitCode = 1;
}

async function main(): Promise<void> {
	const previous = readLinkCards({ root: ROOT });
	const urls = await readExternalUrls();
	const pages = await Promise.all(
		[...urls].map(async (url) => ({
			title: await fetchTitle({ previousTitle: previous[url]?.title, url }),
			url,
		})),
	);
	const cards = buildLinkCards({ pages, previous });
	// 書き込むと、中身が同じでも開発サーバーが立て直される
	if (isDeepStrictEqual(cards, previous)) return;
	await writeFile(
		path.join(ROOT, LINK_CARDS_PATH),
		`${JSON.stringify(cards, null, 2)}\n`,
	);
}

async function readExternalUrls(): Promise<Set<string>> {
	const files = await Array.fromAsync(
		glob(`{${POST_DIR},${MEMO_DIR}}/*.md`, { cwd: ROOT }),
	);
	const sources = await Promise.all(
		files.map((file) => readFile(path.join(ROOT, file), "utf8")),
	);
	return new Set(sources.flatMap((source) => findExternalUrls({ source })));
}

async function fetchTitle({
	previousTitle,
	url,
}: {
	previousTitle: string | undefined;
	url: string;
}): Promise<string | undefined> {
	try {
		const response = await fetch(url, {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const title = readPageTitle({
			body: await response.bytes(),
			contentType: response.headers.get("content-type"),
			url,
		});
		if (title === undefined) throw new Error("タイトルがない");
		console.log(`${url}\n  ${title}`);
		return title;
	} catch (error) {
		const next =
			previousTitle === undefined ? "リンクのまま出す" : "前回のタイトルを残す";
		console.warn(
			`${url}\n  タイトルを取れない（${fetchFailure({ error })}）。${next}`,
		);
		return undefined;
	}
}

/** つながらないとき fetch は「fetch failed」とだけ言い、理由（ドメインがないなど）を cause に入れる。cause の文は空のこともある */
function fetchFailure({ error }: { error: unknown }): string {
	const cause = error instanceof Error ? error.cause : undefined;
	return [errorMessage({ error }), cause instanceof Error ? cause.message : ""]
		.filter((message) => message !== "")
		.join(": ");
}
