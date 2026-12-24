import { renderHook } from "@testing-library/react-native";
import { useHeldError } from "./useHeldError";

type State = { status: "loading" } | { status: "error"; kind: string } | { status: "ready"; n: number };

it("keeps the error through a retry, and drops it once the read answers", async () => {
  const { result, rerender } = await renderHook((state: State) => useHeldError(state), { initialProps: { status: "loading" } });
  expect(result.current).toEqual({ status: "loading" });
  await rerender({ status: "error", kind: "offline" });
  expect(result.current).toEqual({ status: "error", kind: "offline" });
  await rerender({ status: "loading" });
  expect(result.current).toEqual({ status: "error", kind: "offline", retrying: true });
  await rerender({ status: "error", kind: "server" });
  expect(result.current).toEqual({ status: "error", kind: "server" });
  await rerender({ status: "ready", n: 1 });
  expect(result.current).toEqual({ status: "ready", n: 1 });
  await rerender({ status: "loading" });
  expect(result.current).toEqual({ status: "loading" });
});
