import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const directory = dirname(fileURLToPath(import.meta.url));
const root = dirname(directory);
const pin = JSON.parse(await readFile(join(root, "nix", "model-catalog.json"), "utf8"));
const catalog = gunzipSync(await readFile(join(directory, "model-catalog.json.gz")));
const digest = `sha256-${createHash("sha256").update(catalog).digest("hex")}`;
if (digest !== pin.revision) throw new Error("Bundled model catalog does not match its pinned checksum.");
const temporary = await mkdtemp(join(tmpdir(), "loki-catalog-"));
try {
	const file = join(temporary, "catalog.json");
	await writeFile(file, catalog);
	execFileSync(join(root, "node_modules/.bin/jiti"), [join(root, "packages/ai/scripts/hydrate-model-catalog.ts"), file], { stdio: "inherit" });
} finally {
	await rm(temporary, { recursive: true, force: true });
}
console.log("Pinned model metadata prepared offline.");
