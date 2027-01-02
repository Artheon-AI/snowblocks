// Ask the page for the ordinary edits on exactly the rows used by the database test.
import { columnOf } from "../../../../web/src/sync/records/columns";
import { createForMany } from "../../../../web/src/sync/records/for-many";

const { fields, row, column, want, trash } = JSON.parse(process.argv[2]);
const kind = { kind: row.kind };
const change = createForMany({
  columnOf: (at) => columnOf(kind, fields, at.column),
  kindOf: () => kind,
  fields: new Map([[row.kind, fields]]),
  store: { get: (id) => ({ trashed_at: trash.includes(id) }), isGone: () => false },
});
console.log(JSON.stringify(change({ kind: row.kind, column }, row, want)));
