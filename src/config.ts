/**
 * Every tuning number in one place, grouped by the system that owns it. Distances are metres, speeds metres
 * per second, times seconds. Gameplay code reads these; presentation may add its own cosmetic constants.
 */

/** The fixed simulation step. Presentation interpolates between steps. */
export const STEP = 1 / 60;
/** On a struggling phone the night runs a little slower rather than spiralling into ever longer frames. */
export const MAX_STEPS_PER_FRAME = 3;

export const KEEPER = {
  radius: 0.32,
  speed: 4.4,
  acceleration: 26,
  /** The throwing hand at the end of its windup, out wide to the side (sideways, height, forward): Wicks leave from here. */
  throwHand: { side: 0.5, height: 0.78, ahead: -0.1 },
  /** Seconds a Wick takes to be snatched up into the throwing hand before it flies. */
  throwGrab: 0.09,
  /** A Wick standing alone joins the crew when the Keeper walks this close. */
  recruitRadius: 1.15,
  /**
   * The dodge roll: `time` seconds tumbling `speed` metres a second (easing off), blows pass through it for the first
   * `guard` seconds, `rest` before the next (one asked for up to `buffer` seconds early still comes); the crew scurries
   * after at `crew` times its pace.
   */
  roll: { time: 0.5, speed: 9.5, guard: 0.42, rest: 0.16, buffer: 0.22, crew: 1.6 },
  /**
   * Knocked down by a blow (the Snuffer's, the Gloam's charge): flat for `down` seconds, the crew round them within
   * `scatter` metres tumbling away still lit and dizzy for `dizzy` seconds before they run back; getting up, blows pass
   * through them for `wake` seconds.
   */
  struck: { down: 1.05, speed: 6.5, scatter: 4.5, dizzy: 1.2, wake: 0.8 },
  /**
   * The crew is the Keeper's life (Oct 14 2026, Ricardo: "the wicks we have = our health… 0 wicks = game over… stronger
   * attacks against me mean more wicks are defeated/flames out"; three hearts and a faint before): a blow that knocks
   * the Keeper flat puts out this many of the lit crew nearest them, for good (`Crew.strikeKeeper`); rolling through it
   * costs none. New Wicks (pumpkins fed to Old Jack) are new life (the prologue has no foes); every flame out is the
   * hour lost (`Director.crewCannotRecover`; in a fight, every flame in its arena).
   */
  // (The Snuffer's sweep 3, slam and dive 4, hush 2 until the Oct 15 2026 fairness pass: see `SNUFFER.breather`.)
  blows: { brood: 1, gloamBite: 2, gloamCharge: 1, gloamPounce: 2, snufferSweep: 2, snufferGrab: 2, snufferSlam: 3, snufferDive: 3, snufferHush: 1 },
} as const;

export const CREW = {
  /**
   * The crew's might (Oct 14 2026, Ricardo: "more wicks = more attack dmg to enemies and bosses"): every burn the crew
   * deals a foe (the Gloam, the Snuffer) is times `floor + rise * sqrt(lit / base)`, at most `most`: 0.82 with 3 lit,
   * 1 with 12, 1.3 with 48, 1.5 from about 100 (`Crew.might`). On top of more Wicks clinging and burning at once.
   */
  might: { base: 12, floor: 0.64, rise: 0.36, most: 1.5 },
  /** Wicks the very first night starts with. */
  startingCount: 8,
  /** Most Wicks out in the woods at once; more wait inside the Hearth. */
  fieldLimit: 100,
  radius: 0.17,
  speed: 4.9,
  acceleration: 22,
  /** Gap kept between neighbouring Wicks. */
  spacing: 0.44,
  /** Throws: horizontal speed, the most a throw reaches, and the repeat rate while the button is held. */
  throwSpeed: 10.5,
  throwRange: 9.5,
  throwInterval: 0.14,
  /** After landing, a Wick looks this far for something to do. */
  taskRadius: 1.35,
  /**
   * Arriving at a job (a lantern, thorns, a pumpkin): a Wick within `tight` metres of its place is there; jostled by the
   * others, within `loose` after `wait` seconds, or within `reach` after `giveUp` seconds, it starts work where it stands
   * (it shuffles into its place once there). Thrown Wicks take the free place nearest where they land.
   */
  arrive: { tight: 0.2, loose: 0.55, wait: 1.2, reach: 1.1, giveUp: 3 },
  /** A lit Wick passing this close to a snuffed one relights it. */
  relightRadius: 0.55,
  relightTime: 0.5,
  /** Seconds a hatched Wick takes to hop out of the Hearth. */
  hatchTime: 0.9,
} as const;

/** The music box's call: winding it plays the tune loud, and every Wick inside the growing ring comes running. */
export const CALL = {
  /** The call ring grows from `minRadius` to `maxRadius` while the button is held. */
  minRadius: 1.4,
  maxRadius: 6.5,
  growTime: 0.55,
  /** How far from the Keeper the ring may be placed. */
  reach: 9.5,
} as const;

