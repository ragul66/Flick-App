// A SqlDriver (see services/messageStore.ts) on Node's built-in SQLite, for tests.
const { DatabaseSync } = require('node:sqlite');

export function memorySqliteDriver() {
  const db = new DatabaseSync(':memory:');
  return {
    db,
    async execute(sql, params = []) {
      const stmt = db.prepare(sql);
      return /^\s*(select|pragma)/i.test(sql) ? stmt.all(...params) : (stmt.run(...params), []);
    },
    async executeBatch(commands) {
      db.exec('BEGIN');
      try {
        for (const [sql, params] of commands) db.prepare(sql).run(...(params || []));
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
