import { glob, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { MEMO_DIR, POST_DIR } from "../../src/consts.ts";
import {
	LINK_CARDS_PATH,
	readLinkCards,
} from "../../src/lib/content/link-cards.ts";
import { errorMessage } from "../../src/lib/error.ts";
import { findExternalUrls } from "../../src/lib/markdown/link-card-plugin.ts";
import { ROOT } from "../root.ts";
import {
	type FetchedPage,
	mergeTitles,
	readPageTitle,
	urlsWithoutTitle,
} from "./link-cards-plan.ts";

const FETCH_TIMEOUT_MS = 10_000;

try {
	await main();
} catch (error) {
	console.error(errorMessage({ error }));
	process.exitCode = 1;
}

async function main(): Promise<void> {
	const urls = urlsWithoutTitle({
		cards: readLinkCards({ root: ROOT }),
		urls: await readExternalUrls(),
	});
	if (urls.length === 0) {
		console.log("すべての URL にタイトルがある");
		return;
	}
	const pages = await Promise.all(
		urls.map(async (url) => ({ title: await fetchTitle({ url }), url })),
	);
	await saveTitles({ pages });
	if (pages.some(({ title }) => title === undefined)) process.exitCode = 1;
}

async function readExternalUrls(): Promise<string[]> {
	const files = await Array.fromAsync(
		glob(`{${POST_DIR},${MEMO_DIR}}/*.md`, { cwd: ROOT }),
	);
	const sources = await Promise.all(
		files.map((file) => readFile(path.join(ROOT, file), "utf8")),
	);
	return sources.flatMap((source) => findExternalUrls({ source }));
}

async function fetchTitle({
	url,
}: {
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
		});
		if (title === undefined) throw new Error("タイトルがない");
		console.log(`${url}\n  ${title}`);
		return title;
	} catch (error) {
		console.error(
			`${url}\n  タイトルを取れない（${fetchFailure({ error })}）。${LINK_CARDS_PATH} の title に手で書く`,
		);
		return undefined;
	}
}

async function saveTitles({
	pages,
}: {
	pages: readonly FetchedPage[];
}): Promise<void> {
	const cards = mergeTitles({ cards: readLinkCards({ root: ROOT }), pages });
	await writeFile(
		path.join(ROOT, LINK_CARDS_PATH),
		`${JSON.stringify(cards, null, 2)}\n`,
	);
}

/** つながらないとき fetch は「fetch failed」とだけ言い、理由（ドメインがないなど）を cause に入れる。cause の文は空のこともある */
function fetchFailure({ error }: { error: unknown }): string {
	const cause = error instanceof Error ? error.cause : undefined;
	return [errorMessage({ error }), cause instanceof Error ? cause.message : ""]
		.filter((message) => message !== "")
		.join(": ");
}