export const LIGHT = {
  /** Window of the moving light map around the camera focus, and its resolution. */
  windowSize: 58,
  windowTexels: 128,
  /** Whole-map layer for lights that rarely change (Hearth, mushrooms, lanterns). */
  staticTexels: 288,
  /**
   * Bounce: a coarse, render-only copy of the moving lights spread wide and faint, the warm spill a crowd of flames
   * casts over the plants and trunks around it. Gameplay never reads it. Radius and intensity scale each light.
   */
  bounce: { texels: 64, radius: 2.4, intensity: 0.2 },
  /**
   * Render-only: how much of each flame's light the drawn layers gather into a hot heart that falls off like a real
   * flame's (0 the even disc gameplay reads … 1 all of it), for moving lights (the crew) and static ones (lanterns,
   * windows, Old Jack; steady glows keep the disc); `movingReach` scales a moving light's drawn radius. Brighter by the
   * flames, darker between and beyond them: the contrast of the concept art. Gameplay reads the even layers.
   */
  core: { moving: 0.35, movingReach: 0.9, static: 0.45 },
  /**
   * Render-only: how much brighter a surface close to a flame and level with it may get than the ground under it (the
   * square of the distances), for moving and static lights; and the least (far above or below the flame).
   */
  nearField: { moving: 2.4, static: 5, least: 0.12 },
  /**
   * Render-only: the flames nearest the camera's focus (`count` at most, crew and lamps) are also lit per pixel: each a
   * hot heart falling off with the square of the distance (`softness` metres: the flame's own size), gone at `reach`,
   * with its own glint on wet and glossy surfaces. `strength` turns a light's intensity into its heart's; `broad` is
   * what the drawn light map keeps of each moving light (the heart has moved to the per-pixel light), so a crowd lights
   * its ground in hot spots and dark gaps instead of one even blaze. Lights wider than `widest` (Old Jack) stay broad.
   * `flicker` (a fraction of the light) and `dance` (metres) make each heart flicker and waver on what it lights.
   */
  near: { count: 12, reach: 2.8, softness: 0.14, strength: 0.47, broad: 0.4, widest: 8, flicker: 0.16, dance: 0.03 },
  /**
   * The moon, low in the north (MOON_DIRECTION): `direct` light on whatever faces it (hillsides, rock faces, trunks'
   * north sides), a silver `rim` on edges seen against it (strongest looking its way: crests, rocks and leaves lift out
   * of the dark), and its `glint` and broad `sheen` on wet and glossy surfaces (a moon path on the wet ground toward it).
   * All of it is shaded by the buildings and the canopies (the shade mask's moon channel).
   */
  moon: { direct: 2.2, rim: 2.0, glint: 6, sheen: 1.8 },
  wick: { radius: 3.6, intensity: 0.62, height: 0.42 },
  hearth: { radius: 11.5, intensity: 1.55, height: 2.4 },
  mushroom: { radius: 2.4, intensity: 0.32, height: 0.25 },
  /** The open music box while its tune plays: a small gold pool on the Keeper's hood and the Wicks at their feet. */
  musicBox: { radius: 2.6, intensity: 0.42, height: 1.25 },
  /** Light (from everything but itself) below which a Wick counts as a straggler. */
  stragglerLight: 0.32,
  /**
   * Render-only: tree trunks shade the ground behind them from the static lights (Old Jack, lanterns, lamps, windows).
   * `inset` is how far inside the trunk's radius it blocks (buildings use 0.45 m: a lit wall keeps its light, a trunk's
   * lit side should too), `softness` the half width in metres of a flame as the trunks see it (wider: longer, softer
   * penumbrae), `strength` how dark it gets right behind a trunk (0 none … 1 black). Only the drawn layer
   * (`LightField.drawn`) has them: gameplay reads the unshaded one.
   */
  trunkShadow: { inset: 0.05, softness: 0.35, strength: 0.82 },
  /**
   * Render-only: the tree canopies' dappled moon shadows, baked into the prop shadow mask's moon channel. `radius` and
   * `height` are a crown's size per unit of tree scale (metres), `cast` how far the low moon drags its shadow along the
   * ground per metre of crown height (the real moon would throw it 6 m a metre: far too long to read), `strength` the
   * darkest the moon gets under dense leaves (0..1), `density` how quickly overlapping crowns close up, `gaps` how much
   * of the moonlight leaks through (0 none … 1 all) where the leaf noise opens a gap.
   */
  canopy: { radius: 3.0, height: 6.2, cast: 0.5, strength: 0.58, density: 1.4, gaps: 0.6 },
  /**
   * Render-only: the static flames' living flicker, a fast shimmer (`fast`, a fraction of the light, at `fastHz`) and a
   * slow breath (`slow`, at `slowHz`), each flame at its own rate and phase. Gameplay reads the steady light.
   */
  flicker: { fast: 0.09, slow: 0.06, fastHz: [8, 12], slowHz: [0.28, 0.5] },
} as const;

/**
 * The night's five hours, 7 PM to midnight (src/story/hours.ts): each round of the game is one hour, ended by the bell.
 * Short early hours put the Gloam and the empty scarecrow post in front of a player within ten minutes; the last hour
 * is long enough for the Hallow-fire and the walk home.
 */
export const NIGHT = {
  /** Real seconds per hour (round), 7 PM onward (the last entry repeats). */
  durations: [300, 330, 390, 420, 540],
  /** Fraction of the hour when the warning bell rings. */
  warningAt: 5 / 6,
  /**
   * The Gloam first appears this far into each hour (more than 1: not that hour). Not in the first hour, late in the
   * second: until then its brood scouts the woods for it (`BROOD`), and the big one is met later.
   */
  gloamArrival: [2, 0.55, 0.08, 0.06, 0.1],
} as const;

