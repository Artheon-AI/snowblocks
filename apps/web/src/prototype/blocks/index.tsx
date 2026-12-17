// PROTOTYPE ONLY. Placeholder, replaced while the prototype is being built.
import type { Block } from "../data";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";

export default function BlockScreen({ block, section }: { block: Block; section: string }) {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>
          {block.name} {section}
        </EmptyTitle>
        <EmptyDescription>Not drawn yet.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
