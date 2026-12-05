import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { accessSync, constants, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, sep } from "node:path";
import readline from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const extension = fileURLToPath(new URL("../../index.ts", import.meta.url));

function findOmp() {
	if (process.env.OMP_BIN) return process.env.OMP_BIN;
	for (const dir of (process.env.PATH ?? "").split(delimiter)) {
		if (!dir || dir.includes(`${sep}node_modules${sep}.bin`)) continue;
		const candidate = join(dir, "omp");
		try {
			accessSync(candidate, constants.X_OK);
			return candidate;
		} catch {}
	}
	return undefined;
}

const omp = findOmp();

function readRoles() {
	if (!omp) return undefined;
	const result = spawnSync(omp, ["config", "get", "modelRoles", "--json"], {
		encoding: "utf8",
		timeout: 20_000,
	});
	if (result.status !== 0) return undefined;
	try {
		const parsed = JSON.parse(result.stdout);
		const roles = parsed?.value;
		if (typeof roles !== "object" || roles === null || Array.isArray(roles)) return undefined;
		return Object.fromEntries(
			Object.entries(roles).filter(([, selector]) => typeof selector === "string" && selector.trim() !== ""),
		);
	} catch {
		return undefined;
	}
}

test("applies a preset to the session and reports runtime provenance", { timeout: 60_000 }, async t => {
	const roles = readRoles();
	if (!roles?.default) return t.skip("omp or a configured modelRoles.default is unavailable");

	const cwd = mkdtempSync(join(tmpdir(), "omp-session-presets-"));
	const overlay = join(cwd, "presets.yml");
	writeFileSync(overlay, JSON.stringify({ modelPresets: { smoke: { modelRoles: roles } } }));

	const child = spawn(
		omp,
		["--mode", "rpc", "--no-session", "--no-extensions", "--extension", extension, "--config", overlay],
		{
			cwd,
			stdio: ["pipe", "pipe", "pipe"],
		},
	);
	const rl = readline.createInterface({ input: child.stdout });
	const notices = [];
	let stderr = "";
	child.stderr.on("data", chunk => {
		stderr += chunk;
	});

	const send = frame => {
		child.stdin.write(`${JSON.stringify(frame)}\n`);
	};

	const settled = new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			reject(new Error(`timed out; notices: ${JSON.stringify(notices)}; stderr: ${stderr}`));
		}, 45_000);
		rl.on("line", line => {
			let frame;
			try {
				frame = JSON.parse(line);
			} catch {
				return;
			}
			if (frame.type !== "extension_ui_request" || frame.method !== "notify") return;
			const message = String(frame.message ?? "");
			notices.push(message);
			if (message.includes("not applied") || message.includes("malformed")) {
				clearTimeout(timer);
				reject(new Error(message));
				return;
			}
			if (notices.length === 1 && message.startsWith("Applied preset")) {
				send({ id: "2", type: "prompt", message: "/preset current" });
				return;
			}
			if (message.includes("(runtime)")) {
				clearTimeout(timer);
				resolve();
			}
		});
		child.on("error", reject);
	});

	send({ id: "1", type: "prompt", message: "/preset smoke --scope session" });
	try {
		await settled;
		assert.ok(notices.some(message => message.includes('Applied preset "smoke" for session')));
		assert.ok(notices.some(message => message.includes("(runtime)")));
	} finally {
		child.stdin.end();
		await new Promise(resolve => {
			const timer = setTimeout(() => {
				child.kill();
				resolve();
			}, 5_000);
			child.on("exit", () => {
				clearTimeout(timer);
				resolve();
			});
		});
	}
});
