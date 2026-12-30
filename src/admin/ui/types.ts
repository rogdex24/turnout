/** Response shapes come straight from the API functions, so the two cannot drift. */
import type {
  createMute,
  getAccount,
  getEvent,
  getHostNumbers,
  getNumbers,
  getRun,
  getSearches,
  listAdminReels,
  listAdminReviews,
  listComingAlone,
  listEvents,
  listFailedNotices,
  listMutes,
  listOrganisers,
  listRsvps,
  listRuns,
  listSources,
} from "../api";
import type { listPlaces } from "../cityPlaces";
import type { listEditions } from "../editions";
import type { addAccountsAction, followAdHostAction, listAccounts, listAdHosts, listPosts, readAccountAction } from "../posts";

export type SourcesResponse = { sources: ReturnType<typeof listSources> };
export type RunsResponse = ReturnType<typeof listRuns>;
export type Run = RunsResponse["runs"][number];
export type RunDetail = ReturnType<typeof getRun>;
export type EventsResponse = ReturnType<typeof listEvents>;
export type EventRow = EventsResponse["events"][number];
export type EventDetail = ReturnType<typeof getEvent>;
export type EditionsResponse = ReturnType<typeof listEditions>;
export type Edition = EditionsResponse["editions"][number];
export type PlacesResponse = ReturnType<typeof listPlaces>;
export type Place = PlacesResponse["places"][number];
export type PostsResponse = ReturnType<typeof listPosts>;
export type WaitingPost = PostsResponse["waiting"][number];
export type MutesResponse = ReturnType<typeof listMutes>;
export type Mute = ReturnType<typeof createMute>;
export type OrganisersResponse = ReturnType<typeof listOrganisers>;
export type Organiser = OrganisersResponse["organisers"][number];
export type Series = OrganisersResponse["series"][number];

/** The harness writes this per agent source (docs/technical/agent-harness.md). Every field is optional because the file is read, not trusted. */
export interface AgentReport {
  harness?: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  emitted?: number | unknown[];
  accepted?: number | unknown[];
  quarantined?: { record?: unknown; reason?: string }[];
  rejected?: { line?: unknown; reason?: string }[];
}

export type AccountResponse = ReturnType<typeof getAccount>;
export type NoticesResponse = ReturnType<typeof listFailedNotices>;

export type AccountsResponse = ReturnType<typeof listAccounts>;
export type AdHostsResponse = ReturnType<typeof listAdHosts>;
export type FollowAdHostResponse = ReturnType<typeof followAdHostAction>;
export type AddAccountsResponse = ReturnType<typeof addAccountsAction>;
export type ReadAccountResponse = Awaited<ReturnType<typeof readAccountAction>>;

export type ReelsResponse = ReturnType<typeof listAdminReels>;

export type ReviewsResponse = ReturnType<typeof listAdminReviews>;

export type ComingAloneResponse = ReturnType<typeof listComingAlone>;

export type LeadsResponse = ReturnType<typeof listRsvps>;

export type NumbersResponse = ReturnType<typeof getNumbers>;
export type HostNumbersResponse = ReturnType<typeof getHostNumbers>;
export type SearchesResponse = ReturnType<typeof getSearches>;
