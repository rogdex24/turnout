import { findEventCopy } from "./eventCopy";
import { eventFixture, eventPage } from "./eventFixtures";
import { queryKeys } from "./keys";
import { clearTestClients, testQueryClient } from "./testing";

afterEach(() => clearTestClients());

const pages = (...events: Parameters<typeof eventPage>[0][]) => ({
  pages: events.map((page) => eventPage(page)),
  pageParams: events.map(() => null),
});

it("looks through every page of every list, and takes the list read last", () => {
  const client = testQueryClient();
  client.setQueryData(queryKeys.eventsList({}), pages([eventFixture({ id: "other" })], [eventFixture({ price_min: 500 })]), {
    updatedAt: 1,
  });
  expect(findEventCopy(client, "monsoon-theory")?.price_min).toBe(500);
  client.setQueryData(queryKeys.eventsList({ organiser: "org-monsoon" }), pages([eventFixture({ price_min: 700 })]), { updatedAt: 2 });
  expect(findEventCopy(client, "monsoon-theory")?.price_min).toBe(700);
  expect(findEventCopy(client, "nowhere")).toBeUndefined();

  client.setQueryData(queryKeys.eventsHome(), [eventFixture({ price_min: 900 })], { updatedAt: 3 });
  expect(findEventCopy(client, "monsoon-theory")?.price_min).toBe(900);
});
