import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { CONTEXT, defaults, MODEL, paths, SOURCE_MODEL } from "./defaults.mjs";
import { ensureServer, importModel, initialize, readJson, request, setup, streamRequest } from "./runtime.mjs";

async function fixture(t) {
	const home = await mkdtemp(join(tmpdir(), "loki-test-"));
	t.after(() => rm(home, { recursive: true, force: true }));
	return paths({ LOKI_HOME: home });
}

async function server(t, handler) {
	const instance = createServer(handler);
	await new Promise((resolve) => instance.listen(0, "127.0.0.1", resolve));
	t.after(() => new Promise((resolve) => instance.close(resolve)));
	return `http://127.0.0.1:${instance.address().port}`;
}

test("setup initialization preserves customized settings and is idempotent", async (t) => {
	const config = await fixture(t);
	await mkdir(config.agent, { recursive: true });
	await writeFile(join(config.agent, "settings.json"), JSON.stringify({ defaultThinkingLevel: "high", defaultTools: [], compaction: { keepRecentTokens: 2000 } }));
	await initialize(config);
	const first = await readFile(join(config.agent, "settings.json"), "utf8");
	await initialize(config);
	assert.equal(await readFile(join(config.agent, "settings.json"), "utf8"), first);
	const settings = JSON.parse(first);
	assert.equal(settings.defaultThinkingLevel, "high");
	assert.deepEqual(settings.defaultTools, []);
	assert.equal(settings.compaction.keepRecentTokens, 2000);
	assert.equal(settings.compaction.reserveTokens, 4096);
	assert.equal(settings.defaultModel, MODEL);
	assert.equal(settings.httpIdleTimeoutMs, 45 * 60 * 1000);
});

test("invalid user JSON fails without replacing the original", async (t) => {
	const config = await fixture(t);
	await mkdir(config.agent, { recursive: true });
	const file = join(config.agent, "settings.json");
	await writeFile(file, "{ broken");
	await assert.rejects(initialize(config), /Cannot read/);
	assert.equal(await readFile(file, "utf8"), "{ broken");
});

test("local model parameters match the context budget and explicitly disable thinking", () => {
	const initial = defaults("http://127.0.0.1:11435");
	const model = initial.models.providers.ollama.models[0];
	assert.equal(model.contextWindow, CONTEXT);
	assert.ok(model.maxTokens <= initial.settings.compaction.reserveTokens);
	assert.equal(model.samplingParamsByThinkingLevel.off.enable_thinking, false);
	assert.equal(initial.settings.enableInstallTelemetry, false);
});

test("reuse an existing Ollama server without terminating it", async (t) => {
	const config = await fixture(t);
	config.url = await server(t, (_req, res) => res.end(JSON.stringify({ version: "test" })));
	const handle = await ensureServer(config);
	await handle.close();
	assert.equal((await request(config, "/api/version")).version, "test");
});

test("setup creates the alias once and preserves it on a second run", async (t) => {
	const config = await fixture(t);
	const installed = [{ name: SOURCE_MODEL, digest: "sha256:source" }];
	let creates = 0;
	config.url = await server(t, async (req, res) => {
		if (req.url === "/api/tags") return res.end(JSON.stringify({ models: installed }));
		if (req.url === "/api/version") return res.end(JSON.stringify({ version: "test" }));
		assert.equal(req.url, "/api/create");
		let body = "";
		for await (const chunk of req) body += chunk;
		assert.deepEqual(JSON.parse(body), { model: MODEL, from: SOURCE_MODEL, parameters: { num_ctx: CONTEXT }, stream: true });
		creates++;
		installed.push({ name: MODEL, digest: "sha256:alias" });
		res.end('{"status":"success"}\n');
	});
	await setup(config);
	await setup(config);
	assert.equal(creates, 1);
	assert.equal((await readJson(join(config.agent, "model-install.json"))).model.digest, "sha256:alias");
});

test("stream parsing handles split JSON and errors in a successful HTTP response", async (t) => {
	const config = await fixture(t);
	config.url = await server(t, (_req, res) => {
		res.write('{"status":"down');
		res.end('loading","total":10,"completed":5}\n{"error":"disk full"}\n');
	});
	const progress = [];
	await assert.rejects(streamRequest(config, "/api/pull", {}, (text) => progress.push(text)), /disk full/);
	assert.deepEqual(progress, ["downloading 50%"]);
});

test("import only the selected model's content-addressed blobs", async (t) => {
	const config = await fixture(t);
	const source = join(config.home, "source");
	const blob = Buffer.from("fixture model");
	const digest = `sha256:${createHash("sha256").update(blob).digest("hex")}`;
	const blobName = digest.replace(":", "-");
	await mkdir(join(source, "blobs"), { recursive: true });
	await writeFile(join(source, "blobs", blobName), blob);
	const manifest = join(source, "manifests/registry.ollama.ai/huihui_ai/qwen3.5-abliterated/9b");
	await mkdir(dirname(manifest), { recursive: true });
	await writeFile(manifest, JSON.stringify({ config: { digest }, layers: [{ digest }] }));
	assert.equal(await importModel(config, [source]), true);
	assert.equal(await importModel(config, [source]), true);
	assert.deepEqual(await readFile(join(config.models, "blobs", blobName)), blob);
	assert.equal((await stat(join(config.models, "blobs", blobName))).ino, (await stat(join(source, "blobs", blobName))).ino);
	await writeFile(manifest, JSON.stringify({ config: { digest: "../../outside" }, layers: [] }));
	assert.equal(await importModel(config, [source]), false);
});
