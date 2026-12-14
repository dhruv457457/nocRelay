// Exercise the compiled store locally. Translate only the two MySQL-specific constructs.
const { DatabaseSync } = require("node:sqlite");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const file = path.join(
  os.tmpdir(),
  "nocrelay-" + require("node:crypto").randomUUID() + ".sqlite",
);
let db = new DatabaseSync(file);
// SQLite's json_extract already unquotes string values.
const register = () => db.function("JSON_UNQUOTE", (value) => value);
register();
const adapter = {
  executeDDL: async (q) =>
    db.exec(q.replace(/, INDEX (?:due_idx|jira_ref|signal_idx).*/, ")")),
  prepare: (q) => ({
    bindParams: (...args) => ({
      execute: async () => {
        assert.doesNotMatch(
          q,
          /\b(?:OFFSET|LIMIT)\s+\?/i,
          "Forge SQL does not accept numeric pagination bindings",
        );
        const stmt = db.prepare(q.replace("INSERT IGNORE", "INSERT OR IGNORE"));
        return {
          rows: q.startsWith("SELECT")
            ? stmt.all(...args)
            : { affectedRows: stmt.run(...args).changes },
        };
      },
    }),
  }),
};
require.cache[require.resolve("@forge/sql")] = {
  exports: adapter,
  loaded: true,
};
module.exports = {
  reopen() {
    db.close();
    db = new DatabaseSync(file);
    register();
  },
  close() {
    db.close();
    fs.unlinkSync(file);
  },
};
