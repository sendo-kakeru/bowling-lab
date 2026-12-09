import { defineConfig } from "cf/config";

// astro build の出力（dist/）を静的アセットとして配信する。Worker のコードは持たない。
export default defineConfig({
	worker: {
		assets: {
			// URL は末尾スラッシュなしで統一している（astro.config.mjs の trailingSlash: "never"）。
			// 既定の auto-trailing-slash だと /posts が /posts/ にリダイレクトされるので、スラッシュなしで返す
			htmlHandling: "drop-trailing-slash",
			// dist/404.html があればそれを返す。なければ Workers の既定の 404
			notFoundHandling: "404-page",
		},
		compatibilityDate: "2026-11-01",
		domains: ["bowling.sendo.page"],
		name: "bowling-lab",
		observability: { enabled: true, issues: { enabled: true } },
		// 本番は独自ドメインだけで配信し、workers.dev の URL は出さない
		workersDev: false,
	},
});
