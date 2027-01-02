import { useSource } from "@/features/records/source";
import { BoardPage } from "./board/board-page";
import { recordKinds } from "./kinds";
import { Failed, Loading } from "./list-states";
import { TablePage } from "./table-page";
import { useAllFields, useNeeded } from "./use-all-fields";
import { useView, type PageProps, type ViewProps } from "./use-view";

/** All records of a kind, or those that belong in one view, as a table or a board. */
export function RecordsPage(props: ViewProps & PageProps) {
  const { records } = useSource();
  const { isKnown, hasFailed, learn } = useAllFields(records, useNeeded(records, props.kind));
  const { many, views, board } = recordKinds[props.kind];
  // Nobody can say what stands in a column before its field is known.
  if (isKnown) return <Known {...props} />;
  if (hasFailed) return <Failed {...{ many }} retry={learn} />;
  const isBoard = !!board && (props.layout?.board ?? !!views?.[props.view ?? ""]?.isBoard);
  return <Loading {...{ many, isBoard }} />;
}
function Known({
  start,
  leave,
  opened,
  closePeek,
  trash,
  showView,
  ...asks
}: ViewProps & PageProps) {
  const looking = useView(asks);
  const props = { looking, start, leave, opened, closePeek, trash, showView };
  return looking.isBoard ? <BoardPage {...props} /> : <TablePage {...props} />;
}
