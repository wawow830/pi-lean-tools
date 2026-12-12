import { hash } from "node:crypto";
import type { SystemMessage, Tool } from "@earendil-works/pi-ai";
import type { ContextWithSystemEvent, ExtensionAPI } from "@earendil-works/pi-coding-agent";

// Match Pi's original instructions AND schema. A changed unit or new API can leave every parameter name intact.
const rewrites = {
	read: {
		original: "2588ab9e95ae052e",
		description: "Read text or an image. Continue truncated reads with offset.",
	},
	bash: {
		original: "f4464a5064044389",
		description: "Run a shell command in the working directory.",
	},
	edit: {
		original: "140a90264b10ebf3",
		description: "Replace exact text in one file.",
	},
	write: {
		original: "04d7c029b03deecf",
		description: "Create or overwrite a file.",
	},
	codemode: {
		original: "2cfcb84782277604",
		description: [
			"Raw async JavaScript (no JSON/fences) in QuickJS. No Node, filesystem, network or timers.",
			"await tools.<name>(args) → text or declared result. Errors throw or appear in result fields. Exit cancels pending calls.",
			"Lookup: await api(...queries) by tool, namespace or {query, namespace?}.",
			"Also: ALL_TOOLS, searchTools, describeTool, describeNamespace.",
			"Output: return, text(value), image(dataUrlOrImageBlock), console.log(...). Stop: exit().",
			"store(key,value)/load(key): JSON across calls.",
			'Optional first line: // @options: {"max_output_tokens":10000,"timeout_ms":60000}',
		].join("\n"),
	},
};

const notes: Record<string, string> = {
	offset: "Starting line (1-based).",
	limit: "Maximum lines.",
	timeout: "Seconds; default unlimited.",
	edits: "Match against the original file. Merge nearby edits.",
	oldText: "Unique, non-overlapping match.",
};

// Only the install path and optional script return annotation vary across installations.
const returnType = /\n\nCodemode: `tools\.\w+\(args\)` resolves to (`[^\n]+`)\.$/;

export function fingerprint(tool: Tool): string {
	const base = tool.description
		.replace(returnType, "")
		.replace(/When a script does not work as described: [^\n]+codemode\.md\.$/, "");
	return hash("sha256", JSON.stringify([base, tool.parameters])).slice(0, 16);
}

function shortenNotes(schema: { properties?: Record<string, { description?: string; items?: object }> }) {
	for (const [name, property] of Object.entries(schema.properties ?? {})) {
		if (notes[name]) property.description = notes[name];
		else delete property.description;
		if (property.items) shortenNotes(property.items);
	}
}

export function leanTool(tool: Tool): Tool {
	if (!Object.hasOwn(rewrites, tool.name)) return tool;
	const rewrite = rewrites[tool.name as keyof typeof rewrites];
	const original = fingerprint(tool);
	const withoutModels = tool.name === "codemode" && original === "c7e7e196c1d42be0";
	if (original !== rewrite.original && !withoutModels) return tool;

	let description = rewrite.description;
	if (tool.name === "codemode" && !withoutModels) {
		description += "\nmodels: getAvailableOfType(type), classify(model,context), generateImages(model,context).";
	}
	const output = tool.description.match(returnType)?.[1];
	if (output) description += `\nCodemode: ${output}`;
	const parameters = structuredClone(tool.parameters);
	shortenNotes(parameters);
	return { ...tool, description, parameters };
}

function leanSections(input: NonNullable<SystemMessage["sections"]>) {
	const sections = { ...input };
	if (sections.model?.match(/^<model>\nYou are powered by the model [^\n]+\.\n<\/model>$/)) delete sections.model;
	if (sections.preamble?.trim() === "") delete sections.preamble;
	if (sections.project_context) {
		sections.project_context = sections.project_context
			.replace(/(^<project_context>\n[^\n]+|<\/project_instructions>)\n\n(?=<project_instructions path=)/g, "$1\n")
			.replace(/\n\n<\/project_instructions>(?=\n<(?:project_instructions |\/project_context>))/g, "\n</project_instructions>");
	}
	if (sections.cwd) sections.cwd = sections.cwd.replace(/^<cwd>\n([^\n]+)\n<\/cwd>$/, "<cwd>$1</cwd>");
	return sections;
}

export function leanMessages(messages: ContextWithSystemEvent["messages"], builtins: Set<string>) {
	// Pi joins sections with blank lines. Keep named sections when later messages patch them.
	const patched = messages.some((m, i) => i > 0 && m.role === "system" && m.sections);
	return messages.map((message, index) => {
		if (message.role !== "system") return message;
		const out = { ...message };
		if (out.toolsAdded) {
			out.toolsAdded = out.toolsAdded.map((tool) => builtins.has(tool.name) ? leanTool(tool) : tool);
		}
		if (out.sections) {
			out.sections = leanSections(out.sections);
			if (index === 0 && !patched && out.content === "") {
				out.content = Object.values(out.sections).filter(Boolean).join("\n");
				delete out.sections;
			}
		}
		return out;
	});
}

export default function piLeanTools(pi: ExtensionAPI) {
	pi.on("context_with_system", ({ messages }) => {
		const builtins = new Set<string>();
		for (const { name, sourceInfo } of pi.getAllTools()) {
			if (sourceInfo.path === `builtin:${name}`) builtins.add(name);
		}
		return { messages: leanMessages(messages, builtins) };
	});
}