export const HEARTH = {
  /** The glow that keeps Wicks safe at midnight and that the Gloam will not enter. */
  safeRadius: 11,
  /**
   * Where pumpkins are brought: a patch of the yard `forward` metres before his face, `radius` across (Oct 10 2026,
   * Ricardo: they were "thrown in the back of the old jack, and not inside of his mouth"; the lanes come in behind
   * him, so his carriers bring them round to his face). One pushed into it is tossed into his grin.
   */
  intake: { forward: 4.6, radius: 1.6 },
  /**
   * Old Jack's grin: how far in front of his middle and how high over the ground its centre is (metres, measured on
   * the carving: the lips run from about 1.0 to 1.45 m). A delivered pumpkin is tossed into it over `toss` seconds in
   * an arc `arc` high, and new Wicks are spat out of it: a new Wick's feet leave `spit` metres up (its middle at the
   * grin's), from `hatch` metres in front of his middle (just out from the grin: his face looks south, toward the camera).
   */
  mouth: { forward: 2.3, height: 1.24, toss: 1.0, arc: 1.15, spit: 1.02, hatch: 2.5 },
  /**
   * Down it goes and he chews (Oct 10 2026, Ricardo: "open wide, throw in, chew, and then spit out wicks after that"):
   * `bites` big chews over `seconds`, a swallow, and only then the first new Wick.
   */
  chew: { seconds: 2.3, bites: 4 },
} as const;

export const GLOAM = {
  scale: 2.3,
  /**
   * The narrowest it squeezes through between trunks (its body's core, metres): its long legs straddle them. It
   * steps over what is low (stones, fences, logs, walls; `Circle.low`) and climbs over the buildings (`Circle.climb`).
   */
  squeeze: 1.3,
  /**
   * Where it never takes its body (metres from the middle): Old Jack, the biggest light in the woods (its legs keep out
   * of his glow too, and no Wick that near is prey), and thorns on fire (`fire` past the burning knot's own reach).
   */
  keep: { jack: 24, fire: 8 },
  /**
   * How it fears light and fire (`Gloam.fear`, 0..1, fading by `decay` a second). Light ahead brighter than it will
   * walk into makes it feel along the edge for a darker way round; a lit Wick landing within `near` (times its scale) of
   * its body without catching hold (a Wick landing under its body or by a leg clings: `Gloam.legNear`, 1.9 times its
   * scale), a lantern catching within `lantern` metres, or the light at its body past `glare` times what it will walk
   * into makes it recoil: it rears and hops back `hop` metres from it over `recoil` seconds, and will not strike for
   * `calm` seconds. The steady light's edge is closed to it a little early (`edge`), so its ways keep off it.
   */
  fear: { decay: 0.45, near: 3.2, lantern: 16, glare: 1.2, hop: 2.4, recoil: 0.7, calm: 2.5, edge: 0.88 },
  /**
   * It moves as a spider does, in bursts: `go` seconds of quick steps (`fast` times its speed), then `stop` seconds
   * frozen still, by what it is doing (prowling, or creeping up on a Wick).
   */
  pace: {
    prowl: { go: [0.8, 2.2], stop: [0.25, 0.8], fast: 1.25 },
    stalk: { go: [0.4, 1.1], stop: [0.35, 1.1], fast: 1.55 },
  },
  roamSpeed: 2.1,
  stalkSpeed: 1.6,
  lungeSpeed: 8.5,
  fleeSpeed: 5.5,
  /** How far its legs reach from the body's centre to take a Wick. */
  reach: 3.8,
  /** It will not walk its body into light brighter than this. */
  lightTolerance: 0.85,
  /** Light at its body this bright burns it and drives it off. */
  lightBurn: 1.6,
  /** Burning Wicks clinging to its legs, per second each. */
  burnPerWick: 1,
  /** Damage that sends it fleeing, and how long it stays away. */
  fleeAt: 12,
  fleeTime: 14,
  /** Seconds between strikes once it has taken a Wick. */
  strikeCooldown: [9, 7, 6, 5, 4.5],
  /** It notices stragglers within this distance. */
  senseRadius: 22,
  /** A Wick following the Keeper, or within this many metres of them, is never its prey: only one left alone in the dark. */
  safe: 5,
  /**
   * Now and then it comes for the Keeper and the crew instead (see `Gloam.considerCharge`): every `every` seconds or so
   * (by hour; 0 never), when the Keeper is within `range` with at least `crew` Wicks and out of Old Jack's glow and the
   * lit lanterns' pools. It rears for `windup` seconds and runs a little faster than the Keeper walks, braving the crowd's
   * light, so only thrown Wicks stop it: mid-charge it is driven off by `fleeAt` of the usual burn, each Wick that
   * clings burns it `clingBurn` at once, and burning slows it (by `burnSlows` at full burn). Its bite knocks the Keeper
   * down and scatters the crew round them (still lit: `KEEPER.struck`), or misses a Keeper rolling clear; it gives up
   * after `give` seconds.
   */
  charge: { every: [0, 75, 60, 50, 45], range: 22, crew: 3, windup: 1.1, speed: 4.9, burnSlows: 0.5, fleeAt: 0.45, clingBurn: 2.2, give: 11 },
  /**
   * Wicks that cling climb it (`Wick.climb`, 0 where they grabbed a leg): up the lower leg to the `knee`, along the
   * thigh to the `hip`, onto its `back` (the abdomen), at `speed` a second. Each shake makes those still on a leg `slip`
   * back down; up on its back they hold on, and burn it `backBurn` times as hard.
   */
  climb: { speed: 0.16, knee: 0.3, hip: 0.5, back: 0.62, slip: 0.2, backBurn: 1.7 },
  /**
   * A Wick it takes is not gone at once: it carries up to `most` in its fangs (`Gloam.carried`), their flames sinking, for
   * `hold` seconds before they are lost in the dark. Played within `hear` metres of it, the music box makes the oldest
   * struggle free after `wriggle` seconds of the tune (it falls, snuffed: relight it); burned until it flees, it drops
   * every one. `hold` 0 is the old way (gone once lifted).
   */
  carry: { hold: 10, wriggle: 1.5, hear: 12, most: 3 },
  /**
   * Its first meeting (`Gloam.meetingSpot`, the `gloamMeeting` cutscene): it steps into view `near` metres from the Keeper
   * (the first that works), out of the dark `back` metres beyond, on a line kept `sight` metres clear of anything tall,
   * tried at `angles` headings round them, nearest the play camera's look first.
   */
  meet: { near: [13, 11, 15, 9, 18, 22, 26, 30], back: 8, angles: 32, sight: 0.7 },
  /** Share of its clingers each shake throws off (still lit: they land and can be thrown again). */
  shakeFling: 0.3,
  shakeInterval: 2.2,
  /**
   * Its fight at the Old Well (Oct 10 2026, Ricardo: "The Gloam should be a boss battle, like the Scarecrow. Once we beat
   * him, he's gone. And his spawnlings as well"): in a ring of thorns round the clearing (`places.ts` GLOAM_ARENA) it
   * circles the rim in the dark at `rim` of the ring for `circle` seconds (by third), then strikes. Its hide turns every
   * thrown Wick (they bounce off, lit) except while it is `dazed`: a `charge` down a lane through where the Keeper stood
   * (`lock` seconds before it goes, at `speed`) bites the Keeper if it reaches them (`reach`), else it crashes at the
   * lane's end; from the second third its `pounce` (crouch `rise`, its shadow following the Keeper for `track` seconds,
   * fixed for the last `lock`, the drop in `fall`) knocks down whoever is under its `radius`, else it lands dazed. Dazed,
   * clinging Wicks burn it `burn` times as hard; it shakes them all off as it comes round. `health` is the burn it takes
   * (a Wick on a leg burns 1 a second, on its back `climb.backBurn`); at each third it rages (`rage` seconds, flinging
   * every clinger) and comes back quicker; the last third charges twice running (`twice`).
   */
  fight: {
    health: 110, rim: 0.72, circle: [3.6, 2.9, 2.2], dazed: [3.6, 3.2, 2.9], burn: 1, rage: 2.4,
    charge: { windup: 0.95, lock: 0.35, speed: [10.2, 11.8, 13.4], reach: 2.35, twice: 2 },
    pounce: { from: 0, rise: 0.35, track: 0.65, lock: 0.25, fall: 0.56, radius: 2.8, height: 3.8 },
    /** Seconds before the bell a win leaves at the least: the crew is ~45 m from Old Jack's glow at the Old Well. */
    after: 60,
  },
} as const;

