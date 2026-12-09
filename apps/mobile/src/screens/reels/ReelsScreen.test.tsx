import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { Reel } from "@turnout/contract/app/reels";
import { Text } from "react-native";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { reels as copy } from "@/copy/reels";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import type { ShowPageProps } from "./ReelPage";
import { ReelsScreen } from "./ReelsScreen";

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

afterEach(async () => {
  await settle();
  clearTestClients();
});

const reel = (n: number, saved = false): Reel => ({
  id: `reel-${n}`,
  source: "instagram",
  shortcode: `CODE${n}x`,
  showId: `show-${n}`,
  showTitle: `Show ${n}`,
  startsAt: "2026-12-12T13:30:00.000Z",
  saved,
});

const ShowPage = ({ publicId }: ShowPageProps) => <Text>{`show page ${publicId}`}</Text>;

async function open(routes: Record<string, RouteReply | RouteReply[]>) {
  const app = await createTestApp({ me: meFixture({ handle: { state: "approved" } }), welcomeSeen: true, routes });
  await render(
    <AppProviders deps={app.deps}>
      <ReelsScreen ShowPage={ShowPage} />
    </AppProviders>,
  );
  // The feed measures its frame before it draws a page.
  const reels = await screen.findByTestId("reels");
  await act(async () => fireEvent(reels, "layout", { nativeEvent: { layout: { width: 390, height: 844 } } }));
  await settle();
  return app;
}

describe("ReelsScreen", () => {
  test("shows the first reel's Instagram embed and its show", async () => {
    await open({ "GET /reels": json(200, { reels: [reel(1), reel(2)], next: null }) });
    const [embed] = await screen.findAllByTestId("reel-embed");
    expect(embed?.props.accessibilityHint).toBe("https://www.instagram.com/reel/CODE1x/embed/");
    expect(screen.getByText("Show 1")).toBeOnTheScreen();
    // The hint is hidden from screen readers, which read the show line instead.
    expect(screen.getAllByText(copy.swipeHint, { includeHiddenElements: true }).length).toBeGreaterThan(0);
    expect(screen.getByText("show page show-1")).toBeOnTheScreen();
  });

  test("the heart saves at once and sends the save", async () => {
    const app = await open({
      "GET /reels": json(200, { reels: [reel(1)], next: null }),
      "PUT /reels/reel-1/save": { status: 204, text: "", retryAfter: null },
    });
    await fireEvent.press(await screen.findByLabelText(copy.save));
    expect(await screen.findByLabelText(copy.saved)).toBeOnTheScreen();
    await waitFor(() => expect(app.transport.callsTo("PUT /reels/reel-1/save").length).toBe(1));
  });

  test("a refused save puts the heart back", async () => {
    await open({
      "GET /reels": json(200, { reels: [reel(1)], next: null }),
      "PUT /reels/reel-1/save": json(404, { error: { code: "not_found", message: "not found" } }),
    });
    await fireEvent.press(await screen.findByLabelText(copy.save));
    expect(await screen.findByLabelText(copy.save)).toBeOnTheScreen();
  });

  test("says so when there are no reels", async () => {
    await open({ "GET /reels": json(200, { reels: [], next: null }) });
    expect(await screen.findByText(copy.empty.title)).toBeOnTheScreen();
  });
});
