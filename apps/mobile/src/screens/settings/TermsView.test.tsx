import { render, screen } from "@testing-library/react-native";
import { TERMS_SECTIONS, TERMS_VERSION } from "@turnout/contract/app/terms";
import { settings } from "@/copy/settings";
import { TermsView } from "./TermsView";

describe("TermsView", () => {
  it("shows the version and every section of the terms, the review guidelines included", async () => {
    await render(<TermsView onBack={() => undefined} />);
    expect(screen.getByTestId("terms-version")).toHaveTextContent(settings.terms.version(TERMS_VERSION));
    for (const section of TERMS_SECTIONS) {
      expect(screen.getByText(section.heading)).toBeOnTheScreen();
      for (const paragraph of section.paragraphs) expect(screen.getByText(paragraph)).toBeOnTheScreen();
    }
    expect(screen.getByText("Community guidelines for reviews")).toBeOnTheScreen();
  });
});
