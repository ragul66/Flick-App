/**
 * Saved chat history on the phone, in SQLite: one row per message.
 *
 * Replaces the old AsyncStorage copy (one JSON string per chat, rewritten whole on every change
 * and cut to the last 200 messages). Now every message ever loaded is kept, a change writes only
 * the rows that changed, and older messages can be read page by page (scrolling back offline).
 *
 * - On first start the old AsyncStorage chats are copied in (once; the old copies are left as
 *   they were, so nothing is lost if anything goes wrong).
 * - If the native SQLite module isn't there (an app build without it), localStorage.js keeps
 *   using AsyncStorage exactly as before.
 *
 * Messages are stored per chat key (localStorage.js normalizeChatKey) with their time `ts`.
 */
import type { ChatMessage } from '../types/messages';

export type Scalar = string | number | null;
export type Row = Record<string, unknown>;

/** The few SQLite operations the store needs (op-sqlite on the phone, node:sqlite in tests). */
export interface SqlDriver {
  execute(sql: string, params?: Scalar[]): Promise<Row[]>;
  /** Runs all of these in one transaction: all or nothing. */
  executeBatch(commands: Array<[string, Scalar[]]>): Promise<void>;
}

/** Where the old AsyncStorage copies are read from (once). */
export interface LegacySource {
  /** [chatKey, raw JSON string] for every saved chat */
  entries(): Promise<Array<[string, string | null]>>;
}

// Missing `ts` (very old entries, or nothing at all) sorts as newest, like it did on screen
const NO_TS = 9e15;
const LEGACY_IMPORTED = 'legacy_asyncstorage_imported';

const SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS messages (
     chat_key TEXT NOT NULL,
     id TEXT NOT NULL,
     ts INTEGER,
     data TEXT NOT NULL,
     PRIMARY KEY (chat_key, id)
   )`,
  'CREATE INDEX IF NOT EXISTS ix_messages_chat_ts ON messages (chat_key, ts)',
  'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)',
];

const tsOf = (m: ChatMessage): number | null => (typeof m.ts === 'number' && isFinite(m.ts) ? m.ts : null);

/** First copy of each id wins; messages without an id can't be kept (they were never read back). */
function dedupe(messages: ChatMessage[]): ChatMessage[] {
  const seen = new Set<string>();
  const out: ChatMessage[] = [];
  for (const m of messages) {
    const id = String(m?.id ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(m);
  }
  return out;
}

function parseRows(rows: Row[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const r of rows) {
    try {
      const m = JSON.parse(String(r.data));
      if (m && m.id != null) out.push(m);
    } catch {
      /* unreadable row: skip it */
    }
  }
  return out;
}

export class MessageStore {
  private ready: Promise<void> | null = null;
  // Every write goes through here, one at a time, in the order they were asked for
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly db: SqlDriver, private readonly legacy?: LegacySource) {}

  /** Creates the tables and copies the old AsyncStorage chats in (first start only). */
  init(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        for (const sql of SCHEMA) await this.db.execute(sql);
        await this.importLegacy();
      })();
      this.ready.catch(() => {
        this.ready = null; // let the next call try again
      });
    }
    return this.ready;
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => this.init()).then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async importLegacy(): Promise<void> {
    if (!this.legacy) return;
    const done = await this.db.execute('SELECT value FROM meta WHERE key = ?', [LEGACY_IMPORTED]);
    if (done.length) return;
    let imported = 0;
    for (const [chatKey, raw] of await this.legacy.entries()) {
      let list: unknown;
      try {
        list = raw ? JSON.parse(raw) : null;
      } catch {
        continue; // a damaged entry: leave it, import the rest
      }
      if (!chatKey || !Array.isArray(list)) continue;
      const rows = dedupe(list as ChatMessage[]);
      if (!rows.length) continue;
      // OR IGNORE: running again (if the app closed half way) never overwrites newer data
      await this.db.executeBatch(
        rows.map((m) => [
          'INSERT OR IGNORE INTO messages (chat_key, id, ts, data) VALUES (?, ?, ?, ?)',
          [chatKey, String(m.id), tsOf(m), JSON.stringify(m)],
        ])
      );
      imported += rows.length;
    }
    await this.db.execute('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [LEGACY_IMPORTED, String(imported)]);
  }

  /** The newest `limit` messages of a chat, oldest first. */
  async latest(chatKey: string, limit = 200): Promise<ChatMessage[]> {
    await this.init();
    const rows = await this.db.execute(
      `SELECT data FROM messages WHERE chat_key = ?
       ORDER BY COALESCE(ts, ${NO_TS}) DESC, id DESC LIMIT ?`,
      [chatKey, limit]
    );
    return parseRows(rows).reverse();
  }

  /** Up to `limit` messages older than `beforeTs` (ms), oldest first: scrolling back offline. */
  async older(chatKey: string, beforeTs: number, limit = 30): Promise<ChatMessage[]> {
    await this.init();
    const rows = await this.db.execute(
      `SELECT data FROM messages WHERE chat_key = ? AND ts IS NOT NULL AND ts < ?
       ORDER BY ts DESC, id DESC LIMIT ?`,
      [chatKey, beforeTs, limit]
    );
    return parseRows(rows).reverse();
  }

  async count(chatKey: string): Promise<number> {
    await this.init();
    const rows = await this.db.execute('SELECT COUNT(*) AS n FROM messages WHERE chat_key = ?', [chatKey]);
    return Number(rows[0]?.n ?? 0);
  }

  /**
   * Makes the saved chat match `messages` from the oldest of them onwards: those are written
   * (only the ones that changed) and any saved message in that span that isn't among them is
   * removed (deleted on the server, or by the user). Older saved messages are kept, because the
   * screen holds only the part of the history it has loaded.
   *
   * `fromStart`: `messages` is the whole history (the server said so), so anything older goes too;
   * with an empty list that empties the chat.
   *
   * An empty list WITHOUT `fromStart` changes nothing. A screen that hasn't loaded its messages yet
   * holds an empty list, and saving that (a read receipt arriving just as a chat opens) used to wipe
   * the whole saved chat. Clearing a chat or deleting messages is done with clearChat() / remove().
   */
  replace(chatKey: string, messages: ChatMessage[], { fromStart = false } = {}): Promise<void> {
    return this.serial(async () => {
      const list = dedupe(messages);
      if (!list.length && !fromStart) return;
      const withTs = list.map(tsOf).filter((t): t is number => t !== null);
      const wholeChat = fromStart;
      const from = withTs.length ? Math.min(...withTs) : NO_TS;

      const existing = await this.db.execute(
        wholeChat
          ? 'SELECT id, data FROM messages WHERE chat_key = ?'
          : `SELECT id, data FROM messages WHERE chat_key = ? AND COALESCE(ts, ${NO_TS}) >= ?`,
        wholeChat ? [chatKey] : [chatKey, from]
      );
      const saved = new Map(existing.map((r) => [String(r.id), String(r.data)]));
      const keep = new Set(list.map((m) => String(m.id)));

      const commands: Array<[string, Scalar[]]> = [];
      for (const id of saved.keys()) {
        if (!keep.has(id)) commands.push(['DELETE FROM messages WHERE chat_key = ? AND id = ?', [chatKey, id]]);
      }
      for (const m of list) {
        const data = JSON.stringify(m);
        if (saved.get(String(m.id)) === data) continue; // unchanged
        commands.push([
          'INSERT OR REPLACE INTO messages (chat_key, id, ts, data) VALUES (?, ?, ?, ?)',
          [chatKey, String(m.id), tsOf(m), data],
        ]);
      }
      if (commands.length) await this.db.executeBatch(commands);
    });
  }

  /** Removes these messages (deleted for me or for everyone). */
  remove(chatKey: string, ids: string[]): Promise<void> {
    return this.serial(async () => {
      const list = ids.map(String).filter(Boolean);
      if (!list.length) return;
      await this.db.executeBatch(list.map((id) => ['DELETE FROM messages WHERE chat_key = ? AND id = ?', [chatKey, id]]));
    });
  }

  /** "Clear chat" / a deleted group: every saved message of this chat goes. */
  clearChat(chatKey: string): Promise<void> {
    return this.serial(async () => {
      await this.db.executeBatch([['DELETE FROM messages WHERE chat_key = ?', [chatKey]]]);
    });
  }

  /**
   * Saves the messages that aren't saved yet (history fetched from the server: historyFill.js).
   * Saved copies are never touched: they may be newer. Returns how many were added.
   */
  addMany(chatKey: string, messages: ChatMessage[]): Promise<number> {
    return this.serial(async () => {
      const list = dedupe(messages);
      if (!list.length) return 0;
      const count = async () =>
        Number((await this.db.execute('SELECT COUNT(*) AS n FROM messages WHERE chat_key = ?', [chatKey]))[0]?.n ?? 0);
      const before = await count();
      await this.db.executeBatch(
        list.map((m) => [
          'INSERT OR IGNORE INTO messages (chat_key, id, ts, data) VALUES (?, ?, ?, ?)',
          [chatKey, String(m.id), tsOf(m), JSON.stringify(m)],
        ])
      );
      return (await count()) - before;
    });
  }

  /** Every saved message of a chat with a picture or file (Moments), newest first. */
  async withMedia(chatKey: string): Promise<ChatMessage[]> {
    await this.init();
    const rows = await this.db.execute(
      `SELECT data FROM messages WHERE chat_key = ? AND data LIKE '%media_url%'
       ORDER BY COALESCE(ts, ${NO_TS}) DESC, id DESC`,
      [chatKey]
    );
    return parseRows(rows);
  }

  /** Adds a message, or merges these fields into the saved copy with the same id. */
  upsert(chatKey: string, message: ChatMessage, matchIds: string[] = []): Promise<void> {
    return this.serial(async () => {
      const ids = [String(message.id), ...matchIds.map(String)].filter(Boolean);
      if (!ids.length) return;
      const marks = ids.map(() => '?').join(', ');
      const found = await this.db.execute(
        `SELECT id, data FROM messages WHERE chat_key = ? AND id IN (${marks}) LIMIT 1`,
        [chatKey, ...ids]
      );
      const prev = found.length ? parseRows(found)[0] : null;
      const merged: ChatMessage = prev ? { ...prev, ...message } : message;
      const commands: Array<[string, Scalar[]]> = [];
      if (found.length && String(found[0].id) !== String(merged.id)) {
        commands.push(['DELETE FROM messages WHERE chat_key = ? AND id = ?', [chatKey, String(found[0].id)]]);
      }
      commands.push([
        'INSERT OR REPLACE INTO messages (chat_key, id, ts, data) VALUES (?, ?, ?, ?)',
        [chatKey, String(merged.id), tsOf(merged), JSON.stringify(merged)],
      ]);
      await this.db.executeBatch(commands);
    });
  }

  /**
   * Saves a message only if it isn't saved yet (messageInbox.js: a message that arrived while its
   * chat wasn't open). A saved copy is never touched: it may be newer (read, edited, reacted to).
   * Returns true if it was added.
   */
  addIfMissing(chatKey: string, message: ChatMessage): Promise<boolean> {
    return this.serial(async () => {
      const id = String(message?.id ?? '');
      if (!id) return false;
      const found = await this.db.execute('SELECT 1 AS hit FROM messages WHERE chat_key = ? AND id = ?', [chatKey, id]);
      if (found.length) return false;
      await this.db.executeBatch([
        [
          'INSERT OR IGNORE INTO messages (chat_key, id, ts, data) VALUES (?, ?, ?, ?)',
          [chatKey, id, tsOf(message), JSON.stringify(message)],
        ],
      ]);
      return true;
    });
  }

  /** Changes some fields of a saved message (e.g. its status). Does nothing if it isn't saved. */
  patch(chatKey: string, id: string, fields: Partial<ChatMessage>): Promise<void> {
    return this.serial(async () => {
      const found = await this.db.execute('SELECT data FROM messages WHERE chat_key = ? AND id = ?', [chatKey, id]);
      const prev = parseRows(found)[0];
      if (!prev) return;
      const next: ChatMessage = { ...prev, ...fields };
      await this.db.executeBatch([
        ['UPDATE messages SET data = ?, ts = ? WHERE chat_key = ? AND id = ?', [JSON.stringify(next), tsOf(next), chatKey, id]],
      ]);
    });
  }

  /** Removes every chat whose key isn't in `keep`. Returns how many chats were removed. */
  pruneExcept(keep: Set<string>): Promise<number> {
    return this.serial(async () => {
      const rows = await this.db.execute('SELECT DISTINCT chat_key FROM messages');
      const stale = rows.map((r) => String(r.chat_key)).filter((k) => !keep.has(k));
      if (stale.length) {
        await this.db.executeBatch(stale.map((k) => ['DELETE FROM messages WHERE chat_key = ?', [k]]));
      }
      return stale.length;
    });
  }

  /**
   * Chat backup (services/backup.js): writes a copy of every saved message to a new SQLite file
   * at `path` (which must not exist yet). Returns how many messages it holds.
   */
  exportTo(path: string): Promise<{ messages: number }> {
    return this.serial(async () => {
      const rows = await this.db.execute('SELECT COUNT(*) AS n FROM messages');
      await this.db.execute('VACUUM INTO ?', [path]);
      return { messages: Number(rows[0]?.n ?? 0) };
    });
  }

  /**
   * Restoring a backup: adds the messages in the backup file at `path` that aren't saved here.
   * Messages already saved stay as they are (they're the same or newer: edits, reactions…), so a
   * restore never loses anything. Returns how many were added and how many the backup holds.
   */
  mergeFrom(path: string): Promise<{ added: number; inBackup: number }> {
    return this.serial(async () => {
      await this.db.execute('ATTACH DATABASE ? AS backup', [path]);
      try {
        const table = await this.db.execute(
          "SELECT name FROM backup.sqlite_master WHERE type = 'table' AND name = 'messages'"
        );
        if (!table.length) throw new Error('This file is not a Flick chat backup');
        const count = async (from: string) => Number((await this.db.execute(`SELECT COUNT(*) AS n FROM ${from}`))[0]?.n ?? 0);
        const before = await count('main.messages');
        const inBackup = await count('backup.messages');
        await this.db.executeBatch([
          [
            'INSERT OR IGNORE INTO main.messages (chat_key, id, ts, data) SELECT chat_key, id, ts, data FROM backup.messages',
            [],
          ],
        ]);
        return { added: (await count('main.messages')) - before, inBackup };
      } finally {
        await this.db.execute('DETACH DATABASE backup');
      }
    });
  }

  /** Signing out: every saved message goes. The old AsyncStorage copies are cleared by the caller. */
  clearAll(): Promise<void> {
    return this.serial(async () => {
      // The import marker stays: the old copies are removed on sign-out too, nothing to import again
      await this.db.executeBatch([['DELETE FROM messages', []]]);
    });
  }
}

/* ------------------------------ the phone's SQLite ------------------------------ */

/**
 * op-sqlite as a SqlDriver, or null when the native module isn't in this app build
 * (then localStorage.js stays on AsyncStorage).
 */
export function openNativeDriver(name = 'flick-messages.sqlite'): SqlDriver | null {
  try {
    // Loaded lazily: requiring it in a build without the native module throws
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { open } = require('@op-engineering/op-sqlite');
    const db = open({ name });
    return {
      async execute(sql, params = []) {
        const res = await db.execute(sql, params);
        return (res?.rows ?? []) as Row[];
      },
      async executeBatch(commands) {
        await db.executeBatch(commands);
      },
    };
  } catch (e) {
    console.warn('[MessageStore] SQLite is not available, chats stay in AsyncStorage:', (e as Error)?.message);
    return null;
  }
}
