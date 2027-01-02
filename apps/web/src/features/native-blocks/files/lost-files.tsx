import { useEffect, useMemo, useSyncExternalStore } from "react";

import { useNotice } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { Upload } from "@/sync/records/uploads";
import { useOf, useShown } from "@/sync/records/use-records";
import { whereIs, whyNot } from "./why";

/** Says which files did not get to their records while somebody looked at something else. */
export function LostFiles() {
  const { uploads } = useSource().records;
  const unseen = useSyncExternalStore(uploads.watch, uploads.unseen);
  const ids = [...new Set(unseen.map(({ about }) => about.id))];
  return ids.map((id) => <LostOn key={id} files={unseen.filter(({ about }) => about.id === id)} />);
}
function LostOn({ files }: { files: Upload[] }) {
  const { records, canEdit, open } = useSource();
  const { uploads } = records;
  const { tell, close } = useNotice();
  const [{ name, about }] = files as [Upload];
  const { kind, id } = about;
  useShown(records, [id]);
  const called = useSyncExternalStore(
    (changed) => records.watch(id, changed),
    () => (records.isMissing(id) ? undefined : records.called(id)),
  );
  const where = useOf(records, id, () => whereIs(records, id));
  const key = `files ${id}`;
  const said = useMemo(
    () => ({
      said: `${files.length === 1 ? name : `${String(files.length)} files`} ${files.length === 1 ? "was" : "were"} not added to ${called ?? `the ${kind}`}`,
      why: [...new Set(files.map((file) => whyNot(file, where)))].join(" "),
    }),
    [files, name, called, kind, where],
  );
  useEffect(() => {
    const show = () => open(kind as RecordKind, id, { part: "Files" });
    const restore = () => {
      records.restore({ kind, id });
      show();
    };
    const does = { there: { name: "Show", act: show }, trash: { name: "Restore", act: restore } };
    tell(key, {
      ...said,
      // The page of one that is gone has no files, and nobody can bring it back.
      ...(where !== "gone" && (canEdit || where === "there") && { does: does[where] }),
      dismissed: () => {
        if (where === "gone") uploads.of(id).forEach((file) => uploads.drop(file.id));
        else uploads.seen(id);
      },
    });
  }, [tell, key, said, open, kind, id, records, uploads, canEdit, where]);
  // Somebody looks at them now. If only this page goes away, the next one says it again.
  useEffect(
    () => () => {
      if (!records.uploads.unseen().some(({ about }) => about.id === id)) close(key);
    },
    [records, close, key, id],
  );
  return null;
}
