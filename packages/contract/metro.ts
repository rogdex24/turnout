/**
 * The open stations of the Hyderabad Metro, in the order the trains stop. Zod-free.
 *
 * Points are from Wikidata (CC0), read on 2026-12-28. Names are the ones people say, without the sponsor ("Raidurg", not "Synchrony
 * Raidurg"). Not in the list: Falaknuma, which never opened, and the airport and Corridor IV lines, which are not built. A station on
 * two lines is one place here; the Green Line's JBS end, 600 m up the road, goes with Parade Ground.
 */
const LINES = {
  Red: [
    ["Miyapur", 17.49653, 78.37301],
    ["JNTU College", 17.49865, 78.38879],
    ["KPHB Colony", 17.49378, 78.4018],
    ["Kukatpally", 17.48512, 78.40937],
    ["Balanagar", 17.47694, 78.41781],
    ["Moosapet", 17.47188, 78.42612],
    ["Bharat Nagar", 17.464, 78.42787],
    ["Erragadda", 17.45667, 78.43292],
    ["ESI Hospital", 17.44747, 78.43727],
    ["SR Nagar", 17.44312, 78.44073],
    ["Ameerpet", 17.43569, 78.44459],
    ["Punjagutta", 17.42852, 78.45122],
    ["Irrum Manzil", 17.42023, 78.45635],
    ["Khairatabad", 17.41162, 78.46087],
    ["Lakdi-ka-pul", 17.40381, 78.4647],
    ["Assembly", 17.39811, 78.4708],
    ["Nampally", 17.39222, 78.47016],
    ["Gandhi Bhavan", 17.38608, 78.4731],
    ["Osmania Medical College", 17.38207, 78.4817],
    ["MG Bus Station", 17.37999, 78.48613],
    ["Malakpet", 17.37718, 78.49393],
    ["New Market", 17.37301, 78.50213],
    ["Musarambagh", 17.37126, 78.51107],
    ["Dilsukhnagar", 17.36854, 78.52507],
    ["Chaitanyapuri", 17.36829, 78.53578],
    ["Victoria Memorial", 17.3621, 78.54386],
    ["LB Nagar", 17.3497, 78.54797],
  ],
  Blue: [
    ["Nagole", 17.39077, 78.55869],
    ["Uppal", 17.39997, 78.55991],
    ["Stadium", 17.40743, 78.55419],
    ["NGRI", 17.41483, 78.54634],
    ["Habsiguda", 17.4202, 78.54054],
    ["Tarnaka", 17.42829, 78.52856],
    ["Mettuguda", 17.43532, 78.51919],
    ["Secunderabad East", 17.43596, 78.50538],
    ["Parade Ground", 17.44324, 78.49749],
    ["Paradise", 17.44353, 78.4851],
    ["Rasoolpura", 17.44347, 78.47594],
    ["Prakash Nagar", 17.44489, 78.46529],
    ["Begumpet", 17.43784, 78.45694],
    ["Ameerpet", 17.43569, 78.44459],
    ["Madhura Nagar", 17.43694, 78.43914],
    ["Yusufguda", 17.4351, 78.42692],
    ["Road No. 5 Jubilee Hills", 17.43005, 78.4232],
    ["Jubilee Hills Check Post", 17.42819, 78.41371],
    ["Peddamma Gudi", 17.43058, 78.40856],
    ["Madhapur", 17.43724, 78.40048],
    ["Durgam Cheruvu", 17.44293, 78.38758],
    ["Hitec City", 17.44901, 78.38314],
    ["Raidurg", 17.44219, 78.3772],
  ],
  Green: [
    ["Parade Ground", 17.44324, 78.49749],
    ["Secunderabad West", 17.4338, 78.49954],
    ["Gandhi Hospital", 17.42543, 78.50187],
    ["Musheerabad", 17.41875, 78.49941],
    ["RTC X Roads", 17.40705, 78.49681],
    ["Chikkadpally", 17.40036, 78.4949],
    ["Narayanguda", 17.39436, 78.48996],
    ["Sultan Bazaar", 17.38443, 78.48403],
    ["MG Bus Station", 17.37999, 78.48613],
  ],
} as const satisfies Record<string, readonly (readonly [name: string, lat: number, lng: number])[]>;

export type MetroLine = keyof typeof LINES;

export interface MetroStation {
  name: string;
  lat: number;
  lng: number;
  lines: MetroLine[];
  /** The lines that start and end here. */
  endOf: MetroLine[];
  /** Every line here ends here, so no train runs on. */
  end: boolean;
}

export const METRO_LINES = Object.keys(LINES) as MetroLine[];

/** The station names of one line, end to end. */
export const stationsOf = (line: MetroLine): string[] => LINES[line].map(([name]) => name);

const byName = new Map<string, MetroStation>();
for (const line of METRO_LINES) {
  LINES[line].forEach(([name, lat, lng], at, all) => {
    const station = byName.get(name) ?? { name, lat, lng, lines: [], endOf: [], end: false };
    station.lines.push(line);
    if (at === 0 || at === all.length - 1) station.endOf.push(line);
    station.end = station.endOf.length === station.lines.length;
    byName.set(name, station);
  });
}

export const METRO_STATIONS: readonly MetroStation[] = [...byName.values()];

/**
 * When the last trains leave the end stations, in Indian time. The official page says 23:00 for the Red and Blue Lines and 23:35 for the
 * Green Line. A newspaper (Siasat) says 23:00 for all three, so this is the earlier one. The words drop the time once `checkedOn` is
 * more than `METRO_CHECK_DAYS` old: read the page again, then change both.
 */
export const LAST_TRAIN = { hour: 23, checkedOn: "2026-12-28", url: "https://hmrl.co.in/train-timings/" } as const;

export const METRO_CHECK_DAYS = 90;
