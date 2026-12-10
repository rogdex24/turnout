import { fireEvent, render, screen } from "@testing-library/react-native";
import { Linking } from "react-native";
import { common } from "@/copy/common";
import { UpdateRequired } from "./UpdateRequired";

describe("UpdateRequired", () => {
  afterEach(() => jest.restoreAllMocks());

  it("opens the store page", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    const url = "https://play.google.com/store/apps/details?id=com.turnout.app";
    await render(<UpdateRequired storeUrl={url} />);
    expect(screen.getByText(common.updateRequired.body)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("update-open-store"));
    expect(open).toHaveBeenCalledWith(url);
  });

  it("says to install the latest version where there is no store page", async () => {
    await render(<UpdateRequired storeUrl={null} />);
    expect(screen.getByText(common.updateRequired.noStore)).toBeOnTheScreen();
    expect(screen.queryByTestId("update-open-store")).toBeNull();
  });
});
