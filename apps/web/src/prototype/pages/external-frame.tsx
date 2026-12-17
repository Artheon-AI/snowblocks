// PROTOTYPE ONLY. Placeholder, replaced while the prototype is being built.
import type { Block } from "../data";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";

export default function ExternalFrame({ block }: { block: Block }) {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>{block.name}</EmptyTitle>
        <EmptyDescription>Not drawn yet.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
