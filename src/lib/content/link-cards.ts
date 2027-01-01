import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as v from "valibot";

export const LINK_CARDS_PATH = "src/data/link-cards.json";

const LinkCardsSchema = v.pipe(
	v.string(),
	v.parseJson(),
	v.record(
		v.string(),
		v.strictObject({ title: v.pipe(v.string(), v.nonEmpty()) }),
	),
);

/** キーは正規化した URL（日本語はパーセントエンコード、`https://example.com` は末尾に / が付く） */
export type LinkCards = v.InferOutput<typeof LinkCardsSchema>;

/**
 * 呼ぶたびにファイルを読む。import した JSON は開発サーバーを動かしている間は古いままで、
 * pnpm link:fetch が書いたタイトルが出ない
 */
export function readLinkCards({ root }: { root: string }): LinkCards {
	const result = v.safeParse(
		LinkCardsSchema,
		readFileSync(join(root, LINK_CARDS_PATH), "utf8"),
	);
	if (!result.success) {
		throw new Error(
			`${LINK_CARDS_PATH} の形が正しくない\n${v.summarize(result.issues)}`,
		);
	}
	return result.output;
}
