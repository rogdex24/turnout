import { act, render, screen } from "@testing-library/react-native";
import { common } from "@/copy/common";
import { OFFLINE_SHOW_AFTER_MS, OFFLINE_STAY_MS, OfflineBar } from "./OfflineBar";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const bar = () => screen.queryByText(common.offlineBar);
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

it("shows at once on a page opened offline", async () => {
  await render(<OfflineBar offline />);
  expect(bar()).toBeOnTheScreen();
});

it("ignores a blip shorter than the wait", async () => {
  await render(<OfflineBar offline={false} />);
  await screen.rerender(<OfflineBar offline />);
  await wait(OFFLINE_SHOW_AFTER_MS - 100);
  await screen.rerender(<OfflineBar offline={false} />);
  await wait(OFFLINE_SHOW_AFTER_MS * 2);
  expect(bar()).toBeNull();
});

it("stays long enough to read once it is up", async () => {
  await render(<OfflineBar offline={false} />);
  await screen.rerender(<OfflineBar offline />);
  await wait(OFFLINE_SHOW_AFTER_MS);
  expect(bar()).toBeOnTheScreen();
  await screen.rerender(<OfflineBar offline={false} />);
  await wait(OFFLINE_STAY_MS - 100);
  expect(bar()).toBeOnTheScreen();
  await wait(200);
  expect(bar()).toBeNull();
});
