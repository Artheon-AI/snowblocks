// PROTOTYPE ONLY. Placeholder until the page for an external block is built.
import type { Block } from "../data";
import { PageHeader } from "../shared/content";

export default function ExternalPage({ block }: { block: Block }) {
  return <PageHeader title={block.name} />;
}
