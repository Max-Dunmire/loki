#!/usr/bin/env node
import { spawn } from "node:child_process";
import { access, copyFile, mkdir } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MODEL, paths } from "./defaults.mjs";
import { doctor, ensureServer, initialize, readJson, request, setup } from "./runtime.mjs";

const directory = dirname(fileURLToPath(import.meta.url));
const root = dirname(directory);
const config = paths();
const args = process.argv.slice(2);
let server;
let child;

async function run() {
	if (args[0] === "update") {
		throw new Error("Loki updates are built from this source checkout. See README.md; upstream self-update is disabled.");
	}
	await initialize(config);
	await mkdir(join(config.agent, "themes"), { recursive: true });
	try {
		await copyFile(join(directory, "theme.json"), join(config.agent, "themes", "loki.json"), constants.COPYFILE_EXCL);
	} catch (error) {
		if (error.code !== "EEXIST") throw error;
	}
	if (args.includes("--help") || args.includes("-h")) {
		console.log("Loki — local coding agent\n\n  loki setup    Download and configure Qwen3.5 9B abliterated\n  loki doctor   Check local inference and configuration\n\nEnvironment: LOKI_HOME, LOKI_CODING_AGENT_DIR, LOKI_OLLAMA_URL, LOKI_OLLAMA_BIN\n");
	}
	const noInference = args.some((arg) => ["--help", "-h", "--version", "-v", "--list-models"].includes(arg)) ||
		["config", "install", "remove", "list", "mcp"].includes(args[0]);
	if (!noInference) {
		// Respect a user-configured Ollama endpoint when preflighting the server.
		const models = await readJson(join(config.agent, "models.json"));
		const baseUrl = models.providers?.ollama?.baseUrl;
		if (!process.env.LOKI_OLLAMA_URL && baseUrl) config.url = baseUrl.replace(/\/v1\/?$/, "");
		server = await ensureServer(config);
		if (args[0] === "setup") {
			await setup(config);
			return;
		}
		if (args[0] === "doctor") {
			await doctor(config);
			return;
		}
		const settings = await readJson(join(config.agent, "settings.json"));
		const modelArg = args.findIndex((arg) => arg === "--model" || arg === "-m");
		const providerArg = args.findIndex((arg) => arg === "--provider");
		const provider = providerArg >= 0 ? args[providerArg + 1] : settings.defaultProvider;
		if (provider === "ollama" && modelArg < 0 && settings.defaultModel === MODEL) {
			const installed = (await request(config, "/api/tags")).models;
			if (!installed.some((entry) => entry.name === MODEL)) throw new Error("Local model missing. Run loki setup first.");
		}
	}
	const entry = join(root, "packages", "coding-agent", "dist", "bundle", "cli.js");
	try {
		await access(entry);
	} catch {
		throw new Error("Loki is not built. Run npm run build:offline in the source checkout.");
	}
	child = spawn(process.execPath, [entry, ...args], {
		cwd: process.cwd(),
		stdio: "inherit",
		env: {
			...process.env,
			LOKI_CODING_AGENT_DIR: config.agent,
			PI_OFFLINE: "1",
			PI_SKIP_VERSION_CHECK: "1",
			DO_NOT_TRACK: "1",
			OTEL_SDK_DISABLED: "true",
		},
	});
	process.exitCode = await new Promise((resolve, reject) => {
		child.once("error", reject);
		child.once("exit", (code, signal) => resolve(code ?? (signal === "SIGINT" ? 130 : 1)));
	});
}

// Ctrl-C belongs to the agent while it is running (first press cancels a turn).
// The parent shares the terminal process group and must not kill it again.
let interrupted = false;
process.on("SIGINT", () => {
	if (child) return;
	interrupted = true;
	void server?.close().finally(() => process.exit(130));
	if (!server) process.exit(130);
});
process.on("SIGTERM", () => {
	child?.kill("SIGTERM");
	interrupted = true;
	void server?.close().finally(() => process.exit(143));
	if (!server) process.exit(143);
});

try {
	await run();
} catch (error) {
	console.error(`Loki: ${error.message}`);
	process.exitCode = 1;
} finally {
	if (!interrupted) await server?.close();
}