/**
 * The final battle (`SnufferBoss`, the last hour once the Hallow-fire burns; AGENTS.md "The final battle"). The scarecrow
 * hears the music box: while it plays, it lurches toward the tune on the beat (`lurch` metres a second at the beat's
 * peak, by phase); stopped, it freezes like musical statues for `patience` seconds, then strikes. Every blow is at the
 * Keeper (its sleeve, its long arm, its swoop, its hush): a roll passes through it, else they are knocked flat and the
 * crew scattered, still lit. No blow ever puts out or takes a Wick. Wrapped in smoke nothing hurts it; led across the
 * Hallow-fire, snagged by its own missed lunge, reeling from a blow rolled through, or gloating after knocking the Keeper
 * down twice running, it is bare straw for a moment: thrown Wicks cling and burn it, swarmed it topples, and it slams
 * clingers off after a while. `straw` burns in `phases` thirds; at each its coat blazes and it comes back faster.
 */
export const SNUFFER = {
  /** It swells up to this in the battle (it stands 1.4 in the Hollow before it wakes, and burns back down to that). */
  scale: 2.1,
  straw: 60,
  phases: 3,
  arena: 14,
  /** Its float over the ground (metres, the model's own `lift`): drifting, risen for a swoop, slumped at the fire's edge. */
  hover: 0,
  slump: -0.3,
  /** Match the tempo of the snow globe in globe-chimes.ts. */
  beat: 60 / 81.8,
  lurch: [2.4, 3, 3.7],
  /** Each beat's lurch swings this far (radians) to one side and the next beat to the other (none on its way over the fire). */
  weave: 0.42,
  /**
   * From phase `from` it has learned the fire: lured toward it, it steers round its flames (keeping `clear` metres past
   * their edge) instead of crossing them, and it will not lunge with them in its way. Only a swoop still crosses them.
   */
  wary: { from: 1, clear: 1.2, forget: 28, mercy: 2 },
  /**
   * Its gloat (from phase `wary.from`): after knocking the Keeper flat `wary.mercy` times without being bared in between
   * it cannot help crowing about it, bare and laughing for `gloat` seconds (the forgiving way in for a player who does
   * not roll). And `wary.forget` seconds without being bared, it forgets the fire: the lure works again until it is.
   */
  gloat: 4.8,
  /** It stops this far from the music (metres); held there `stuck` seconds out of its sleeve's reach, it strikes another way. */
  close: 2.6,
  stuck: 1.4,
  patience: [6.5, 5, 3.8],
  /**
   * Its sleeve, at the Keeper within `reach` and `arc`: drawn back `windup` seconds (a little longer or shorter each
   * time, by `vary`), swept, `recover` seconds to gather itself; from phase `combo` a backhand follows `again` seconds on.
   */
  sweep: { reach: 3.4, arc: 2.2, windup: 0.75, vary: 0.08, recover: 1.1, combo: 1, again: 0.6 },
  /**
   * Its long arm (the opening's rubber-arm snatch): a lunge down a lane `reach` metres long and `width` wide at the
   * Keeper from `near` metres out, its body darting `dash` metres down it in `out` seconds as the arm shoots to its end;
   * drawn back `windup` seconds while its aim follows them, fixed for the last `lock`. Missed, its fist snags in the
   * earth, its smoke drawn down its arm, bare for `snag` seconds; through the fire, it catches. `chance` of choosing it
   * over a swoop, by phase; from the second phase it lunges mid-lure too, after `during` seconds of lurching (0 never).
   */
  grab: { near: 3.5, reach: 9.5, dash: 4.2, width: 1.7, windup: 1.05, lock: 0.5, out: 0.22, snag: 4, chance: [0.55, 0.6, 0.7], during: [0, 6.5, 5] },
  /** A blow the Keeper rolls right through (sleeve, swoop, hush) leaves it overbalanced, its smoke thrown off: bare `reel` seconds. */
  reel: 3.2,
  fire: { radius: 2.9, scorch: 1.2, out: 1.2 },
  exposed: [6.5, 5.5, 4.8],
  body: 2.1,
  /** Wicks its coat holds at once (more land at its feet), and how many of them burn it (the rest only crowd it). */
  holds: 8,
  burners: 6,
  burnPerWick: 0.3,
  clingBurn: 0.3,
  /**
   * Bare and swarmed (`crowd` clinging at once, by phase), it topples onto its back for `time` seconds: every lit Wick
   * within `rally` metres leaps on of its own accord (up to `holds`, `burners` of them burning), then it heaves itself up
   * and slams them all off (still lit). Once each time it is bare. It falls like a body (`ToppleFall`; Oct 14 2026,
   * Ricardo: "fall on the ground and bounce and then get up and fly up again… ragdoll/physics like"): knocked over at
   * `spin` rad/s, pulled over harder the further it goes (`push`), dropping under `gravity` (m/s²) onto its back on the
   * ground (`lie` radians over), bouncing back up `bounce` of the speed it struck at, its ends rocking back `rock` of
   * theirs, knocked `knock` metres back along the ground over `slide` seconds; the last `rise` seconds it rights itself
   * and flies up `surge` metres out of it. `extent` is how far its hem, hat and back reach from its hinge (model units:
   * along it, behind it), for the ground (`groundClearance`). `hinge` locates the model's middle; `thick` is its front.
   */
  /**
   * Its spine (Oct 14 2026, Ricardo: "when he falls down, he's stiff as a shovel. He doesn't bend it whatsoever"): the
   * coat bends at a chest joint `chest` model units over its hinge, the coat's weights eased from the torso to the chest
   * over `band` (model units about the hinge). Toppled, it arches back `arch` radians there (its clingers ride the arch:
   * `clingPoint`).
   */
  spine: { chest: 0.1, band: [-0.35, 0.7], arch: 0.5 },
  topple: {
    crowd: [5, 5, 6], time: 3.6, rally: 16, holds: 12, burners: 4, hinge: 1.45, thick: 0.3,
    spin: 1.3, push: 4, gravity: 15, lie: 1.6, bounce: 0.38, rock: 0.35, knock: 1.7, slide: 1.1, rise: 1.05, surge: 1.6,
    extent: { hem: [1.3, 0.55], head: [1.4, 0.5], back: 0.35 },
  },
  /**
   * It will not let them burn it long: once `crowd` (by phase) cling to its bare straw for `after` seconds it shudders
   * `windup` seconds, its fire flaring and its coat whipping (no Wick catches hold then), and slams them all off, flung
   * far (still lit; they run back to be thrown again),
   * the blast knocking down a Keeper within `reach` (roll through it). Getting up from a topple it slams too.
   */
  slam: { crowd: [1, 1, 1], after: [1.4, 1.55, 1.7], windup: 0.5, reach: 3.4 },
  /** A swoop crosses the fire only this low (metres): from higher it clears the flames. */
  fireHeight: 1.6,
  /** Rising, its shadow follows the Keeper until `lock` seconds before it dives; landing, it knocks down whoever is under it. */
  swoop: { rise: 1.5, lock: 0.45, speed: 13, height: 3.2, radius: 2.4, land: 1.1 },
  hush: { from: 1, every: [0, 16, 12], windup: 1.8, speed: 6.5, reach: 18 },
  /**
   * Its draw (Oct 14 2026, Ricardo: "make him suck light away from wicks in view/line of sight like a vacuum sort of, as
   * an attack"; then: the Wicks in its cone "getting sucked in like, the entire wicks. So we need to roll run away from
   * it. Or else I lose wicks/life"): now and then (`every` seconds by phase, its clock running in `countDown`), when at
   * least `need` lit Wicks stand in its sight, it rears back gaping toward them for `windup` seconds (its aim fixed for
   * the last `lock`: time to roll the crew out of its way) and draws for `time`, ramping up over `ramp`: every lit Wick
   * within `range` metres and `cone` radians of its aim that it can see (nothing tall, nor the Hallow-fire, nor the
   * Keeper between) loses up to `grip` of its footing and is dragged toward it at up to `pull` m/s (hardest at the
   * heart of its cone, close by), its flame drawn out toward the maw (`rate` a second; back at `recover` a second once
   * out of it). Its light drawn out, or dragged within `gulp` metres of it, a Wick is torn off its feet and sucked up
   * whole into its maw (`swallow`: seconds, plus seconds a metre away) and lost for good (the crew is the Keeper's
   * life): at most `most` a draw by phase, never the last `mercy` lit in the fight,
   * each healing `heal` of its straw. A Wick thrown into its gaping maw chokes it: it reels, bare. Its maw stands
   * `maw.up` over its root and `maw.ahead` before its axis (model units, times `scale`).
   */
  draw: {
    every: [21, 17, 14], first: 20, need: 4, windup: [1.6, 1.4, 1.2], lock: 0.75, time: 2.2, ramp: 0.45, range: 15, cone: 0.6,
    grip: 0.8, pull: 6, gulp: 2.6, swallow: [0.35, 0.045], most: [2, 4, 5], rate: 0.8, mercy: 4, heal: 0.5, recover: 0.5,
    maw: { up: 2.62, ahead: 0.32 },
  },
  blaze: 2.6,
  /** Off to gather its smoke, and back in the fight soon after: its patience that time is `patience` of the usual. */
  retreat: { speed: 7, near: 8, far: 11.5, patience: 0.55 },
  /**
   * The fairness pass (Oct 15 2026, Ricardo: it "can be pretty difficult to beat for players"; a review and a bot that
   * rolls through only half the blows): for `breather` seconds after one of its blows knocks the Keeper flat it starts
   * no hush and no draw (they followed the knockdown at once, onto a crew lying dizzy in its line), and the last third's
   * second ring follows only a first one that missed. With it: a shorter fight (`straw` 60, was 72), cheaper blows
   * (sweep 2, slam and dive 3, the hush 1: it fills the arena, so only a roll beats it), smaller draws
   * (`draw.most`, `heal`) with a longer wind-up, a topple from one Wick fewer with the slam later, longer bare spells
   * (snag, reel, gloat), quicker tells read more surely (`sweep.again`, `vary`, `grab.lock`, `during`), and a breath
   * after each bare spell (`retreat.patience`). Before it: sweep 3, slam and dive 4, hush 2, draws of 3/5/7 healing 1 each,
   * crowd 6/6/7, slam after 1.1/1.25/1.4 s, snag 3.4, reel 2.8, gloat 3.6, again 0.45, vary 0.15, lock 0.4, during
   * 5/3.6, draw wind-up 1.4/1.2/1.0, patience after a spell 0.35. A lost fight is also tried again at the fire with its
   * burned thirds kept (`Director.resumeFight`).
   */
  breather: 2.6,
  /** Defeated, it drifts back into the fire's heart over this many seconds before the finale takes over. */
  fall: 3.6,
} as const;

