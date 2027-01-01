/**
 * The Stolen Light happens in one Halloween night, 7 PM to midnight. The game's rounds (`Progress.night`, the round
 * engine and the score rules all still count them) are its five hours: round 1 is seven o'clock, round 5 the last
 * hour before midnight, and every round after the win replays that last hour of another Halloween.
 */
export const HOURS = 5;
const FIRST_HOUR = 19;
const WORDS = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];

/** The hour a round covers, on a 24-hour clock (19 … 23). */
export function hourOf(round: number): number { return FIRST_HOUR + Math.min(Math.max(round, 1), HOURS) - 1; }

/** The round (nine o'clock) from which Ingrid can be found: Well Lane and then the Well House come first; from the next hour on she is found as it opens. */
export const GRANNY_HOUR = 3;

/** "Hour 3" for a round; past the last hour, "Another Christmas Eve". */
export function hourName(round: number): string { return round > HOURS ? 'Another Christmas Eve' : `Hour ${Math.max(1, round)}`; }

/** "7 O'CLOCK" for the card of a round; past the last hour, another Christmas Eve. */
export function roundTitle(round: number): string {
  return round > HOURS ? 'ANOTHER CHRISTMAS EVE' : `${hourOf(round) - 12} O'CLOCK`;
}

/** The hour the bell strikes at the end of a round: "eight" … "midnight". */
export function tollWord(round: number): string {
  const struck = hourOf(round) + 1;
  return struck >= 24 ? 'midnight' : WORDS[struck % 12];
}

/** The same for a card: "8 O'CLOCK" … "MIDNIGHT". */
export function tollTitle(round: number): string {
  const struck = hourOf(round) + 1;
  return struck >= 24 ? 'MIDNIGHT' : `${struck - 12} O'CLOCK`;
}

/** The three ward lanterns: each guards a lane of the village and wakes its windows when it burns again. */
export type Ward = 'church' | 'well' | 'orchard';
export const WARDS: Record<Ward, { lane: string; line: string }> = {
  church: { lane: 'Churchyard Lane', line: 'story.ward.church' },
  well: { lane: 'Well Lane', line: 'story.ward.well' },
  orchard: { lane: 'Orchard Row', line: 'story.ward.orchard' },
};
