// PROTOTYPE ONLY. Placeholder, replaced while the prototype is being built.
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";

export default function RecordView(_props: { recordRef: string; mode: "peek" | "page" | "modal" }) {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>Record</EmptyTitle>
        <EmptyDescription>Not drawn yet.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