const DEGREE = Math.PI / 180;

export const CAMERA = {
  fov: 46,
  /**
   * Zoom levels. `distance` from the focus, `elevation` of the camera above it, and `pitch` of the view: looking a
   * little higher than straight at the Keeper keeps them in the lower third with the woods and sky ahead. Close is a
   * low trail camera, far a high overview.
   */
  shots: [
    { distance: 4.9, elevation: 12 * DEGREE, pitch: 7 * DEGREE },
    { distance: 6.4, elevation: 15 * DEGREE, pitch: 9 * DEGREE },
    { distance: 12, elevation: 34 * DEGREE, pitch: 26 * DEGREE },
  ],
  /** The camera sits this far round to the Keeper's left: a three-quarter view over the shoulder, the crew at their right. */
  side: -24 * DEGREE,
  startZoom: 1,
  /** Critical damping frequency: starts and stops gently without overshooting the Keeper. */
  follow: 5.2,
  lookAhead: 0.65,
  /** Keyboard / shoulder turning in radians per second, and mouse drag / touch turning per CSS pixel. */
  turnSpeed: 1.25,
  swipeTurn: 0.0045,
  /** The camera never dips closer than this to the ground under it. */
  clearance: 1.1,
} as const;

export const LANTERNS = {
  /** Seconds a lantern takes with its full number of Wicks kindling it (fewer Wicks: slower). */
  kindleTime: 3.6,
  beaconTime: 10,
  /** Progress lost per second while nobody tends a half-kindled lantern. */
  cooling: 0.04,
  slotRadius: 0.5,
  beaconSlotRadius: 1.85,
  /** A lit lantern relights snuffed Wicks this close, and shelters Wicks from the wind. */
  relightRadius: 2.6,
  light: { radius: 10, intensity: 2.0, height: 2.05 },
  /**
   * How far the Gloam's body keeps from a lit lantern (metres, from the post; a ward's further), so its legs stay out of
   * the light too: it never steps deeper in, never picks a spot within `margin` of it, and no Wick inside is prey.
   */
  gloamKeep: { lantern: 8, ward: 9.5, margin: 2 },
  /**
   * A lit ward keeps the Wicks within this many metres of its post safe at the bell, as Old Jack's glow does (Oct 14 2026
   * design review: a lane won back stays won; the end of every hour was a march home from 80 m out).
   */
  haven: 8,
  beaconLight: { radius: 16, intensity: 2.2, height: 3.2 },
} as const;

