import { chmod, lstat, mkdir, readlink, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const source = join(dirname(fileURLToPath(import.meta.url)), "cli.mjs");
const bin = process.env.LOKI_BIN_DIR || join(homedir(), ".local", "bin");
const target = join(bin, "loki");
await mkdir(bin, { recursive: true });
await chmod(source, 0o755);
try {
	await lstat(target);
	if ((await readlink(target)) !== source) throw new Error(`${target} already exists and belongs to another installation.`);
} catch (error) {
	if (error.code !== "ENOENT") throw error;
	await symlink(source, target);
}
console.log(`Installed ${target}\nRun loki setup, then loki from any project directory.`);
if (!(process.env.PATH || "").split(":").includes(bin)) {
	console.log(`Add ${bin} to your shell PATH.`);
}
