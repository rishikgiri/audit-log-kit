# @rkgiri/audit-log-kit

An audit trail for your app that shows if someone changed it.

```sh
npm install @rkgiri/audit-log-kit
```

Needs Node.js 22.12 or newer. Has TypeScript types and works with `import` and `require`.

## What it does

- Every entry seals the one before it, so changes and gaps show
- With a key, nobody without it can rewrite the log unseen
- Hides passwords and tokens by itself
- Search by person, action, target and time
- Survives a crash in the middle of writing

## Use it

```js
import { createAuditLog, fileStore } from "@rkgiri/audit-log-kit";

const audit = createAuditLog({ store: await fileStore("logs/audit.jsonl"), key: process.env.AUDIT_LOG_KEY });

await audit.record({ actor: "ana", action: "user.delete", target: "user:42", details: { reason: "asked for it" } });

console.log(await audit.query({ action: "user.*", limit: 10 }));
console.log((await audit.verify()).ok); // true
await audit.close();
```

## In the terminal

```sh
npx @rkgiri/audit-log-kit verify logs/audit.jsonl
```

Add `--help` to see all options.

## Good to know

- One process writes to a file at a time. For several servers, write a small store for your database with `last`, `append` and `read`.
- Cutting off the end can only be noticed if you keep `await audit.head()` somewhere else and pass it to `verify`.
- It helps with an audit, but doesn't make you compliant with any standard by itself.

## License

MIT, by [Rishikesh Giri](https://rishikeshkumar.com)