/**
 * Wicks fresh from Old Jack (pushers that just fed him a pumpkin, hatchlings) walk out to meet the Keeper at the first
 * lit lantern on their way home, and wait in its light (`src/crew/rally.ts`; Oct 14 2026 design review: every pumpkin's
 * new Wicks were a walk home and back).
 */
export const RALLY = {
  /** The Keeper within this many metres of Old Jack along the way home is home: the rally is too. */
  out: 24,
  /** The lantern must be this many metres nearer the Keeper (walking) than Old Jack is, or the rally is home. */
  gain: 14,
  /** Seconds between looks at where the Keeper is, and how long they must stay nearest another lantern for the rally to move. */
  look: 0.5,
  settle: 2.5,
  /** Seconds a Wick stands (landed, or let go of its pumpkin) before it sets off. */
  after: 0.9,
  /** Its walking pace, a share of the crew's. */
  pace: 0.85,
  /** Within this many metres of the lantern's post it has arrived (in its light). */
  stop: 2.6,
  /** A Wick answering the rally joins the Keeper once within this many metres' walk of them (the rally out at a lantern). */
  join: 28,
} as const;

export const WIND = {
  /** Gusts per night, from night 3 on (the last entry repeats). */
  gusts: [0, 0, 2, 3, 3],
  /** Seconds of rising howl before the gust, and how long it blows. */
  warning: 2.6,
  blow: 1.6,
  /** Chance an unsheltered Wick is blown out. */
  snuffChance: 0.6,
  /** Wicks within this distance of the Keeper are sheltered by the cloak. */
  keeperShelter: 2.4,
  /** Light from the others above which a huddled Wick is sheltered by the crowd. */
  huddleLight: 1.5,
} as const;

