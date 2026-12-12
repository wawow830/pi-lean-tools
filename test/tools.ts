import { toToolDeclaration } from "@earendil-works/pi-ai";
import { convertResponsesTools } from "@earendil-works/pi-ai/api/openai-responses-shared";
import { createCodingTools, createCodemodeExtension, getDocsPath, type ExtensionAPI, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { countTokens } from "gpt-tokenizer/encoding/o200k_base";
import { leanTool } from "../index.ts";

// Use Pi's own tool definitions and the same return annotations its codemode extension adds.
export function piTools(models = true) {
	const tools = createCodingTools(".");
	let code!: ToolDefinition;
	createCodemodeExtension({ mode: "on", models })({
		registerTool(tool: ToolDefinition) { code = tool; },
		on() {},
	} as unknown as ExtensionAPI);
	const descriptions = code.prepareLoadout!({
		declared: tools, callable: tools, registered: tools,
		getExposure: () => "direct", getNamespace: () => undefined, getPromptGuidelines: () => [],
	})?.descriptions;
	return [...tools, code].map(tool => ({
		...toToolDeclaration(tool),
		description: descriptions?.[tool.name] ?? tool.description.replace(getDocsPath(), "/pi/docs"),
	}));
}

export function measure() {
	const tools = piTools();
	const before = convertResponsesTools(tools);
	const after = convertResponsesTools(tools.map(leanTool));
	const tokens = (value: unknown) => countTokens(JSON.stringify(value));
	const row = (tool: string, original: number, lean: number) => ({
		tool, original, lean, saved: original - lean, reduction: `${((1 - lean / original) * 100).toFixed(1)}%`,
	});
	return [
		...tools.map(({ name }, i) => row(name, tokens(before[i]), tokens(after[i]))),
		row("total", tokens(before), tokens(after)),
	];
}
