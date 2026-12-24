/** Where a card is on the screen: its centre, and how wide it is drawn. */
export interface CardSpot {
  x: number;
  y: number;
  width: number;
}

type Spot = Omit<CardSpot, "width"> & { width: () => number };
let spot: Spot | null = null;

/** The name step says where its card is while it is open, so the moment that comes next can take the card from there. */
export function leaveCardAt(next: Spot | null): void {
  spot = next;
}

/** Read when it is taken: the card may still be growing into the room the keyboard left. */
export const cardSpot = (): CardSpot | null => spot && { ...spot, width: spot.width() };