export const PUMPKINS = {
  /** small, medium, large */
  radius: [0.26, 0.55, 0.88],
  carriers: [1, 5, 10],
  /** New Wicks hatched when one is delivered. */
  value: [2, 4, 8],
  /** Extra carriers that may help, beyond the required number. */
  extraSlots: [1, 2, 3],
} as const;

/** Footsteps (`src/audio/footsteps.ts`): how loud each step is before the fall-off with distance, and the crew's patter. */
export const FOOTSTEPS = {
  /** The Keeper's foot on the forest floor, and the layers over it in leaf litter and long grass. */
  tread: 0.42,
  leaves: 0.24,
  grass: 0.2,
  /** Instead of the tread: on the footbridge's planks, and wading the brook or a pond. */
  plank: 0.32,
  wade: 0.5,
  /**
   * A Wick's pat at full pace (softer when slower), and a little softer each the more Wicks walk near
   * (`1 / sqrt(1 + walking × crowdSoftening)`). Only a Wick walking faster than `walk` patters: not one shuffling into place.
   */
  patter: 0.4,
  crowdSoftening: 0.03,
  walk: 1,
  /** Seconds between the pats heard: with one Wick walking, and with `crowd` or more within `near` metres of the listener. */
  gap: [0.2, 0.12],
  crowd: 14,
  near: 12,
} as const;

/**
 * The lost keepsakes (`src/items/keepsake-plan.ts`): picked up when the Keeper comes within `pick` metres; one wrapped in
 * silk burns free after `silk` Wicks land on it (within `radius`).
 */
export const KEEPSAKE = {
  pick: 1.15, silk: 2, radius: 1.1,
  /**
   * A hidden one rises out of the leaves when the music box plays within `reveal` metres of it (or of its ring) for
   * `hum` seconds. A free one's glow is full within `near` metres and fades out by `far`: up close it gleams, from
   * across a clearing only its rare twinkle shows.
   */
  reveal: 6.5, hum: 0.6, near: 9, far: 20,
} as const;

/**
 * The Gloam's brood (Oct 10 2026, Ricardo: "smaller spiders that get spawned by the Gloam during the first few hours,
 * before we meet the big one"): spiderlings Wick-high that skitter in bursts (`run` m/s for `burst` s, then still for
 * `pause` s), dread the crew's light (they will not stay where it is over `dread`), circle the crew `ring` metres out,
 * and go for a lone straggler within `sense` (never one with the Keeper: `stray`), dragging it off toward the dark at
 * `drag` m/s; held for `hold` seconds it is gone. A Wick thrown within `hit` metres pops one (its captive drops free); the
 * Keeper coming within `scare` makes it drop its catch and run. Its `nests` (one in each lane's woods, with a keepsake
 * inside) hatch one every `every` seconds while the Keeper is within `wake` (at most `alive` out at once, `most` a night)
 * and burn after `hits` Wicks land on them. Before the Gloam comes, in the first `hours`, packs of `pack` scout in out of
 * the dark every `ambient` seconds (at most `scouts` about).
 */
/**
 * The lane puzzles (`Puzzles`, plan in `puzzle-plan.ts`; Oct 11 2026, Ricardo: "We miss some puzzles in this game...
 * like the teacup... we want some puzzle like things within the gameplay more"; picked: music-box locks, Wick-weight
 * plates, push and block). `near`: how close the Keeper must be for its prompt. Chimes: a stone rings when the tune
 * plays within `reach` of it for `hold` seconds. Plate: a Wick standing (idle, lit) within `radius` of its middle weighs
 * on it. Stone: the millstone's footprint, crowd, pace and how near its socket it drops in.
 */
export const PUZZLE = {
  near: 9,
  chimes: { reach: 1.8, hold: 0.3 },
  plate: { radius: 1.15, need: 6 },
  stone: { radius: 0.62, required: 6, extra: 4, reach: 0.95, body: 0.72, pace: 0.7, home: 0.7 },
  /** Seconds the shrine's door takes to sink. */
  open: 1.4,
} as const;

export const BROOD = {
  run: 4.4, burst: 0.32, pause: [0.2, 0.55], creep: 2.6, drag: 1.7, ring: 6, sense: 14, dread: 0.55, hold: 7, hit: 1.15, scare: 2.4,
  nest: { wake: 15, every: 2.6, alive: 3, most: 6, hits: 3, radius: 1.25 },
  hours: 2, ambient: [26, 40], pack: [2, 3], scouts: 6,
  /** When the Gloam comes, its scouts run home to it and are gone this near it (metres). */
  home: 2.5,
  /** The first hour's first pack scouts in this many seconds into it (later hours: half of `ambient`'s least). */
  first: 45,
  /** Seconds a spiderling chases one straggler before it gives up on it for good. */
  chase: 8,
  /**
   * How they move (Oct 11 2026, Ricardo: they "move weird... please make them like the bigger gloam, but smaller"): they
   * turn toward where they go at `turn` radians a second before they run (slower the further they must turn) and ease
   * their speed up and down (`accel`, `brake` metres a second each second), so a burst starts and stops like the Gloam's.
   */
  turn: 7, accel: 22, brake: 30,
  /**
   * Their attack on the little Keeper (Oct 11 2026, Ricardo: "have them try to attack me, so we learn to attack them
   * first before they can, or that we need to roll away... Like the boss. So there's a learning curve"). One at a time
   * (`gap` seconds at least between, `every[hour]` on average), from a spiderling within `range` of the Keeper (out of
   * Old Jack's glow): it stalks in low at `stalk` metres a second (a thrown Wick pops it), within `reach` it rears and
   * hisses for `windup[hour]` seconds (its aim follows the Keeper until the last `lock`), then pounces `leap` metres a
   * second at where they stood, up to `far` metres; landing within `bite` of the Keeper it knocks them flat, a Wick
   * put out (`KEEPER.blows.brood`; a roll passes through). Then it lies stunned `stun` seconds (pop it now) and runs
   * off; `rest` before it tries again. `give` seconds stalking without getting near, it gives up. They never come for a
   * crew down to `mercy` lit Wicks: the brood teaches the roll; the Gloam and the Snuffer are what can end an hour.
   */
  attack: { range: 11, gap: 3, every: [0, 20, 14, 11, 10, 9, 8, 8, 8, 8, 8, 8], stalk: 3.1, reach: 3.3, windup: [0, 1.15, 0.95, 0.8, 0.7, 0.65, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6],
    lock: 0.18, leap: 8.5, far: 4.4, bite: 0.8, stun: 1.2, rest: 9, give: 6, mercy: 3 },
} as const;

