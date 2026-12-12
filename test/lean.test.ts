import assert from "node:assert/strict";
import { test } from "node:test";
import { getCurrentSystemPrompt, getCurrentTools, normalizeContext, type SystemMessage } from "@earendil-works/pi-ai";
import { stream as anthropic } from "@earendil-works/pi-ai/api/anthropic-messages";
import { stream as chat } from "@earendil-works/pi-ai/api/openai-completions";
import { stream as responses } from "@earendil-works/pi-ai/api/openai-responses";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import piLeanTools, { fingerprint, leanMessages, leanTool } from "../index.ts";
import { measure, piTools } from "./tools.ts";
import type { ContextWithSystemEvent, ExtensionAPI } from "@earendil-works/pi-coding-agent";

const tools = piTools();
const builtins = new Set(tools.map(t => t.name));
const system: SystemMessage = { role: "system", content: "", timestamp: 0, toolsAdded: tools };
const model = "<model>\nYou are powered by the model Example (provider: test).\n</model>";
const cwd = "<cwd>\n/project\n</cwd>";
const lean = getCurrentTools(leanMessages([system], builtins));

test("all Pi declarations shrink without changing names, validation, sampling or originals", () => {
	const original = piTools();
	const contract = (value: unknown) => JSON.stringify(value, (key, v) => key === "description" ? undefined : v);
	assert.equal(contract(lean), contract(original));
	assert.deepEqual(tools, original);
	for (const tool of lean) assert.equal(leanTool(tool), tool);
	for (const row of measure()) {
		const tool = tools.find(t => t.name === row.tool);
		assert.ok(row.saved > 0, `${row.tool}: review Pi definition ${tool ? fingerprint(tool) : ""}`);
	}
});

test("keeps return types, edit constraints, units and the advertised codemode APIs", () => {
	const [read, bash, edit, , code] = lean;
	assert.match(read.description, /Codemode: `string \| .*mimeType/);
	assert.match(bash.description, /full_output_path\?.*exit_code/);
	assert.match(JSON.stringify(read.parameters), /1-based/);
	assert.match(JSON.stringify(bash.parameters), /Seconds/);
	assert.match(JSON.stringify(edit.parameters), /original file.*non-overlapping|non-overlapping.*original file/);
	for (const term of ["tools.<name>", "api(", "image(", "models", "classify(", "generateImages(", "@options"]) {
		assert.ok(code.description.includes(term), term);
	}
	const disabled = piTools(false).at(-1)!;
	assert.notEqual(leanTool(disabled), disabled);
	assert.doesNotMatch(leanTool(disabled).description, /models/);
});

test("falls back on unknown names, changed units, nested parameters and new codemode instructions", () => {
	const [, bash, edit, , code] = tools;
	for (const tool of [
		...["constructor", "__proto__", "other"].map(name => ({ ...bash, name })),
		{ ...bash, parameters: JSON.parse(JSON.stringify(bash.parameters).replace("seconds", "milliseconds")) },
		{ ...edit, parameters: JSON.parse(JSON.stringify(edit.parameters).replaceAll("newText", "replacement")) },
		{ ...code, description: code.description + "\nNew API" },
		{ ...bash, description: "Run." },
	]) assert.equal(leanTool(tool), tool);
});

test("the extension leaves same-name overrides alone, even with identical definitions", () => {
	let run!: (event: ContextWithSystemEvent) => { messages: SystemMessage[] };
	piLeanTools({
		on(event: string, handler: typeof run) { assert.equal(event, "context_with_system"); run = handler; },
		getAllTools: () => tools.map(({ name }) => ({ name, sourceInfo: { path: name === "bash" ? "custom.ts" : `builtin:${name}` } })),
	} as unknown as ExtensionAPI);
	const [read, bash] = getCurrentTools(run({ type: "context_with_system", messages: [system] }).messages);
	assert.equal(read.description, lean[0].description);
	assert.equal(bash, tools[1]);
});

test("removes Pi's model and layout whitespace, not user markdown or literal tags", () => {
	const body = "# AGENTS.md\n\nKeep this.\n\n" + model;
	const file = `<project_instructions path="/AGENTS.md">\n${body}\n</project_instructions>`;
	const project_context = `<project_context>\nProject-specific instructions and guidelines:\n\n${file}\n</project_context>`;
	const head = { ...system, sections: { preamble: "\n", project_context, model, cwd } };
	const user = { role: "user" as const, content: model, timestamp: 1 };
	const out = leanMessages([head, user], builtins);
	assert.equal(getCurrentSystemPrompt(out), `<project_context>\nProject-specific instructions and guidelines:\n${file}\n</project_context>\n<cwd>/project</cwd>`);
	assert.equal(out[1], user);
	assert.equal(head.sections.model, model);
	assert.equal(getCurrentSystemPrompt(leanMessages([{ ...system, content: body }], builtins)), body);
});

test("preserves section updates and tool additions and removals mid-conversation", () => {
	const out = leanMessages([
		{ ...system, sections: { model, cwd, custom: "hello" } },
		{ ...system, sections: { model, cwd: "<cwd>\n/new\n</cwd>", custom: null }, toolsAdded: [tools[1]], toolsRemoved: [{ name: "edit" }] },
	], builtins);
	assert.equal(getCurrentSystemPrompt(out), "<cwd>/new</cwd>");
	assert.deepEqual(getCurrentTools(out), lean.filter(t => t.name !== "edit"));
});

test("Pi sends the lean descriptions through Responses, Chat Completions and Anthropic", async () => {
	const context = normalizeContext({ messages: [], tools: lean });
	const openai = openaiProvider().getModels().find(m => m.id === "gpt-6.3-astra")!;
	const claude = anthropicProvider().getModels()[0];
	const payloads: string[] = [];
	const options = {
		apiKey: "dummy",
		onPayload(payload: unknown) {
			payloads.push(JSON.stringify(payload));
			throw new Error("Stop before HTTP");
		},
	};
	await responses(openai, context, options).result();
	await chat({ ...openai, api: "openai-completions" }, context, options).result();
	await anthropic(claude, context, options).result();
	assert.equal(payloads.length, 3);
	for (const payload of payloads) {
		for (const tool of lean) assert.ok(payload.includes(JSON.stringify(tool.description)), tool.name);
	}
});
