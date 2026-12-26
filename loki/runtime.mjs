import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, link, mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { CONTEXT, defaults, fillMissing, MODEL, SOURCE_MODEL } from "./defaults.mjs";

export async function readJson(file, fallback) {
	try {
		return JSON.parse(await readFile(file, "utf8"));
	} catch (error) {
		if (error.code === "ENOENT" && fallback !== undefined) return fallback;
		throw new Error(`Cannot read ${file}: ${error.message}`, { cause: error });
	}
}

export async function initialize(config) {
	await mkdir(config.agent, { recursive: true, mode: 0o700 });
	const initial = defaults(config.url);
	for (const name of ["models", "settings"]) {
		const file = join(config.agent, `${name}.json`);
		const existing = await readJson(file, {});
		if (!existing || typeof existing !== "object" || Array.isArray(existing)) throw new Error(`${file} must contain a JSON object.`);
		const before = JSON.stringify(existing);
		const merged = fillMissing(existing, initial[name]);
		if (name === "models") {
			const local = merged.providers?.ollama?.models?.find((model) => model.id === MODEL);
			if (local) {
				local.samplingParamsByThinkingLevel = { off: { enable_thinking: false } };
				local.compat = { ...(local.compat || {}), supportsDeveloperRole: false, supportsReasoningEffort: false };
			}
		}
		if (before !== JSON.stringify(merged)) {
			const temporary = `${file}.${process.pid}.tmp`;
			await writeFile(temporary, `${JSON.stringify(merged, null, 2)}\n`, { mode: 0o600 });
			await rename(temporary, file);
		}
	}
}

export async function request(config, route, body, timeout = 5000) {
	const response = await fetch(`${config.url}${route}`, {
		method: body === undefined ? "GET" : "POST",
		headers: body === undefined ? undefined : { "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(timeout),
	});
	if (!response.ok) throw new Error(`Ollama ${route}: ${response.status} ${await response.text()}`);
	return response.json();
}

export async function reachable(config) {
	try {
		const data = await request(config, "/api/version");
		return typeof data.version === "string" ? data.version : undefined;
	} catch {
		return undefined;
	}
}

export async function ensureServer(config) {
	if (await reachable(config)) return { close: async () => {} };
	const url = new URL(config.url);
	if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.protocol !== "http:") {
		throw new Error(`Ollama is unavailable at ${config.url}. Start that server and try again.`);
	}
	await mkdir(dirname(config.log), { recursive: true, mode: 0o700 });
	await mkdir(config.models, { recursive: true, mode: 0o700 });
	const log = await open(config.log, "a", 0o600);
	const server = spawn(process.env.LOKI_OLLAMA_BIN || "ollama", ["serve"], {
		env: {
			...process.env,
			OLLAMA_HOST: url.host,
			OLLAMA_MODELS: config.models,
			OLLAMA_NO_CLOUD: "1",
			OLLAMA_CONTEXT_LENGTH: String(CONTEXT),
			OLLAMA_NUM_PARALLEL: "1",
			OLLAMA_KEEP_ALIVE: "2m",
		},
		stdio: ["ignore", log.fd, log.fd],
	});
	let spawnError;
	server.on("error", (error) => { spawnError = error; });
	let closed = false;
	const close = async () => {
		if (closed) return;
		closed = true;
		if (server.exitCode === null && server.signalCode === null && server.pid) {
			server.kill("SIGTERM");
			await Promise.race([new Promise((resolve) => server.once("exit", resolve)), delay(3000, undefined, { ref: false })]);
			if (server.exitCode === null && server.signalCode === null) server.kill("SIGKILL");
		}
		await log.close();
	};
	for (let attempt = 0; attempt < 60; attempt++) {
		if (spawnError || server.exitCode !== null) break;
		if (await reachable(config)) return { close };
		await delay(250);
	}
	await close();
	throw new Error(`Cannot start Ollama at ${config.url}. ${spawnError?.message || `See ${config.log}.`}`);
}

