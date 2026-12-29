import {
  Ban,
  BellOff,
  CalendarDays,
  ChartColumn,
  Clapperboard,
  ClipboardList,
  Database,
  Hand,
  History,
  Inbox,
  ListOrdered,
  MapPin,
  MessageSquareText,
  Search,
  UserCog,
  UsersRound,
  VolumeX,
} from "lucide-react";
import { type ReactNode, useEffect } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { ThemeToggle } from "./components/theme-toggle";
import { AccountPage, AccountsPage } from "./pages/accounts";
import { BansPage } from "./pages/bans";
import { ComingAlonePage } from "./pages/coming-alone";
import { EventsPage } from "./pages/events";
import { LeadsPage } from "./pages/leads";
import { MutesPage } from "./pages/mutes";
import { NoticesPage } from "./pages/notices";
import { HostNumbersPage, NumbersPage } from "./pages/numbers";
import { OrganisersPage } from "./pages/organisers";
import { PicksPage } from "./pages/picks";
import { PlacesPage } from "./pages/places";
import { ReelsPage } from "./pages/reels";
import { ReviewQueuePage } from "./pages/review-queue";
import { ReviewsPage } from "./pages/reviews";
import { RunDetailPage } from "./pages/run-detail";
import { RunsPage } from "./pages/runs";
import { SearchesPage } from "./pages/searches";
import { SourcesPage } from "./pages/sources";
import { Link, navigate, useLocation } from "./router";

const NAV = [
  { to: "/runs", label: "Runs", icon: History },
  { to: "/sources", label: "Sources", icon: Database },
  { to: "/events", label: "Events", icon: CalendarDays },
  { to: "/review-queue", label: "To review", icon: Inbox },
  { to: "/organisers", label: "Hosts", icon: UsersRound },
  { to: "/picks", label: "Picks", icon: ListOrdered },
  { to: "/places", label: "Places", icon: MapPin },
  { to: "/numbers", label: "Numbers", icon: ChartColumn },
  { to: "/searches", label: "Searches", icon: Search },
  { to: "/mutes", label: "Mutes", icon: VolumeX },
  { to: "/accounts", label: "Accounts", icon: UserCog },
  { to: "/bans", label: "Ban list", icon: Ban },
  { to: "/notices", label: "Failed notices", icon: BellOff },
  { to: "/reels", label: "Reels", icon: Clapperboard },
  { to: "/reviews", label: "Reviews", icon: MessageSquareText },
  { to: "/leads", label: "Leads", icon: ClipboardList },
  { to: "/coming-alone", label: "Coming alone", icon: Hand },
];

function Page({ path }: { path: string }): ReactNode {
  const run = /^\/runs\/([^/]+)$/.exec(path);
  // group 1 is mandatory in the pattern
  if (run) return <RunDetailPage key={run[1]} id={decodeURIComponent(run[1]!)} />;
  const account = /^\/accounts\/([^/]+)$/.exec(path);
  if (account) return <AccountPage key={account[1]} id={decodeURIComponent(account[1]!)} />;
  const host = /^\/numbers\/([^/]+)$/.exec(path);
  if (host) return <HostNumbersPage key={host[1]} id={decodeURIComponent(host[1]!)} />;
  switch (path.replace(/\/+$/, "")) {
    case "/runs":
      return <RunsPage />;
    case "/sources":
      return <SourcesPage />;
    case "/events":
      return <EventsPage />;
    case "/review-queue":
      return <ReviewQueuePage />;
    case "/organisers":
      return <OrganisersPage />;
    case "/picks":
      return <PicksPage />;
    case "/places":
      return <PlacesPage />;
    case "/numbers":
      return <NumbersPage />;
    case "/searches":
      return <SearchesPage />;
    case "/mutes":
      return <MutesPage />;
    case "/accounts":
      return <AccountsPage />;
    case "/bans":
      return <BansPage />;
    case "/notices":
      return <NoticesPage />;
    case "/reels":
      return <ReelsPage />;
    case "/reviews":
      return <ReviewsPage />;
    case "/leads":
      return <LeadsPage />;
    case "/coming-alone":
      return <ComingAlonePage />;
    default:
      return <p className="text-muted-foreground text-sm">No such page. Pick one from the sidebar.</p>;
  }
}

export function App() {
  const { path } = useLocation();
  useEffect(() => {
    if (path === "/") navigate("/runs", { replace: true });
  }, [path]);

  return (
    <SidebarProvider>
      <Sidebar>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>hydsocial admin</SidebarGroupLabel>
            <SidebarMenu>
              {NAV.map(({ to, label, icon: Icon }) => (
                <SidebarMenuItem key={to}>
                  <SidebarMenuButton asChild isActive={path === to || path.startsWith(`${to}/`)}>
                    <Link to={to}>
                      <Icon />
                      {label}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <ThemeToggle />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="min-w-0">
        <header className="flex h-12 items-center gap-2 border-b px-4 md:hidden">
          <SidebarTrigger />
        </header>
        <div className="min-w-0 p-4 md:p-6">
          <Page path={path} />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
