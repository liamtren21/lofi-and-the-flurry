import { heroPoints } from '../leaderboard/score-rules.js';
import { chapters } from '../story/melody.js';
import type { NightWorld } from './night-world.js';
import type { ReportView } from '../ui/report.js';
import { HOURS, roundTitle, tollWord } from '../story/hours.js';
import type { NightOutcome } from './director.js';
import type { FightFoe } from './fight-retry.js';
import { loadKeepsakes } from './keepsake-book.js';
import { KEEPSAKES } from '../items/keepsake-plan.js';

/** The report's words for a finished hour: what it counted, and what comes next. */
export function reportView(outcome: NightOutcome, world: NightWorld): ReportView {
  const lanternValue = outcome.lanternsTonight > 0 ? `+${outcome.lanternsTonight} · ${outcome.lanterns} of ${outcome.totalLanterns}` : `${outcome.lanterns} of ${outcome.totalLanterns}`;
  const stats: ReportView['stats'] = [
    { label: 'Gifts delivered', value: String(outcome.pumpkins), tone: 'gain', icon: 'pumpkin' },
    { label: 'New Kottar', value: String(outcome.hatched), tone: 'gain', icon: 'wick' },
    { label: 'Lanterns burning', value: lanternValue, tone: 'gain', icon: 'lantern' },
    thornsStat(world),
    takenStat(outcome),
    { label: 'Lost in the dark', value: String(outcome.lost), tone: 'loss', icon: 'dark' },
    { label: outcome.victory ? 'Your crew at dawn' : 'Your crew next hour', value: String(outcome.survivors), tone: 'total', icon: 'wick' },
  ];
  // Keepsakes found this hour, and the book's tally.
  const keepsakes = world.keepsakes.tonight.length;
  if (keepsakes > 0) stats.splice(4, 0, { label: 'Keepsakes found', value: `+${keepsakes} · ${loadKeepsakes().size} of ${KEEPSAKES.length}`, tone: 'gain', icon: 'keepsake' });
  // Gusts only snuff: a blown-out Wick that was relit is still in the crew, so this is told, not counted as a loss.
  if (outcome.blown > 0) stats.splice(stats.length - 1, 0, { label: 'Kottar chilled by the wind', value: String(outcome.blown), icon: 'wind' });
  const kicker = outcome.night > HOURS ? 'ANOTHER CHRISTMAS EVE' : `${roundTitle(outcome.night)} · HOUR ${outcome.night} OF ${HOURS}`;
  if (outcome.gameOver) return gameOverView(outcome, world, kicker);
  if (outcome.victory) return endingView(outcome);
  if (outcome.retry) {
    stats[stats.length - 1] = { label: 'Your crew to try again', value: String(outcome.crewAtStart), tone: 'total', icon: 'wick' };
    const goal = outcome.retry.charAt(0).toLowerCase() + outcome.retry.slice(1);
    return { kicker, title: 'The hour is not done', line: `The clock rolls back an hour. Your Kottar are waiting by the tree. The lamps you lit and paths you cleared are still yours.`,
      stats: counted(stats), next: 'TRY AGAIN', verdict: { title: "TIME'S UP", why: `The bell rang before you could ${goal}.` } };
  }
  const grew = outcome.survivors > outcome.crewAtStart;
  const line = outcome.night > HOURS ? (grew ? 'We’ll need a bigger sleigh next year!' : 'A hard hour. Keep the crew together.')
    : chapters[outcome.night-1]?.report || 'The star is home.';
  return { kicker, title: outcome.night<=4 ? 'Note '+outcome.night+' of 4' : 'Home by midnight', line, stats: counted(stats), next: 'NEXT HOUR',
    hero: { value: String(outcome.survivors), label: 'Kottar for the next hour', note: change(outcome.survivors - outcome.crewAtStart) } };
}

type Stat = ReportView['stats'][number];
/** Kottar carried off tonight: by the Gloam or its brood, or once it is beaten the Snuffer's crows. */
const takenStat = (outcome: NightOutcome): Stat =>
  ({ label: 'Carried off', value: String(outcome.taken), tone: 'loss', icon: outcome.gloamBeaten ? 'dark' : 'gloam' });
/** The thorns burned so far, of all the woods'. */
const thornsStat = (world: NightWorld): Stat =>
  ({ label: 'Paths opened', value: `${world.brambles.clearedIds.length} / ${world.brambles.list.length}`, tone: 'gain', icon: 'thorns' });

/**
 * Every flame out (Oct 14 2026, Ricardo: "a proper game over screen"): GAME OVER under a snuffed Wick whose last ember
 * dies into smoke, and the way on (Oct 15 2026: the verdict first, the rest a press away); behind it what was lost, then
 * only what the hour played again keeps (the lanterns, the thorns, the keepsakes; the Wicks hatched tonight are not
 * kept), and the crew to try again with (report.html, `data-gameover`). Lost in a boss's fight, the way on is back to it
 * with the Wicks that fought it (`NightOutcome.fightRetry`).
 */
