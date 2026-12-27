#!/usr/bin/env node
import { parseArgs } from "node:util";
import { readFileEntries, verify } from "./index.js";

const HELP = `audit-log-kit verify <file>    checks that no entry was changed, removed or added

  --head <seq:hash>   also check that this entry is still there

If the log has a key, put it into AUDIT_LOG_KEY.
Exit code: 0 when it's intact, 1 when it isn't, 2 if the check couldn't run.`;
try {
  const { values: o, positionals: [command, file] } = parseArgs({ allowPositionals: true, options: { head: { type: "string" }, help: { type: "boolean", short: "h" } } });
  if (o.help) { console.log(HELP); process.exit(0); }
  if (command !== "verify" || !file) throw new Error(`unknown command\n\n${HELP}`);
  const m = o.head?.match(/^(\d+):([0-9a-f]{64})$/); if (o.head && !m) throw new Error("--head looks like 12:3fa8…");
  await (await import("node:fs/promises")).access(file);
  const r = await verify(readFileEntries(file), { key: process.env.AUDIT_LOG_KEY, expected: m ? { seq: Number(m[1]), hash: m[2] } : undefined });
  console.log(r.ok ? `Intact: ${r.entries} entries${r.head ? `\nHead: ${r.head.seq}:${r.head.hash}` : ""}` : `NOT INTACT: ${r.problem?.message}`);
  process.exitCode = r.ok ? 0 : 1;
} catch (e) { console.error(`audit-log-kit: ${/** @type {Error} */ (e).message}`); process.exitCode = 2; }
