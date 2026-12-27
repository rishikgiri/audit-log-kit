import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdir, open, readFile, unlink } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname } from "node:path";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";

/**
 * @typedef {{ actor: string, action: string, target?: string, details?: Record<string, unknown>, time?: Date | string }} Event
 * @typedef {{ seq: number, id: string, time: string, actor: string, action: string, target: string | null, details: Record<string, unknown>, prev: string, hash: string }} Entry
 * @typedef {{ seq: number, hash: string }} Head
 * @typedef {object} Store
 * @property {() => Promise<Head | null>} last
 * @property {(entry: Entry) => Promise<void>} append Must fail with `code: "CONFLICT"` when the seq exists, if several processes write.
 * @property {() => AsyncIterable<Entry>} read From old to new.
 * @property {() => Promise<void>} [close]
 * @typedef {{ actor?: string, action?: string, target?: string, from?: Date | string, to?: Date | string, limit?: number }} Filter An action may end with * ("user.*").
 * @typedef {{ ok: boolean, entries: number, head: Head | null, problem?: { seq: number, message: string } }} Verified
 */
const START = "0".repeat(64);
const HIDE = /^(password|passwd|pwd|secret|token|apikey|authorization|cookie|cvv|cardnumber|privatekey|(access|refresh|session|id)token|clientsecret)$/;

/** The same data always gives the same text. @param {any} v @returns {string} */
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  return v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}` : JSON.stringify(v);
}
/** @param {Omit<Entry, "hash">} e @param {string | undefined} key */
const sign = ({ seq, id, time, actor, action, target, details, prev }, key) => { const text = stable({ seq, id, time, actor, action, target, details, prev }); return (key ? createHmac("sha256", key) : createHash("sha256")).update(text).digest("hex"); };

/**
 * An audit trail in which every entry seals the one before it.
 * @param {{ store: Store, key?: string, hide?: string[] }} options With `key`, nobody without the key can rewrite the log unseen.
 */
export function createAuditLog({ store, key, hide = [] }) {
  const flat = (/** @type {string} */ k) => k.toLowerCase().replace(/[-_\s]/g, ""), extra = new Set(hide.map(flat));
  const clean = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v ?? {}, (k, x) => (k && (HIDE.test(flat(k)) || extra.has(flat(k))) && x != null ? "[hidden]" : typeof x === "bigint" ? String(x) : x)));
  /** @type {Promise<unknown>} */ let queue = Promise.resolve();
  /** @type {Head | null | undefined} */ let head;
  /** @param {Event} e @returns {Promise<Entry>} */
  async function write(e) {
    for (let attempt = 0; ; attempt++) {
      head ??= await store.last();
      const body = { seq: (head?.seq ?? 0) + 1, id: randomUUID(), time: new Date(e.time ?? Date.now()).toISOString(), actor: e.actor, action: e.action, target: e.target ?? null, details: clean(e.details), prev: head?.hash ?? START };
      const entry = { ...body, hash: sign(body, key) };
      try { await store.append(entry); head = { seq: entry.seq, hash: entry.hash }; return entry; } catch (err) { head = undefined; if (/** @type {any} */ (err)?.code !== "CONFLICT" || attempt >= 20) throw err; }
    }
  }
  return {
    /** Resolves when the entry is stored. @param {Event} event @returns {Promise<Entry>} */
    record(event) {
      for (const f of /** @type {const} */ (["actor", "action"])) if (typeof event?.[f] !== "string" || !event[f]) return Promise.reject(new TypeError(`${f} is needed`));
      const p = queue.then(() => write(event)); queue = p.catch(() => {}); return p;
    },
    /** Newest first. @param {Filter} [filter] @returns {Promise<Entry[]>} */
    async query({ actor, action, target, from, to, limit = 100 } = {}) {
      const a = from && new Date(from).toISOString(), b = to && new Date(to).toISOString();
      /** @type {Entry[]} */ const out = [];
      await queue;
      for await (const e of store.read()) if ((!actor || e.actor === actor) && (!action || (action.endsWith("*") ? e.action.startsWith(action.slice(0, -1)) : e.action === action)) && (!target || e.target === target) && (!a || e.time >= a) && (!b || e.time <= b)) { out.push(e); if (out.length > limit) out.shift(); }
      return out.reverse();
    },
    /** The last entry's number and hash. Keep it somewhere else, to notice later if the end of the log was cut off. @returns {Promise<Head | null>} */
    async head() { await queue; return store.last(); },
    /** @param {Head} [expected] A head that you kept. @returns {Promise<Verified>} */
    async verify(expected) { await queue; return verify(store.read(), { key, expected }); },
    async close() { await queue; await store.close?.(); },
  };
}

/** @param {AsyncIterable<Entry> | Iterable<Entry>} entries @param {{ key?: string, expected?: Head }} [options] @returns {Promise<Verified>} */
export async function verify(entries, { key, expected } = {}) {
  /** @type {Head | null} */ let head = null; let seen = !expected;
  const bad = (/** @type {number} */ seq, /** @type {string} */ message) => ({ ok: false, entries: head?.seq ?? 0, head, problem: { seq, message } });
  try {
    for await (const e of entries) {
      /** @type {number} */ const want = (head?.seq ?? 0) + 1;
      if (e?.seq !== want) return bad(want, `Entry ${want} is missing or out of order`);
      if (e.prev !== (head?.hash ?? START)) return bad(want, `Entry ${want} doesn't follow the entry before it`);
      if (sign(e, key) !== e.hash) return bad(want, `Entry ${want} was changed, or the key is wrong`);
      head = { seq: e.seq, hash: e.hash };
      if (expected?.seq === e.seq) { if (expected.hash !== e.hash) return bad(want, `Entry ${want} isn't the one that you kept`); seen = true; }
    }
  } catch (e) { return bad((head?.seq ?? 0) + 1, `The log can't be read: ${/** @type {Error} */ (e).message}`); }
  return seen ? { ok: true, entries: head?.seq ?? 0, head } : bad(/** @type {Head} */ (expected).seq, `The log ends at entry ${head?.seq ?? 0}, but entry ${expected?.seq} existed`);
}

