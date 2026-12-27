# @rkgiri/audit-log-kit

[![npm version](https://img.shields.io/npm/v/@rkgiri/audit-log-kit?color=CB3837)](https://www.npmjs.com/package/@rkgiri/audit-log-kit)
[![Node.js](https://img.shields.io/node/v/@rkgiri/audit-log-kit)](https://nodejs.org)
[![License: MIT](https://img.shields.io/npm/l/@rkgiri/audit-log-kit)](https://github.com/rishikgiri/audit-log-kit/blob/main/LICENSE)

Write down who did what in your app, in a log that shows if someone changed it. Every entry seals the one before it, so edits, gaps and entries slipped in later are found.

```js
import { createAuditLog, fileStore } from "@rkgiri/audit-log-kit";

const audit = createAuditLog({ store: await fileStore("logs/audit.jsonl"), key: process.env.AUDIT_LOG_KEY });

await audit.record({ actor: "ana", action: "user.create", target: "user:42" });
await audit.record({ actor: "ben", action: "user.delete", target: "user:42", details: { reason: "asked for it", password: "hunter2" } });

for (const e of await audit.query({ action: "user.*" })) console.log(e.seq, e.actor, e.action, e.target, e.details);
await audit.close();
```

```text
2 ben user.delete user:42 { reason: 'asked for it', password: '[hidden]' }
1 ana user.create user:42 {}
```

Passwords and tokens in `details` are hidden by themselves. Now someone edits the file and blames Ana:

```sh
sed -i 's/"actor":"ben"/"actor":"ana"/' logs/audit.jsonl
npx audit-log-kit verify logs/audit.jsonl
```

```text
NOT INTACT: Entry 2 was changed, or the key is wrong
```

No other packages needed.

**On this page:** [Install](#install) · [Set a key](#set-a-key) · [Record](#record) · [Search](#search) · [Check the log](#check-the-log) · [Options](#options) · [Your own store](#your-own-store) · [Good to know](#good-to-know) · [Related packages](#related-packages)

## Install

```sh
npm install @rkgiri/audit-log-kit
```

Needs Node.js 22.12 or newer. Has TypeScript types and works with `import` and `require`.

## Set a key

Without a key, someone who can change the file could also calculate all the seals again. With a key they can't, as long as they don't have it.

```sh
node -e "console.log(crypto.randomBytes(32).toString('hex'))"
```

Put the result into `AUDIT_LOG_KEY`, keep it out of Git, and don't store it next to the log. You need the same key to check the log later, so keep a copy in a safe place.

## Record

```js
await audit.record({
  actor: req.user.id,          // who
  action: "order.refund",      // what
  target: `order:${order.id}`, // to what
  details: { amount: 1999 },   // anything else that fits into JSON
});
```

`actor` and `action` are needed. The promise resolves when the entry is stored, so wait for it if the action must not happen without a record.

**Names for actions:** use a pattern such as `user.create`, `user.delete` and `order.refund`. Then you can search for `user.*`.

## Search

```js
await audit.query({ actor: "ana", action: "user.*", from: "2027-01-01", limit: 20 });
```

You can filter by `actor`, `action`, `target`, `from` and `to`. You get the newest entries first, up to 100 unless you set `limit`.

An entry has `seq`, `id`, `time`, `actor`, `action`, `target`, `details`, `prev` and `hash`.

## Check the log

In code, `await audit.verify()` returns `{ ok, entries, head, problem }`. On the command line:

```text
Intact: 2 entries
Head: 2:8d81c8edce763ff1b41dcbc4e1b307228876beb70ae8ab6ea2a8b301df691b4b
```

| What was done | Found? |
|---|---|
| An entry was changed | Yes |
| An entry in the middle was removed or added | Yes |
| All was calculated again without your key | Yes, if you use a key |
| The last entries were cut off | Only with a head that you kept |

**The head** is the number and hash of the last entry. Send it somewhere else now and then, such as to another server or by email. Later, check that it's still there:

```sh
npx audit-log-kit verify logs/audit.jsonl --head 2:3fa8…
```

In code, that's `await audit.head()` and `await audit.verify(head)`.

Exit code: 0 when it's intact, 1 when it isn't, 2 if the check couldn't run.

## Options

| `createAuditLog` | What it does |
|---|---|
| `store` | Where entries go: `await fileStore(file)`, `memoryStore()` for tests, or your own |
| `key` | Protects the seals. Strongly recommended |
| `hide` | More names of fields to hide in `details`, such as `["iban"]` |

## Your own store

`fileStore` is for one process at a time. For several servers, write a store for your database:

| Function | What it does |
|---|---|
| `last()` | Returns `{ seq, hash }` of the newest entry, or `null` |
| `append(entry)` | Saves an entry. Must fail with `code: "CONFLICT"` if the `seq` exists already. Then it's tried again with the next number |
| `read()` | Gives all entries from old to new, as an async iterator |
| `close()` | If you need it |

A table with a unique `seq` does that. In the database, allow the app to add rows, but not to change or delete them.

## Good to know

- `fileStore` survives a crash in the middle of writing: half a line at the end was never confirmed, so it's removed.
- It shows that something was changed. It can't prevent it or bring the old text back, so make backups.
- It can hold personal data. Think about how long you may keep it.
- It helps with an audit, but doesn't make you compliant with any standard by itself.

## Related packages

| Package | Use it to |
|---|---|
| [@rkgiri/log-sanitizer](https://www.npmjs.com/package/@rkgiri/log-sanitizer) | Keep passwords, tokens and private data out of your logs |
| [@rkgiri/idempotency-kit](https://www.npmjs.com/package/@rkgiri/idempotency-kit) | Stop double payments and orders when a request arrives twice |
| [@rkgiri/db-migration-guard](https://www.npmjs.com/package/@rkgiri/db-migration-guard) | Find SQL migrations that lose data or lock tables |
| [@rkgiri/webhook-guard](https://www.npmjs.com/package/@rkgiri/webhook-guard) | Check the signature of webhooks before your code acts on them |
| [@rkgiri/agent-observer](https://www.npmjs.com/package/@rkgiri/agent-observer) | See what your AI agent did: tools, steps, errors, time and tokens |

[See all packages](https://www.npmjs.com/~rkgiri)

## Help

Found a bug or have an idea? [Open an issue](https://github.com/rishikgiri/audit-log-kit/issues). More about this package is on [its page](https://rishikeshkumar.com/node-packages/audit-log-kit/).

## License

MIT, by [Rishikesh Giri](https://rishikeshkumar.com)
