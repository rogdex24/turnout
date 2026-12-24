import { haversineMetres, kmTo } from "./distance";

const here = { lat: 17.385, lng: 78.4867 };

describe("haversineMetres", () => {
  it("is zero for the same point and the same both ways", () => {
    const other = { lat: 17.4, lng: 78.5 };
    expect(haversineMetres(here, here)).toBe(0);
    expect(haversineMetres(here, other)).toBeCloseTo(haversineMetres(other, here), 6);
  });

  it("measures a known distance", () => {
    // Charminar to Hussain Sagar's Buddha statue is about 5.9 km as the crow flies.
    const charminar = { lat: 17.3616, lng: 78.4747 };
    const buddha = { lat: 17.4239, lng: 78.4738 };
    expect(haversineMetres(charminar, buddha)).toBeGreaterThan(6_800);
    expect(haversineMetres(charminar, buddha)).toBeLessThan(7_000);
  });

  it("holds across the antimeridian", () => {
    expect(haversineMetres({ lat: 0, lng: 179.9 }, { lat: 0, lng: -179.9 })).toBeCloseTo(22_239, -2);
  });
});

describe("kmTo", () => {
  it("gives one decimal in km", () => {
    // One degree of latitude is about 111.2 km.
    expect(kmTo(here, { lat: here.lat + 2.1 / 111.195, lng: here.lng })).toBe("2.1 km");
    expect(kmTo(here, { lat: here.lat + 5 / 111.195, lng: here.lng })).toBe("5.0 km");
  });

  it("never says 0.0 km, because the place is rounded", () => {
    expect(kmTo(here, here)).toBe("0.1 km");
  });

  it("is nothing while Near me is off, and for a venue with no exact point", () => {
    expect(kmTo(null, here)).toBeNull();
    expect(kmTo(here, { lat: null, lng: null })).toBeNull();
  });
});
