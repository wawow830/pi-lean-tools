# pi-lean-tools

Give the model less to read, not more steps to take. This [Pi](https://pi.dev) extension shortens the prompt and tool descriptions. It doesn't hide tools, wrap calls, or require a lookup before acting.

```bash
pi install git:github.com/wawow830/pi-lean-tools
```

## What the model sees

```text
read   Read text or an image. Continue truncated reads with offset.
       offset: Starting line (1-based).
       limit: Maximum lines.

bash   Run a shell command in the working directory.
       timeout: Seconds; default unlimited.

edit   Replace exact text in one file.
       edits: Match against the original file. Merge nearby edits.
       oldText: Unique, non-overlapping match.

write  Create or overwrite a file.
```

With `codemode` active, `read` and `bash` also show their script return types. Scripts can call `await tools.<name>(args)` directly. `api()` is optional. The shorter description includes the sandbox limits, output, storage, error handling, options and, when available, `models`.

The extension removes Pi's generated `<model>` section and extra spacing around project instructions and the working directory. It keeps blank lines inside your Markdown.

## How it works

One `context_with_system` hook edits the outgoing copy before Pi formats it for the provider. The registry, transcript, tool implementations and validation rules stay unchanged. Pi's UI can still show the original text.

Only built-ins with a recognized description and parameter schema are shortened. The fingerprints in `index.ts` cover both, excluding the installation path and the separately preserved script return type. If Pi changes a definition, the original goes through until the change is reviewed.

## Measure

```bash
npm ci
npm test
npm run benchmark
```

Pi 1.10.0, five OpenAI Responses function definitions: **1,073 → 610 tokens (43.2% less)**. The benchmark counts the serialized tools array with `o200k_base`, using `/pi/docs` for a consistent install path. It excludes the system prompt and isn't a billing estimate. The tokenizer is only used in development.

MIT
