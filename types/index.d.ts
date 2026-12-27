/**
 * An audit trail in which every entry seals the one before it.
 * @param {{ store: Store, key?: string, hide?: string[] }} options With `key`, nobody without the key can rewrite the log unseen.
 */
export function createAuditLog({ store, key, hide }: {
    store: Store;
    key?: string;
    hide?: string[];
}): {
    /** Resolves when the entry is stored. @param {Event} event @returns {Promise<Entry>} */
    record(event: Event): Promise<Entry>;
    /** Newest first. @param {Filter} [filter] @returns {Promise<Entry[]>} */
    query({ actor, action, target, from, to, limit }?: Filter): Promise<Entry[]>;
    /** The last entry's number and hash. Keep it somewhere else, to notice later if the end of the log was cut off. @returns {Promise<Head | null>} */
    head(): Promise<Head | null>;
    /** @param {Head} [expected] A head that you kept. @returns {Promise<Verified>} */
    verify(expected?: Head): Promise<Verified>;
    close(): Promise<void>;
};
/** @param {AsyncIterable<Entry> | Iterable<Entry>} entries @param {{ key?: string, expected?: Head }} [options] @returns {Promise<Verified>} */
export function verify(entries: AsyncIterable<Entry> | Iterable<Entry>, { key, expected }?: {
    key?: string;
    expected?: Head;
}): Promise<Verified>;
/** For tests. @returns {Store & { entries: Entry[] }} */
export function memoryStore(): Store & {
    entries: Entry[];
};
/** @param {string} file @returns {AsyncGenerator<Entry>} */
export function readFileEntries(file: string): AsyncGenerator<Entry>;
/**
 * One JSON line for each entry. One process writes to a file at a time.
 * @param {string} file @returns {Promise<Store>}
 */
export function fileStore(file: string): Promise<Store>;
export type Event = {
    actor: string;
    action: string;
    target?: string;
    details?: Record<string, unknown>;
    time?: Date | string;
};
export type Entry = {
    seq: number;
    id: string;
    time: string;
    actor: string;
    action: string;
    target: string | null;
    details: Record<string, unknown>;
    prev: string;
    hash: string;
};
export type Head = {
    seq: number;
    hash: string;
};
export type Store = {
    last: () => Promise<Head | null>;
    /**
     * Must fail with `code: "CONFLICT"` when the seq exists, if several processes write.
     */
    append: (entry: Entry) => Promise<void>;
    /**
     * From old to new.
     */
    read: () => AsyncIterable<Entry>;
    close?: (() => Promise<void>) | undefined;
};
/**
 * An action may end with * ("user.*").
 */
export type Filter = {
    actor?: string;
    action?: string;
    target?: string;
    from?: Date | string;
    to?: Date | string;
    limit?: number;
};
export type Verified = {
    ok: boolean;
    entries: number;
    head: Head | null;
    problem?: {
        seq: number;
        message: string;
    };
};