/** A boss's fight lost, in its own words (`kept`: some of it stays burned). */
const FIGHT_LOST: Record<FightFoe, (kept: boolean) => Pick<ReportView, 'title' | 'line' | 'verdict'>> = {
  snuffer: kept => ({ title: 'Back to the beacon',
    line: `Meet Julbocken at the beacon with your Kottar${kept ? ', and pick up where you left off with the sleigh' : ''}.`,
    verdict: { title: 'GAME OVER', why: 'The sleigh scattered your Kottar. Aim for the runners first.' } }),
  gloam: kept => ({ title: 'Back to the Old Well',
    line: `Try again at the well with the same Kottar${kept ? '. Nystan is still hurt' : ''}.`,
    verdict: { title: 'GAME OVER', why: 'Nystan scattered the Kottar.' } }),
};

function gameOverView(outcome: NightOutcome, world: NightWorld, kicker: string): ReportView {
  const stats: ReportView['stats'] = [{ label: 'Kottar lost', value: String(outcome.lost), tone: 'loss', icon: 'dark' }];
  if (outcome.taken > 0) stats.push(takenStat(outcome));
  stats.push({ label: 'Lanterns still burning', value: `${outcome.lanterns} of ${outcome.totalLanterns}`, tone: 'gain', icon: 'lantern' });
  stats.push(thornsStat(world));
  const keepsakes = world.keepsakes.tonight.length;
  if (keepsakes > 0) stats.push({ label: 'Keepsakes kept', value: `+${keepsakes} · ${loadKeepsakes().size} of ${KEEPSAKES.length}`, tone: 'gain', icon: 'keepsake' });
  // (Lost in a boss's fight: back to it with the Wicks that fought it, not the whole hour again.)
  const fight = outcome.fightRetry;
  stats.push({ label: 'Your crew to try again', value: String(fight ? fight.crew : outcome.crewAtStart), tone: 'total', icon: 'wick' });
  if (fight) return { ...FIGHT_LOST[fight.foe](fight.thirds > 0), kicker, stats, next: 'TRY AGAIN', danger: true, gameOver: true };
  return { kicker, title: 'The hour turns back',
    line: 'The clock rolls back. You’ll start with the same Kottar. Lamps stay lit and paths stay open.',
    stats, next: 'TRY AGAIN', danger: true, gameOver: true, verdict: { title: 'GAME OVER', why: 'The last Kottar lost its glow.' } };
}

/**
 * Dawn after the last hour, the end of the story (Oct 12 2026): the Wicks home at dawn first, the whole night in numbers
 * (every hour played, those played again too) and the credits a medallion each away (report.html), and PLAY ON into the
 * epilogue's hours.
 */
function endingView(outcome: NightOutcome): ReportView {
  const run = outcome.run, stats: ReportView['stats'] = [];
  if (run) {
    stats.push({ label: 'Christmas Heroes', value: String(heroPoints(run.pumpkins, outcome.lanterns, outcome.survivors)) });
    stats.push({ label: 'Gifts under the tree', value: String(run.pumpkins), tone: 'gain', icon: 'pumpkin' });
    stats.push({ label: 'Kottar rescued', value: String(run.rescued), tone: 'gain', icon: 'wick' });
  }
  stats.push({ label: 'Lanterns burning', value: `${outcome.lanterns} of ${outcome.totalLanterns}`, tone: 'gain', icon: 'lantern' });
  stats.push({ label: 'Christmas memories', value: `${loadKeepsakes().size} of ${KEEPSAKES.length}`, tone: 'gain', icon: 'keepsake' });
  if (run && run.lost > 0) stats.push({ label: 'Kottar lost', value: String(run.lost), tone: 'loss', icon: 'dark' });
  if (run && run.tries > 0) stats.push({ label: 'Hours played again', value: String(run.tries) });
  if (run && run.seconds > 0) stats.push({ label: 'Time in the village', value: clockTime(run.seconds) });
  stats.push({ label: 'Kottar home at dawn', value: String(outcome.survivors), tone: 'total', icon: 'wick' });
  return { kicker: 'DAWN · THE END', title: 'The star is home',
    line: 'Gunnar has a gift of his own. The star shines above the village, and the Kottar are home. Merry Christmas!',
    stats, next: 'PLAY ON', ending: true, hero: { value: String(outcome.survivors), label: 'Kottar home at dawn' } };
}

/** What happened (a ledger of noughts buried it); totals and standings ("4 of 10") always stay. */
const counted = (stats: ReportView['stats']): ReportView['stats'] => stats.filter(stat => stat.tone === 'total' || stat.value !== '0');

/** How the crew changed over the hour ("+6 this hour", "−3 this hour"), or nothing when it held. */
function change(delta: number): string | undefined {
  return delta > 0 ? `+${delta} this hour` : delta < 0 ? `\u2212${-delta} this hour` : undefined;
}

/** "47:05", or "1:02:09" past an hour. */
function clockTime(seconds: number): string {
  const pad = (n: number): string => String(n).padStart(2, '0'), hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds % 60)}` : `${minutes}:${pad(seconds % 60)}`;
}