// Reuse immutable content-addressed blobs; only import the chosen manifest.
export async function importModel(config, stores = [join(homedir(), ".ollama", "models"), "/usr/share/ollama/.ollama/models"]) {
	const manifestPath = join("manifests", "registry.ollama.ai", "huihui_ai", "qwen3.5-abliterated", "9b");
	for (const store of stores) {
		let manifest;
		try { manifest = await readJson(join(store, manifestPath)); } catch { continue; }
		if (!manifest?.config || !Array.isArray(manifest.layers)) continue;
		const blobs = [manifest.config, ...manifest.layers].map((entry) => entry?.digest);
		if (blobs.some((digest) => typeof digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(digest))) continue;
		await mkdir(join(config.models, "blobs"), { recursive: true });
		for (const digest of new Set(blobs)) {
			const name = digest.replace(":", "-");
			const source = join(store, "blobs", name);
			const target = join(config.models, "blobs", name);
			try { await link(source, target); } catch (error) {
				if (error.code !== "EEXIST") {
					try { await copyFile(source, target, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE); }
					catch (copyError) { if (copyError.code !== "EEXIST") throw copyError; }
				}
			}
		}
		await mkdir(dirname(join(config.models, manifestPath)), { recursive: true });
		await writeFile(join(config.models, manifestPath), JSON.stringify(manifest));
		return true;
	}
	return false;
}

export async function streamRequest(config, route, body, report = console.error) {
	const response = await fetch(`${config.url}${route}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ ...body, stream: true }),
	});
	if (!response.ok) throw new Error(`Ollama ${route}: ${response.status} ${await response.text()}`);
	let pending = "";
	let lastStatus = "";
	const decoder = new TextDecoder();
	const consume = (line) => {
		if (!line.trim()) return;
		const event = JSON.parse(line);
		if (event.error) throw new Error(event.error);
		const percentage = event.total ? Math.floor((event.completed || 0) / event.total * 100) : undefined;
		const status = `${event.status}${percentage === undefined ? "" : ` ${percentage}%`}`;
		if (status !== lastStatus) report(status);
		lastStatus = status;
	};
	for await (const chunk of response.body) {
		pending += decoder.decode(chunk, { stream: true });
		let newline;
		while ((newline = pending.indexOf("\n")) >= 0) {
			consume(pending.slice(0, newline));
			pending = pending.slice(newline + 1);
		}
	}
	consume(pending + decoder.decode());
}

export async function setup(config) {
	await initialize(config);
	if (!(await request(config, "/api/tags")).models.some((entry) => entry.name === SOURCE_MODEL)) await importModel(config);
	if (!(await request(config, "/api/tags")).models.some((entry) => entry.name === SOURCE_MODEL)) {
		await streamRequest(config, "/api/pull", { model: SOURCE_MODEL });
	}
	if (!(await request(config, "/api/tags")).models.some((entry) => entry.name === MODEL)) {
		await streamRequest(config, "/api/create", { model: MODEL, from: SOURCE_MODEL, parameters: { num_ctx: CONTEXT } });
	}
	const models = (await request(config, "/api/tags")).models;
	const record = {
		ollama: await reachable(config),
		source: models.find((entry) => entry.name === SOURCE_MODEL),
		model: models.find((entry) => entry.name === MODEL),
		configuredAt: new Date().toISOString(),
	};
	await writeFile(join(config.agent, "model-install.json"), `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
	console.error(`Loki is ready. Model: ${MODEL}; endpoint: ${config.url}`);
}

export async function doctor(config) {
	console.log(`Node: ${process.version}\nAgent directory: ${config.agent}\nOllama endpoint: ${config.url}`);
	const version = await reachable(config);
	if (!version) throw new Error("Ollama is unavailable. Run loki setup to prepare the local model.");
	console.log(`Ollama: ${version}`);
	const info = await request(config, "/api/show", { model: MODEL });
	console.log(`Model: ${MODEL}\nCapabilities: ${(info.capabilities || []).join(", ")}\nParameters:\n${info.parameters}`);
	if (!/num_ctx\s+16384\b/.test(info.parameters || "")) {
		throw new Error("Model context differs from Loki's 16384-token default. Match models.json to the server configuration.");
	}
	const settings = await readJson(join(config.agent, "settings.json"));
	console.log(`Default: ${settings.defaultProvider}/${settings.defaultModel}; thinking: ${settings.defaultThinkingLevel}`);
	console.log("Local inference uses no account. Loki-managed Ollama starts with cloud features disabled.");
}
