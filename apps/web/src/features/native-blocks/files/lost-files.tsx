import { useEffect, useMemo, useSyncExternalStore } from "react";

import { useNotice } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { Upload } from "@/sync/records/uploads";
import { useShown } from "@/sync/records/use-records";
import { whyNot } from "./why";

/** Says which files did not get to their records while somebody looked at something else. */
export function LostFiles() {
  const { uploads } = useSource().records;
  const unseen = useSyncExternalStore(uploads.watch, uploads.unseen);
  const ids = [...new Set(unseen.map(({ about }) => about.id))];
  return ids.map((id) => <LostOn key={id} files={unseen.filter(({ about }) => about.id === id)} />);
}
function LostOn({ files }: { files: Upload[] }) {
  const { records, open } = useSource();
  const { tell, close } = useNotice();
  const [{ name, about }] = files as [Upload];
  const { kind, id } = about;
  useShown(records, [id]);
  const called = useSyncExternalStore(
    (changed) => records.watch(id, changed),
    () => (records.isMissing(id) ? undefined : records.called(id)),
  );
  const key = `files ${id}`;
  const said = useMemo(
    () => ({
      said: `${files.length === 1 ? name : `${String(files.length)} files`} ${files.length === 1 ? "was" : "were"} not added to ${called ?? `the ${kind}`}`,
      why: [...new Set(files.map(whyNot))].join(" "),
    }),
    [files, name, called, kind],
  );
  useEffect(() => {
    tell(key, {
      ...said,
      does: { name: "Show", act: () => open(kind as RecordKind, id, { part: "Files" }) },
      dismissed: () => records.uploads.seen(id),
    });
  }, [tell, key, said, open, kind, id, records]);
  // Somebody looks at them now. If only this page goes away, the next one says it again.
  useEffect(
    () => () => {
      if (!records.uploads.unseen().some(({ about }) => about.id === id)) close(key);
    },
    [records, close, key, id],
  );
  return null;
}
