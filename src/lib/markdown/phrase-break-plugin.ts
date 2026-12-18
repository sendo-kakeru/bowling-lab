import type { ElementContent } from "hast";
import { defineHastPlugin } from "satteri";
import { splitPhrases } from "../phrases.ts";

function withPhraseBreaks({
	nodes,
}: {
	nodes: readonly ElementContent[];
}): ElementContent[] {
	return nodes.flatMap((node): ElementContent[] => {
		if (node.type === "text") {
			return splitPhrases({ text: node.value }).flatMap(
				(value, index): ElementContent[] => [
					...(index === 0
						? []
						: [
								{
									children: [],
									properties: {},
									tagName: "wbr",
									type: "element" as const,
								},
							]),
					{ type: "text", value },
				],
			);
		}
		if (node.type === "element" && node.tagName !== "code") {
			return [
				{ ...node, children: withPhraseBreaks({ nodes: node.children }) },
			];
		}
		return [node];
	});
}

/** 見出しの文節の間に <wbr> を挟む */
export const phraseBreakPlugin = defineHastPlugin({
	element: {
		filter: ["h1", "h2", "h3", "h4", "h5", "h6"],
		visit(node, ctx) {
			ctx.setField(
				node,
				"children",
				withPhraseBreaks({ nodes: node.children }),
			);
		},
	},
	name: "phrase-break",
});
