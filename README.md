# Loki

A local coding agent with a terminal interface, persistent sessions, file editing,
search, and shell tools. Loki is a source fork of [Pi](https://github.com/earendil-works/pi),
connected to **Qwen3.5 9B abliterated through Ollama**. No account or API key is needed.

## Run

```sh
cd /path/to/your/project
loki
```

Other entry points:

```sh
loki setup                  # Download/configure the model; safe to repeat
loki doctor                 # Check the local runtime and model
loki -p "Explain this repo" # Print an answer and exit
loki --continue             # Resume this project's last session
loki --resume               # Choose a saved session
loki --help
```

In the interface, use `/model`, `/settings`, `/thinking`, `/compact`, `/resume`,
`/export`, and `/quit`. Escape cancels a running turn. The default terminal theme
uses green accents, compact tool output, and a project/model/context footer.
`loki --tui-mode fullscreen` selects Pi's existing full-screen presentation.

## Install from this checkout

Requires Linux, Node.js 22.19+, npm, Ollama, ripgrep (`rg`), and `fd` (or `fdfind`).
Use the current supported Ollama release if an older version cannot load Qwen3.5.

```sh
npm ci --ignore-scripts
npm run prepare:loki
npm run build:offline
npm run install:loki
loki setup
loki doctor
```

The installer creates `~/.local/bin/loki`, pointing at this checkout. Keep this
directory in place and put `~/.local/bin` on PATH. Rebuild after source changes.
To uninstall the command, remove that symlink; configuration and models remain
in `~/.loki` until you choose to remove them.

Dependencies and the model need an initial download. Model catalog metadata is
bundled with its upstream checksum, so subsequent preparation/builds do not need
Pi's servers. Runtime startup never refreshes the upstream catalog or checks for
updates. Update this fork by reviewing upstream changes and rebuilding it;
`loki update` cannot replace it with upstream Pi.

## Local inference

Loki uses a separate user-owned Ollama server at `127.0.0.1:11435`. It starts the
server when needed with cloud features disabled, and stops only a server it
started. An existing server is reused. Your system Ollama service on port 11434
is not changed. Keep concurrent Loki invocations on a separately running Ollama
server if they need to share a long-lived inference process.

Setup imports a completed model from a standard local Ollama store when possible;
otherwise it downloads `huihui_ai/qwen3.5-abliterated:9b` (approximately 6.6 GB).
It creates `loki-qwen3.5:9b` with a 16,384-token context, retaining the original
template. Generation is capped at 4,096 tokens and thinking is off by default.
The request timeout defaults to 45 minutes to accommodate slow local inference.
`model-install.json` records the exact downloaded model digest and server version.

The CLI and Ollama must agree about context length. If you change `num_ctx` in
Ollama, update `contextWindow` in `models.json` as well. Compaction starts with
4,096 tokens reserved for output and retains 4,096 recent tokens.

On this laptop, plan for CPU inference. Available RAM is sufficient for the
quantized weights; prompt length and reasoning can make responses slow.

| Configuration | Location/default |
|---|---|
| Settings | `~/.loki/agent/settings.json` |
| Provider/model configuration | `~/.loki/agent/models.json` |
| Sessions | `~/.loki/agent/sessions` |
| Project resources | `.loki/` in the working project |
| Model storage | `~/.loki/ollama/models` |
| Server log | `~/.loki/ollama/server.log` |
| `LOKI_HOME` | Override the `.loki` data root |
| `LOKI_CODING_AGENT_DIR` | Override the agent configuration directory |
| `LOKI_OLLAMA_URL` | Override the local endpoint for setup/startup |
| `LOKI_OLLAMA_BIN` | Override the Ollama executable |
| `LOKI_BIN_DIR` | Override the install destination |

After initialization, edit the Ollama `baseUrl` in `models.json` when changing
endpoints; setup preserves user configuration. An explicitly supplied existing
server is responsible for its own cloud settings. Loki never falls back to a
cloud model. Hosted `/share` is disabled; `/export` and `/bug` write local files.
Extensions and shell commands retain their normal capabilities, including network
access when a task uses it. This is a local inference configuration, not a network
sandbox. Tools run with your user permissions and respect Pi's project-trust flow.

## Development and provenance

The fork starts at Pi `v1.0.4`, commit
`7c10bd4337495ee613f2224843ecdf349b80d1df`; see [loki/upstream.json](loki/upstream.json).
Pi provides the agent loop, provider protocol, tools, and sessions. Loki adds a
local launcher/setup layer, branding, defaults, and a bundled UI extension.
Internal `@earendil-works/pi-*` imports and upstream SDK contracts are retained.
The advanced reference under `packages/coding-agent/docs` describes those upstream
interfaces; this README is authoritative for Loki's installation and defaults.

```sh
npm run test:loki
npm run check
npm run build:offline
```

MIT for the source fork; original copyright and third-party notices are retained.
The selected model is distributed separately under its listed Apache-2.0 license.