/**
 * The voice that only sounds like Granny (Oct 12 2026, `MimicScare`; Ricardo picked it from the review: its three takes
 * were recorded but never played). Once a run, in `hours`, while Granny is lost: the little Keeper out past `far` metres
 * from Old Jack, Granny quiet for `quiet` seconds, between `from` and `until` of the hour, and a dark spot (gameplay light
 * under `dark`) `distance` metres off along the view, seen (the way there in `stretches`, the last open and at most
 * `blocked` of the rest past a trunk; it hangs over the thorns), all held `settle` seconds. Then her voice
 * breaks up in the box (`hint.box.static`), the music stops, a pale cold wisp comes up at that spot (`fadeIn`) after
 * `hush` seconds of quiet, the mimic calls from it (`story.mimic.1`, its slowed, cold channel), the light is snuffed and
 * a pair of ember eyes looks back for `eyes` seconds with a cackle, and `after` seconds later the real Granny warns
 * (`story.mimic.after`). Its light on the ground is render only (`light`).
 */
export const MIMIC = {
  hours: [2, 3], far: 26, quiet: 8, from: 0.15, until: 0.8, dark: 0.3, distance: [12, 10, 14.5], settle: 2, stretches: 6, blocked: 2,
  hush: 1.4, fadeIn: 1.2, eyes: 1.1, after: 0.8,
  light: { height: 1.7, radius: 4.5, intensity: 0.45 },
} as const;

/**
 * The Snuffer's crows (Oct 12 2026, `Crows`; Ricardo picked "a threat for hours 4-5" from the review: with the Gloam
 * beaten in hour 3 and its brood gone with it, the last hours had only the wind). The scarecrow sends out the birds
 * that once sat on its post: from hour `from` until it is beaten, a flock of `flock[hour - from]` comes `first` seconds
 * into the hour and then every `between` seconds for `stay` seconds, circling `radius` metres round a point `ahead`
 * metres before the Keeper (where they face; never in Old Jack's glow) at `height` metres, at `speed` (low: the play
 * camera, low behind the Keeper, shows nothing much higher).
 *
 * They raid the crew (Oct 15 2026, Ricardo: they "don't seem to do anything, just circle around me… Shouldn't they try
 * to pickup wicks one by one"; until then they only took an idle Wick alone in the dark, which a crew following the
 * Keeper never has): `raid.first` seconds after the flock comes and then every `raid.every` seconds (at most
 * `raid.carriers` raiding at once) a circling crow picks a lit Wick within `sense` metres of the flock, a stray first,
 * else the follower furthest from the Keeper (never one within `raid.near` of them, at work, aboard, answering the rally
 * or in Old Jack's glow or a lantern's pool), hangs `raid.height` metres up, `raid.over` metres short of it toward the
 * Keeper, beating hard and calling for `raid.mark` seconds (the warning: the furthest follower is the one nearest the
 * play camera, and hanging beyond it at 3.1 m a crow was over the lens, out of the picture), dives (`dive` m/s) and
 * takes it; none while the crew is down to `raid.mercy` lit. It carries it low and heavy (`carry`) round the Keeper
 * `carry.ring` metres out at `carry.speed` m/s at `carry.height` metres (always within a throw or the tune, never off
 * over thorns or water), and flies off with it after `carry.hold` seconds; the music box played within `carry.hear`
 * metres for `carry.wriggle` seconds makes it let go.
 *
 * They can be beaten (Oct 15 2026, Ricardo: "can they be beaten?"): a Wick thrown at a crow (aimed within `strike.aim`
 * metres of a raider or carrier, `strike.circling` of one circling: a throw at work under the flock must not be drawn to
 * it) goes where it will be, up in the air for one circling or hanging over a Wick (it strikes it within
 * `strike.radius` metres across and `strike.height` up or down), under it for one diving or carrying low (within `hit`,
 * under `low` metres up); struck, a crow drops what it holds, tumbles for `strike.tumble` seconds and is gone for the
 * visit, and the visit's last crow knocked down scatters the flock for the rest of the hour. They never go for the
 * Keeper and never put a flame out.
 */
export const CROWS = {
  from: 4, flock: [3, 4], first: 32, between: [26, 40], stay: [40, 55],
  ahead: 6, radius: [6, 9], height: [2.6, 3.8], speed: 5.6,
  sense: 15,
  raid: { first: 4, every: [4.5, 7.5], mark: 0.85, height: 2.5, over: 1, carriers: 2, near: 1.8, mercy: 6 },
  dive: 11,
  carry: { speed: 3.4, height: 2.5, hold: 8, hear: 12, wriggle: 1.5, ring: 8 },
  strike: { aim: 0.8, circling: 0.8, radius: 1.15, height: 1.0, tumble: 0.75 },
  hit: 1.5, low: 4.5,
} as const;
