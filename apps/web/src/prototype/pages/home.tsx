// PROTOTYPE ONLY. Home: five cross-block overview variations driven by the "home" tweak:
// cards (block status cards), dashboard (GTM & ops numbers), today (my work + week schedule),
// recent (jump back in + pinned), and feed (what changed). Empty workspaces show HomeFirst.
import { Home } from "lucide-react";

import { useBlocks } from "../nav";
import { PageHeader } from "../shared/content";
import { useTweak } from "../tweaks";
import HomeCards from "./home-cards";
import HomeDashboard from "./home-dashboard";
import HomeFeed from "./home-feed";
import HomeFirst from "./home-first";
import HomeRecent from "./home-recent";
import HomeToday from "./home-today";

export default function HomePage() {
  const variant = useTweak("home");
  const blocks = useBlocks();
  return (
    <>
      <PageHeader title="Home" icon={<Home className="size-4 shrink-0 text-muted-foreground" />} />
      {blocks.length === 0 ? (
        <HomeFirst />
      ) : variant === "dashboard" ? (
        <HomeDashboard />
      ) : variant === "today" ? (
        <HomeToday />
      ) : variant === "recent" ? (
        <HomeRecent />
      ) : variant === "feed" ? (
        <HomeFeed />
      ) : (
        <HomeCards />
      )}
    </>
  );
}
