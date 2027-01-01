import { relative } from "node:path";
import { fileURLToPath } from "node:url";

/** 変換しているファイルのパス（実行した場所から）。エラーの頭に付ける */
export function describeFile({
	fileURL,
}: {
	fileURL: URL | undefined;
}): string {
	return fileURL
		? relative(process.cwd(), fileURLToPath(fileURL))
		: "(ファイル不明)";
}