/** For tests. @returns {Store & { entries: Entry[] }} */
export function memoryStore() {
  /** @type {Entry[]} */ const entries = [];
  return { entries, async last() { const e = entries.at(-1); return e ? { seq: e.seq, hash: e.hash } : null; }, async append(e) { if (e.seq !== entries.length + 1) throw Object.assign(new Error("This number exists"), { code: "CONFLICT" }); entries.push(structuredClone(e)); }, async *read() { yield* structuredClone(entries); } };
}

/** @param {string} file @returns {AsyncGenerator<Entry>} */
export async function* readFileEntries(file) { for await (const line of createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity })) if (line) yield JSON.parse(line); }

/**
 * One JSON line for each entry. One process writes to a file at a time.
 * @param {string} file @returns {Promise<Store>}
 */
export async function fileStore(file) {
  await mkdir(dirname(file), { recursive: true });
  const lock = `${file}.lock`, me = JSON.stringify({ pid: process.pid, host: hostname(), id: randomUUID() });
  for (let i = 0; ; i++) {
    try { const l = await open(lock, "wx", 0o600); await l.writeFile(me); await l.close(); break; } catch (e) {
      if (/** @type {any} */ (e).code !== "EEXIST" || i > 5) throw e;
      const text = await readFile(lock, "utf8").catch(() => null); if (text === null) continue; // just released
      /** @type {{ pid?: number, host?: string }} */ let o = {}; try { o = JSON.parse(text); } catch { /* being written, or broken */ }
      const alive = o.host !== hostname() || !o.pid || (o.pid === process.pid ? HELD.has(lock) : (() => { try { process.kill(/** @type {number} */ (o.pid), 0); return true; } catch (x) { return /** @type {any} */ (x).code === "EPERM"; } })());
      if (alive) throw new Error(`${file} is in use by process ${o.pid ?? "unknown"} on ${o.host ?? "unknown"}. If that isn't true, delete ${lock}`, { cause: e });
      await unlink(lock).catch(() => {}); await new Promise((r) => setTimeout(r, 20 + Math.random() * 80));
    }
  }
  if ((await readFile(lock, "utf8").catch(() => "")) !== me) throw new Error(`${file} is in use by another process`);
  HELD.add(lock);
  const free = async () => { HELD.delete(lock); if ((await readFile(lock, "utf8").catch(() => "")) === me) await unlink(lock).catch(() => {}); };
  try {
    const f = await open(file, "a+", 0o600);
    // A crash can leave half a line. It was never confirmed to anyone, so it goes.
    const { size } = await f.stat(); let end = size; const b = Buffer.alloc(65536);
    while (end > 0) { const from = Math.max(0, end - b.length), { bytesRead } = await f.read(b, 0, end - from, from), i = b.subarray(0, bytesRead).lastIndexOf(10); if (i >= 0) { end = from + i + 1; break; } end = from; }
    if (end !== size) { await f.truncate(end); await f.sync(); }
    /** @type {Head | null} */ let last = null;
    for await (const e of readFileEntries(file)) last = { seq: e.seq, hash: e.hash };
    let length = end, broken = false;
    return {
      last: async () => last, read: () => readFileEntries(file),
      async append(e) {
        if (broken) throw new Error("The log couldn't be written before. Open it again");
        const line = Buffer.from(`${JSON.stringify(e)}\n`);
        try { await f.appendFile(line); await f.datasync(); } catch (x) { await f.truncate(length).catch(() => { broken = true; }); throw x; }
        length += line.length; last = { seq: e.seq, hash: e.hash };
      },
      async close() { await f.close(); await free(); },
    };
  } catch (e) { await free(); throw e; }
}
/** Locks that this process holds. @type {Set<string>} */ const HELD = new Set();
