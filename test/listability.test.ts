import { expect, test } from "bun:test";
import { hasRealVenue } from "../src/catalog/listability.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { memoryDb } from "./helpers.js";

test("a venue name is real exactly when sync attaches a venue to it, so primary ranking and the public view agree", () => {
  const db = memoryDb();
  for (const name of [null, "", "  ", "\t", "TBD\t", "  TBA  ", "Venue TBD", "venue to be announced", "Lamakaan"]) {
    expect({ name, real: hasRealVenue(name) }).toEqual({ name, real: resolveVenueId(db, { name }) !== null });
  }
  db.close();
});
