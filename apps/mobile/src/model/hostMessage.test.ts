import { withFirstMessage } from "./hostMessage";

it("fills in the message for a WhatsApp number only", () => {
  expect(withFirstMessage("https://wa.me/12025550100", "Hi, is there room for 1 & a bag?")).toBe(
    "https://wa.me/12025550100?text=Hi%2C%20is%20there%20room%20for%201%20%26%20a%20bag%3F",
  );
  for (const link of ["https://chat.whatsapp.com/abc", "https://www.instagram.com/some.host/", "https://wa.me/12025550100?text=mine"]) {
    expect(withFirstMessage(link, "Hi")).toBe(link);
  }
});
