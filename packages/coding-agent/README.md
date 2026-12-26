# Loki coding agent

Loki is a local coding agent backed by Ollama and Qwen3.5 9B abliterated.
Run `loki` from the project you want to work on. Run `loki setup` to prepare the
model, `loki doctor` to check inference, or `loki --help` for CLI options.

See the [Loki guide](../../README.md) for installation, local defaults,
configuration, development, and provenance.

This package retains Pi's internal SDK names and contracts for compatibility with
the fork's workspace packages. The [extension](docs/extensions.md),
[TUI](docs/tui.md), [model](docs/models.md), and [SDK](docs/sdk.md) references are
upstream technical documentation. In user-facing commands and configuration,
use `loki`, `.loki`, and `LOKI_CODING_AGENT_DIR` in place of the Pi names.

Based on [Pi](https://github.com/earendil-works/pi), MIT-licensed. Original
copyright and third-party attribution are preserved.
