// PROTOTYPE ONLY. Placeholder, replaced while the prototype is being built.
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";

export default function InboxPage() {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>Inbox</EmptyTitle>
        <EmptyDescription>Not drawn yet.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function InboxDetail(_props: { itemId: string }) {
  return null;
}
