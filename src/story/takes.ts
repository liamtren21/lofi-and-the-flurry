// Only register recordings made for the current Kottar script.
// Until then the narrator times subtitles from the words in each row.
export interface Take { path: string; seconds: number; lines?: readonly number[] }

export const TAKES: Readonly<Record<string, Take>> = {
  "intro.once": {
    "path": "@project/assets/audio/kottar-en/intro.once.mp3",
    "seconds": 10.425,
    "lines": [
      0.0,
      2.1848,
      5.7532,
      7.8367
    ]
  },
  "intro.jack": {
    "path": "@project/assets/audio/kottar-en/intro.jack.mp3",
    "seconds": 10.483875,
    "lines": [
      0.0,
      2.9316,
      5.3148,
      7.5697
    ]
  },
  "intro.box": {
    "path": "@project/assets/audio/kottar-en/intro.box.mp3",
    "seconds": 10.165791666666667,
    "lines": [
      0.0,
      2.542,
      5.1407,
      7.6372
    ]
  },
  "intro.legend": {
    "path": "@project/assets/audio/kottar-en/intro.legend.mp3",
    "seconds": 12.907875,
    "lines": [
      0.0,
      3.4151,
      6.3459,
      9.9279
    ]
  },
  "snuffer.name": {
    "path": "@project/assets/audio/kottar-en/snuffer.name.mp3",
    "seconds": 5.003208333333333,
    "lines": [
      0.0,
      2.6728
    ]
  },
  "snuffer.shush": {
    "path": "@project/assets/audio/kottar-en/snuffer.shush.mp3",
    "seconds": 6.1705,
    "lines": [
      0.0,
      3.9048
    ]
  },
  "snuffer.heart": {
    "path": "@project/assets/audio/kottar-en/snuffer.heart.mp3",
    "seconds": 5.011708333333333,
    "lines": [
      0.0,
      2.6759
    ]
  },
  "snuffer.gloat": {
    "path": "@project/assets/audio/kottar-en/snuffer.gloat.mp3",
    "seconds": 4.207958333333333,
    "lines": [
      0.0,
      2.7832
    ]
  },
  "snuffer.bye": {
    "path": "@project/assets/audio/kottar-en/snuffer.bye.mp3",
    "seconds": 2.1865833333333335,
    "lines": [
      0.0
    ]
  },
  "snuffer.challenge": {
    "path": "@project/assets/audio/kottar-en/snuffer.challenge.mp3",
    "seconds": 7.981875,
    "lines": [
      0.0,
      1.7677,
      4.1277,
      6.1707
    ]
  },
  "snuffer.phase.1": {
    "path": "@project/assets/audio/kottar-en/snuffer.phase.1.mp3",
    "seconds": 3.316125,
    "lines": [
      0.0,
      1.795
    ]
  },
  "snuffer.phase.2": {
    "path": "@project/assets/audio/kottar-en/snuffer.phase.2.mp3",
    "seconds": 3.759875,
    "lines": [
      0.0,
      2.217
    ]
  },
  "snuffer.tune.1": {
    "path": "@project/assets/audio/kottar-en/snuffer.tune.1.mp3",
    "seconds": 1.4345,
    "lines": [
      0.0
    ]
  },
  "snuffer.tune.2": {
    "path": "@project/assets/audio/kottar-en/snuffer.tune.2.mp3",
    "seconds": 1.8153333333333332,
    "lines": [
      0.0
    ]
  },
  "snuffer.threat.1": {
    "path": "@project/assets/audio/kottar-en/snuffer.threat.1.mp3",
    "seconds": 1.379875,
    "lines": [
      0.0
    ]
  },
  "snuffer.threat.2": {
    "path": "@project/assets/audio/kottar-en/snuffer.threat.2.mp3",
    "seconds": 1.8057916666666667,
    "lines": [
      0.0
    ]
  },
  "snuffer.swarmed.1": {
    "path": "@project/assets/audio/kottar-en/snuffer.swarmed.1.mp3",
    "seconds": 1.4118333333333333,
    "lines": [
      0.0
    ]
  },
  "snuffer.swarmed.2": {
    "path": "@project/assets/audio/kottar-en/snuffer.swarmed.2.mp3",
    "seconds": 1.2021666666666666,
    "lines": [
      0.0
    ]
  },
  "snuffer.darkness": {
    "path": "@project/assets/audio/kottar-en/snuffer.darkness.mp3",
    "seconds": 2.0170833333333333,
    "lines": [
      0.0
    ]
  },
  "snuffer.fire": {
    "path": "@project/assets/audio/kottar-en/snuffer.fire.mp3",
    "seconds": 1.8953333333333333,
    "lines": [
      0.0
    ]
  },
  "snuffer.hunt": {
    "path": "@project/assets/audio/kottar-en/snuffer.hunt.mp3",
    "seconds": 2.089208333333333,
    "lines": [
      0.0
    ]
  },
  "snuffer.miss.1": {
    "path": "@project/assets/audio/kottar-en/snuffer.miss.1.mp3",
    "seconds": 1.0922083333333332,
    "lines": [
      0.0
    ]
  },
  "snuffer.miss.2": {
    "path": "@project/assets/audio/kottar-en/snuffer.miss.2.mp3",
    "seconds": 1.1497916666666668,
    "lines": [
      0.0
    ]
  },
  "snuffer.shake": {
    "path": "@project/assets/audio/kottar-en/snuffer.shake.mp3",
    "seconds": 1.0107916666666668,
    "lines": [
      0.0
    ]
  },
  "snuffer.draw.1": {
    "path": "@project/assets/audio/kottar-en/snuffer.draw.1.mp3",
    "seconds": 1.9347083333333333,
    "lines": [
      0.0
    ]
  },
  "snuffer.draw.2": {
    "path": "@project/assets/audio/kottar-en/snuffer.draw.2.mp3",
    "seconds": 1.3171666666666666,
    "lines": [
      0.0
    ]
  },
  "snuffer.choke": {
    "path": "@project/assets/audio/kottar-en/snuffer.choke.mp3",
    "seconds": 2.6057916666666667,
    "lines": [
      0.0
    ]
  },
  "snuffer.swoop": {
    "path": "@project/assets/audio/kottar-en/snuffer.swoop.mp3",
    "seconds": 1.0315,
    "lines": [
      0.0
    ]
  },
  "snuffer.stuck": {
    "path": "@project/assets/audio/kottar-en/snuffer.stuck.mp3",
    "seconds": 2.7725416666666667,
    "lines": [
      0.0
    ]
  },
  "snuffer.knock": {
    "path": "@project/assets/audio/kottar-en/snuffer.knock.mp3",
    "seconds": 2.1827083333333333,
    "lines": [
      0.0
    ]
  },
  "snuffer.preen": {
    "path": "@project/assets/audio/kottar-en/snuffer.preen.mp3",
    "seconds": 1.982875,
    "lines": [
      0.0
    ]
  },
  "intro.stay": {
    "path": "@project/assets/audio/kottar-en/intro.stay.mp3",
    "seconds": 10.412791666666667,
    "lines": [
      0.0,
      2.774,
      5.6907,
      7.498
    ]
  },
  "snuffer.far.ward.1": {
    "path": "@project/assets/audio/kottar-en/snuffer.far.ward.1.mp3",
    "seconds": 2.1374583333333335,
    "lines": [
      0.0
    ]
  },
  "snuffer.far.ward.2": {
    "path": "@project/assets/audio/kottar-en/snuffer.far.ward.2.mp3",
    "seconds": 2.3142916666666666,
    "lines": [
      0.0
    ]
  },
  "snuffer.far.gate": {
    "path": "@project/assets/audio/kottar-en/snuffer.far.gate.mp3",
    "seconds": 2.14325,
    "lines": [
      0.0
    ]
  },
  "snuffer.far.fed": {
    "path": "@project/assets/audio/kottar-en/snuffer.far.fed.mp3",
    "seconds": 2.2460833333333334,
    "lines": [
      0.0
    ]
  },
  "snuffer.far.bell": {
    "path": "@project/assets/audio/kottar-en/snuffer.far.bell.mp3",
    "seconds": 3.4507083333333335,
    "lines": [
      0.0
    ]
  },
  "snuffer.far.idle.1": {
    "path": "@project/assets/audio/kottar-en/snuffer.far.idle.1.mp3",
    "seconds": 2.0149583333333334,
    "lines": [
      0.0
    ]
  },
  "snuffer.far.idle.2": {
    "path": "@project/assets/audio/kottar-en/snuffer.far.idle.2.mp3",
    "seconds": 2.8214166666666665,
    "lines": [
      0.0
    ]
  },
  "snuffer.far.found": {
    "path": "@project/assets/audio/kottar-en/snuffer.far.found.mp3",
    "seconds": 2.6161666666666665,
    "lines": [
      0.0
    ]
  },
  "tut.find": {
    "path": "@project/assets/audio/kottar-en/tut.find.mp3",
    "seconds": 4.610375,
    "lines": [
      0.0
    ]
  },
  "tut.find.nudge.1": {
    "path": "@project/assets/audio/kottar-en/tut.find.nudge.1.mp3",
    "seconds": 3.488958333333333,
    "lines": [
      0.0
    ]
  },
  "tut.find.nudge.2": {
    "path": "@project/assets/audio/kottar-en/tut.find.nudge.2.mp3",
    "seconds": 3.796708333333333,
    "lines": [
      0.0
    ]
  },
  "tut.tune": {
    "path": "@project/assets/audio/kottar-en/tut.tune.mp3",
    "seconds": 3.14,
    "lines": [
      0.0
    ]
  },
  "tut.tune.nudge.1": {
    "path": "@project/assets/audio/kottar-en/tut.tune.nudge.1.mp3",
    "seconds": 3.54,
    "lines": [
      0.0
    ]
  },
  "tut.tune.nudge.2": {
    "path": "@project/assets/audio/kottar-en/tut.tune.nudge.2.mp3",
    "seconds": 4.362833333333334,
    "lines": [
      0.0
    ]
  },
  "tut.friend": {
    "path": "@project/assets/audio/kottar-en/tut.friend.mp3",
    "seconds": 10.423916666666667,
    "lines": [
      0.0,
      1.7223,
      4.5276,
      7.7294
    ]
  },
  "tut.lead": {
    "path": "@project/assets/audio/kottar-en/tut.lead.mp3",
    "seconds": 2.8350833333333334,
    "lines": [
      0.0
    ]
  },
  "tut.throw": {
    "path": "@project/assets/audio/kottar-en/tut.throw.mp3",
    "seconds": 3.787916666666667,
    "lines": [
      0.0
    ]
  },
  "tut.throw.miss.1": {
    "path": "@project/assets/audio/kottar-en/tut.throw.miss.1.mp3",
    "seconds": 4.062791666666667,
    "lines": [
      0.0
    ]
  },
  "tut.throw.miss.2": {
    "path": "@project/assets/audio/kottar-en/tut.throw.miss.2.mp3",
    "seconds": 2.8795,
    "lines": [
      0.0
    ]
  },
  "tut.home": {
    "path": "@project/assets/audio/kottar-en/tut.home.mp3",
    "seconds": 4.2535,
    "lines": [
      0.0
    ]
  },
  "tut.kindle": {
    "path": "@project/assets/audio/kottar-en/tut.kindle.mp3",
    "seconds": 10.079625,
    "lines": [
      0.0,
      3.0571,
      5.7121,
      8.1016
    ]
  },
  "tut.awaken": {
    "path": "@project/assets/audio/kottar-en/tut.awaken.mp3",
    "seconds": 10.266083333333333,
    "lines": [
      0.0,
      2.1097,
      4.5039,
      7.5813
    ]
  },
  "tut.gather": {
    "path": "@project/assets/audio/kottar-en/tut.gather.mp3",
    "seconds": 3.35475,
    "lines": [
      0.0
    ]
  },
  "tut.promise": {
    "path": "@project/assets/audio/kottar-en/tut.promise.mp3",
    "seconds": 10.3145,
    "lines": [
      0.0,
      2.3915,
      5.903,
      7.997
    ]
  },
  "night.start.1": {
    "path": "@project/assets/audio/kottar-en/night.start.1.mp3",
    "seconds": 17.326541666666667,
    "lines": [
      0.0,
      3.3612,
      7.264,
      11.0337,
      13.177
    ]
  },
  "night.start.2": {
    "path": "@project/assets/audio/kottar-en/night.start.2.mp3",
    "seconds": 13.492125,
    "lines": [
      0.0,
      4.0325,
      6.017,
      8.9159,
      10.8719
    ]
  },
  "night.start.2.solved": {
    "path": "@project/assets/audio/kottar-en/night.start.2.solved.mp3",
    "seconds": 12.436125,
    "lines": [
      0.0,
      3.4675,
      5.5705,
      7.9362,
      9.7761
    ]
  },
  "night.start.3": {
    "path": "@project/assets/audio/kottar-en/night.start.3.mp3",
    "seconds": 15.388375,
    "lines": [
      0.0,
      3.0575,
      6.0839,
      9.5283,
      12.7772
    ]
  },
  "night.start.4": {
    "path": "@project/assets/audio/kottar-en/night.start.4.mp3",
    "seconds": 12.740041666666666,
    "lines": [
      0.0,
      3.4589,
      5.6113,
      7.7733,
      10.1839
    ]
  },
  "night.start.4.solved": {
    "path": "@project/assets/audio/kottar-en/night.start.4.solved.mp3",
    "seconds": 12.603916666666667,
    "lines": [
      0.0,
      3.0837,
      4.8416,
      7.3887,
      10.0405
    ]
  },
  "night.start.5": {
    "path": "@project/assets/audio/kottar-en/night.start.5.mp3",
    "seconds": 13.436833333333333,
    "lines": [
      0.0,
      3.0228,
      6.1134,
      8.7188,
      11.4996
    ]
  },
  "night.start.more.1": {
    "path": "@project/assets/audio/kottar-en/night.start.more.1.mp3",
    "seconds": 3.604875,
    "lines": [
      0.0
    ]
  },
  "night.start.more.2": {
    "path": "@project/assets/audio/kottar-en/night.start.more.2.mp3",
    "seconds": 5.032041666666666,
    "lines": [
      0.0
    ]
  },
  "night.bell.1": {
    "path": "@project/assets/audio/kottar-en/night.bell.1.mp3",
    "seconds": 3.9827083333333335,
    "lines": [
      0.0
    ]
  },
  "night.bell.ward": {
    "path": "@project/assets/audio/kottar-en/night.bell.ward.mp3",
    "seconds": 4.068,
    "lines": [
      0.0
    ]
  },
  "night.bell.2": {
    "path": "@project/assets/audio/kottar-en/night.bell.2.mp3",
    "seconds": 3.394083333333333,
    "lines": [
      0.0
    ]
  },
  "night.midnight.safe": {
    "path": "@project/assets/audio/kottar-en/night.midnight.safe.mp3",
    "seconds": 5.036791666666667,
    "lines": [
      0.0
    ]
  },
  "night.midnight.lost": {
    "path": "@project/assets/audio/kottar-en/night.midnight.lost.mp3",
    "seconds": 4.742708333333334,
    "lines": [
      0.0,
      2.2655
    ]
  },
  "night.gameover": {
    "path": "@project/assets/audio/kottar-en/night.gameover.mp3",
    "seconds": 6.970583333333333,
    "lines": [
      0.0,
      3.2619
    ]
  },
  "story.dawn": {
    "path": "@project/assets/audio/kottar-en/story.dawn.mp3",
    "seconds": 13.346958333333333,
    "lines": [
      0.0,
      2.1848,
      4.5089,
      7.1665,
      10.0338
    ]
  },
  "story.end": {
    "path": "@project/assets/audio/kottar-en/story.end.mp3",
    "seconds": 4.517833333333333,
    "lines": [
      0.0
    ]
  },
  "story.post": {
    "path": "@project/assets/audio/kottar-en/story.post.mp3",
    "seconds": 3.453291666666667,
    "lines": [
      0.0
    ]
  },
  "story.ward.lit.1": {
    "path": "@project/assets/audio/kottar-en/story.ward.lit.1.mp3",
    "seconds": 4.311166666666667,
    "lines": [
      0.0
    ]
  },
  "story.ward.lit.2": {
    "path": "@project/assets/audio/kottar-en/story.ward.lit.2.mp3",
    "seconds": 3.466458333333333,
    "lines": [
      0.0
    ]
  },
  "story.ward.lit.3": {
    "path": "@project/assets/audio/kottar-en/story.ward.lit.3.mp3",
    "seconds": 4.106916666666667,
    "lines": [
      0.0
    ]
  },
  "story.ward.church": {
    "path": "@project/assets/audio/kottar-en/story.ward.church.mp3",
    "seconds": 4.70725,
    "lines": [
      0.0
    ]
  },
  "story.ward.well": {
    "path": "@project/assets/audio/kottar-en/story.ward.well.mp3",
    "seconds": 3.9629166666666666,
    "lines": [
      0.0
    ]
  },
  "story.ward.orchard": {
    "path": "@project/assets/audio/kottar-en/story.ward.orchard.mp3",
    "seconds": 3.8894166666666665,
    "lines": [
      0.0
    ]
  },
  "story.jack.eye": {
    "path": "@project/assets/audio/kottar-en/story.jack.eye.mp3",
    "seconds": 3.9343333333333335,
    "lines": [
      0.0
    ]
  },
  "story.reunion": {
    "path": "@project/assets/audio/kottar-en/story.reunion.mp3",
    "seconds": 13.268041666666667,
    "lines": [
      0.0,
      3.1,
      6.6146,
      9.5425
    ]
  },
  "story.reunion.where": {
    "path": "@project/assets/audio/kottar-en/story.reunion.where.mp3",
    "seconds": 15.970666666666666,
    "lines": [
      0.0,
      3.737,
      7.8956,
      11.4671
    ]
  },
  "story.hollow": {
    "path": "@project/assets/audio/kottar-en/story.hollow.mp3",
    "seconds": 7.022833333333334,
    "lines": [
      0.0,
      4.5116
    ]
  },
  "story.home": {
    "path": "@project/assets/audio/kottar-en/story.home.mp3",
    "seconds": 5.2672083333333335,
    "lines": [
      0.0
    ]
  },
  "story.mimic.1": {
    "path": "@project/assets/audio/kottar-en/story.mimic.1.mp3",
    "seconds": 4.335541666666667,
    "lines": [
      0.0
    ]
  },
  "story.mimic.after": {
    "path": "@project/assets/audio/kottar-en/story.mimic.after.mp3",
    "seconds": 4.090916666666667,
    "lines": [
      0.0
    ]
  },
  "hint.pumpkin.1": {
    "path": "@project/assets/audio/kottar-en/hint.pumpkin.1.mp3",
    "seconds": 5.005916666666667,
    "lines": [
      0.0
    ]
  },
  "hint.pumpkin.2": {
    "path": "@project/assets/audio/kottar-en/hint.pumpkin.2.mp3",
    "seconds": 5.792125,
    "lines": [
      0.0
    ]
  },
  "hint.pumpkin.big": {
    "path": "@project/assets/audio/kottar-en/hint.pumpkin.big.mp3",
    "seconds": 4.2485,
    "lines": [
      0.0
    ]
  },
  "hint.pumpkin.giant": {
    "path": "@project/assets/audio/kottar-en/hint.pumpkin.giant.mp3",
    "seconds": 3.4637083333333334,
    "lines": [
      0.0
    ]
  },
  "hint.delivered.1": {
    "path": "@project/assets/audio/kottar-en/hint.delivered.1.mp3",
    "seconds": 4.578833333333334,
    "lines": [
      0.0
    ]
  },
  "hint.delivered.2": {
    "path": "@project/assets/audio/kottar-en/hint.delivered.2.mp3",
    "seconds": 2.71825,
    "lines": [
      0.0
    ]
  },
  "hint.delivered.3": {
    "path": "@project/assets/audio/kottar-en/hint.delivered.3.mp3",
    "seconds": 3.54,
    "lines": [
      0.0
    ]
  },
  "hint.hatched.many": {
    "path": "@project/assets/audio/kottar-en/hint.hatched.many.mp3",
    "seconds": 4.286666666666667,
    "lines": [
      0.0
    ]
  },
  "hint.lantern.1": {
    "path": "@project/assets/audio/kottar-en/hint.lantern.1.mp3",
    "seconds": 3.2644583333333332,
    "lines": [
      0.0
    ]
  },
  "hint.lantern.2": {
    "path": "@project/assets/audio/kottar-en/hint.lantern.2.mp3",
    "seconds": 4.53875,
    "lines": [
      0.0
    ]
  },
  "hint.lantern.lit.1": {
    "path": "@project/assets/audio/kottar-en/hint.lantern.lit.1.mp3",
    "seconds": 5.672416666666667,
    "lines": [
      0.0
    ]
  },
  "hint.lantern.lit.2": {
    "path": "@project/assets/audio/kottar-en/hint.lantern.lit.2.mp3",
    "seconds": 4.1,
    "lines": [
      0.0
    ]
  },
  "hint.ward": {
    "path": "@project/assets/audio/kottar-en/hint.ward.mp3",
    "seconds": 6.5,
    "lines": [
      0.0
    ]
  },
  "hint.thorns": {
    "path": "@project/assets/audio/kottar-en/hint.thorns.mp3",
    "seconds": 4.818375,
    "lines": [
      0.0
    ]
  },
  "hint.gate.sealed": {
    "path": "@project/assets/audio/kottar-en/hint.gate.sealed.mp3",
    "seconds": 4.614,
    "lines": [
      0.0
    ]
  },
  "hint.gate.open": {
    "path": "@project/assets/audio/kottar-en/hint.gate.open.mp3",
    "seconds": 4.392833333333333,
    "lines": [
      0.0
    ]
  },
  "hint.gate.small": {
    "path": "@project/assets/audio/kottar-en/hint.gate.small.mp3",
    "seconds": 4.687375,
    "lines": [
      0.0
    ]
  },
  "story.gate.open.1": {
    "path": "@project/assets/audio/kottar-en/story.gate.open.1.mp3",
    "seconds": 3.866,
    "lines": [
      0.0
    ]
  },
  "story.gate.open.2": {
    "path": "@project/assets/audio/kottar-en/story.gate.open.2.mp3",
    "seconds": 3.3695,
    "lines": [
      0.0
    ]
  },
  "story.gate.well": {
    "path": "@project/assets/audio/kottar-en/story.gate.well.mp3",
    "seconds": 4.441208333333333,
    "lines": [
      0.0
    ]
  },
  "hint.river": {
    "path": "@project/assets/audio/kottar-en/hint.river.mp3",
    "seconds": 4.901291666666666,
    "lines": [
      0.0
    ]
  },
  "hint.teacup.push": {
    "path": "@project/assets/audio/kottar-en/hint.teacup.push.mp3",
    "seconds": 3.616833333333333,
    "lines": [
      0.0
    ]
  },
  "story.teacup.launch": {
    "path": "@project/assets/audio/kottar-en/story.teacup.launch.mp3",
    "seconds": 4.5065,
    "lines": [
      0.0
    ]
  },
  "story.teacup.cross": {
    "path": "@project/assets/audio/kottar-en/story.teacup.cross.mp3",
    "seconds": 3.3360833333333333,
    "lines": [
      0.0
    ]
  },
  "hint.snuffed.1": {
    "path": "@project/assets/audio/kottar-en/hint.snuffed.1.mp3",
    "seconds": 4.971583333333333,
    "lines": [
      0.0
    ]
  },
  "hint.snuffed.2": {
    "path": "@project/assets/audio/kottar-en/hint.snuffed.2.mp3",
    "seconds": 5.22,
    "lines": [
      0.0
    ]
  },
  "hint.water": {
    "path": "@project/assets/audio/kottar-en/hint.water.mp3",
    "seconds": 5.292333333333334,
    "lines": [
      0.0
    ]
  },
  "hint.stragglers.1": {
    "path": "@project/assets/audio/kottar-en/hint.stragglers.1.mp3",
    "seconds": 4.231791666666667,
    "lines": [
      0.0
    ]
  },
  "hint.stragglers.2": {
    "path": "@project/assets/audio/kottar-en/hint.stragglers.2.mp3",
    "seconds": 4.95625,
    "lines": [
      0.0
    ]
  },
  "hint.alone": {
    "path": "@project/assets/audio/kottar-en/hint.alone.mp3",
    "seconds": 5.3365,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.arrive": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.arrive.mp3",
    "seconds": 5.323083333333333,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.charge": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.charge.mp3",
    "seconds": 3.8394166666666667,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.near.1": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.near.1.mp3",
    "seconds": 4.33075,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.near.2": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.near.2.mp3",
    "seconds": 3.64,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.carried": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.carried.mp3",
    "seconds": 4.058125,
    "lines": [
      0.0
    ]
  },
  "hint.freed": {
    "path": "@project/assets/audio/kottar-en/hint.freed.mp3",
    "seconds": 3.482291666666667,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.taken.1": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.taken.1.mp3",
    "seconds": 3.9676666666666667,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.taken.2": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.taken.2.mp3",
    "seconds": 3.9332083333333334,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.taken.3": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.taken.3.mp3",
    "seconds": 4.0695,
    "lines": [
      0.0
    ]
  },
  "story.gloam.lair": {
    "path": "@project/assets/audio/kottar-en/story.gloam.lair.mp3",
    "seconds": 11.435791666666667,
    "lines": [
      0.0,
      2.2616,
      5.009,
      8.014
    ]
  },
  "hint.gloam.dazed": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.dazed.mp3",
    "seconds": 4.429375,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.pounce": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.pounce.mp3",
    "seconds": 3.566333333333333,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.rage": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.rage.mp3",
    "seconds": 3.587833333333333,
    "lines": [
      0.0
    ]
  },
  "story.gloam.beaten": {
    "path": "@project/assets/audio/kottar-en/story.gloam.beaten.mp3",
    "seconds": 3.782125,
    "lines": [
      0.0
    ]
  },
  "hint.keepsake.hidden": {
    "path": "@project/assets/audio/kottar-en/hint.keepsake.hidden.mp3",
    "seconds": 3.27875,
    "lines": [
      0.0
    ]
  },
  "hint.gloam.flee": {
    "path": "@project/assets/audio/kottar-en/hint.gloam.flee.mp3",
    "seconds": 3.439416666666667,
    "lines": [
      0.0
    ]
  },
  "hint.wind.rising.1": {
    "path": "@project/assets/audio/kottar-en/hint.wind.rising.1.mp3",
    "seconds": 3.627666666666667,
    "lines": [
      0.0
    ]
  },
  "hint.wind.rising.2": {
    "path": "@project/assets/audio/kottar-en/hint.wind.rising.2.mp3",
    "seconds": 2.584041666666667,
    "lines": [
      0.0
    ]
  },
  "hint.wind.blown": {
    "path": "@project/assets/audio/kottar-en/hint.wind.blown.mp3",
    "seconds": 5.334791666666667,
    "lines": [
      0.0
    ]
  },
  "hint.wander.1": {
    "path": "@project/assets/audio/kottar-en/hint.wander.1.mp3",
    "seconds": 4.046333333333333,
    "lines": [
      0.0
    ]
  },
  "hint.wander.3": {
    "path": "@project/assets/audio/kottar-en/hint.wander.3.mp3",
    "seconds": 4.573125,
    "lines": [
      0.0
    ]
  },
  "hint.home.waiting": {
    "path": "@project/assets/audio/kottar-en/hint.home.waiting.mp3",
    "seconds": 4.97625,
    "lines": [
      0.0
    ]
  },
  "hint.beacon.near": {
    "path": "@project/assets/audio/kottar-en/hint.beacon.near.mp3",
    "seconds": 3.814416666666667,
    "lines": [
      0.0
    ]
  },
  "hint.home.dark": {
    "path": "@project/assets/audio/kottar-en/hint.home.dark.mp3",
    "seconds": 4.18,
    "lines": [
      0.0
    ]
  },
  "hint.doorstep": {
    "path": "@project/assets/audio/kottar-en/hint.doorstep.mp3",
    "seconds": 3.094375,
    "lines": [
      0.0
    ]
  },
  "hint.brood.first": {
    "path": "@project/assets/audio/kottar-en/hint.brood.first.mp3",
    "seconds": 4.787708333333334,
    "lines": [
      0.0
    ]
  },
  "hint.brood.grab": {
    "path": "@project/assets/audio/kottar-en/hint.brood.grab.mp3",
    "seconds": 5.22,
    "lines": [
      0.0
    ]
  },
  "hint.brood.nest": {
    "path": "@project/assets/audio/kottar-en/hint.brood.nest.mp3",
    "seconds": 4.352833333333334,
    "lines": [
      0.0
    ]
  },
  "hint.keepsake.first": {
    "path": "@project/assets/audio/kottar-en/hint.keepsake.first.mp3",
    "seconds": 4.8501666666666665,
    "lines": [
      0.0
    ]
  },
  "hint.keepsake.silk": {
    "path": "@project/assets/audio/kottar-en/hint.keepsake.silk.mp3",
    "seconds": 4.581791666666667,
    "lines": [
      0.0
    ]
  },
  "story.keepsake.area": {
    "path": "@project/assets/audio/kottar-en/story.keepsake.area.mp3",
    "seconds": 3.7982916666666666,
    "lines": [
      0.0
    ]
  },
  "story.keepsake.all": {
    "path": "@project/assets/audio/kottar-en/story.keepsake.all.mp3",
    "seconds": 5.03775,
    "lines": [
      0.0
    ]
  },
  "hint.roll": {
    "path": "@project/assets/audio/kottar-en/hint.roll.mp3",
    "seconds": 5.127208333333333,
    "lines": [
      0.0
    ]
  },
  "hint.box.static": {
    "path": "@project/assets/audio/kottar-en/hint.box.static.mp3",
    "seconds": 4.935375,
    "lines": [
      0.0
    ]
  },
  "hint.puzzle.chimes": {
    "path": "@project/assets/audio/kottar-en/hint.puzzle.chimes.mp3",
    "seconds": 6.905208333333333,
    "lines": [
      0.0,
      3.381
    ]
  },
  "hint.puzzle.plate": {
    "path": "@project/assets/audio/kottar-en/hint.puzzle.plate.mp3",
    "seconds": 4.124875,
    "lines": [
      0.0
    ]
  },
  "hint.crows.raid": {
    "path": "@project/assets/audio/kottar-en/hint.crows.raid.mp3",
    "seconds": 3.13825,
    "lines": [
      0.0
    ]
  },
  "story.crows.scattered": {
    "path": "@project/assets/audio/kottar-en/story.crows.scattered.mp3",
    "seconds": 3.6966666666666668,
    "lines": [
      0.0
    ]
  },
  "story.bells.rung": {
    "path": "@project/assets/audio/kottar-en/story.bells.rung.mp3",
    "seconds": 4.781916666666667,
    "lines": [
      0.0
    ]
  },
  "story.millstone.home": {
    "path": "@project/assets/audio/kottar-en/story.millstone.home.mp3",
    "seconds": 4.736541666666667,
    "lines": [
      0.0
    ]
  },
  "hint.rally": {
    "path": "@project/assets/audio/kottar-en/hint.rally.mp3",
    "seconds": 4.955875,
    "lines": [
      0.0
    ]
  },
  "hint.puzzle.stone": {
    "path": "@project/assets/audio/kottar-en/hint.puzzle.stone.mp3",
    "seconds": 4.339208333333334,
    "lines": [
      0.0
    ]
  },
  "place.trail": {
    "path": "@project/assets/audio/kottar-en/place.trail.mp3",
    "seconds": 3.93125,
    "lines": [
      0.0
    ]
  },
  "place.teacup": {
    "path": "@project/assets/audio/kottar-en/place.teacup.mp3",
    "seconds": 3.608375,
    "lines": [
      0.0
    ]
  },
  "place.bramble": {
    "path": "@project/assets/audio/kottar-en/place.bramble.mp3",
    "seconds": 4.182958333333334,
    "lines": [
      0.0
    ]
  },
  "place.post": {
    "path": "@project/assets/audio/kottar-en/place.post.mp3",
    "seconds": 4.706291666666667,
    "lines": [
      0.0
    ]
  },
  "place.fence": {
    "path": "@project/assets/audio/kottar-en/place.fence.mp3",
    "seconds": 4.613833333333333,
    "lines": [
      0.0
    ]
  },
  "place.well": {
    "path": "@project/assets/audio/kottar-en/place.well.mp3",
    "seconds": 4.2815,
    "lines": [
      0.0
    ]
  },
  "place.cottage": {
    "path": "@project/assets/audio/kottar-en/place.cottage.mp3",
    "seconds": 4.85675,
    "lines": [
      0.0
    ]
  },
  "place.graves": {
    "path": "@project/assets/audio/kottar-en/place.graves.mp3",
    "seconds": 5.24975,
    "lines": [
      0.0
    ]
  },
  "place.stump": {
    "path": "@project/assets/audio/kottar-en/place.stump.mp3",
    "seconds": 5.297416666666667,
    "lines": [
      0.0
    ]
  },
  "place.hollow": {
    "path": "@project/assets/audio/kottar-en/place.hollow.mp3",
    "seconds": 4.807916666666666,
    "lines": [
      0.0
    ]
  },
  "idle.1": {
    "path": "@project/assets/audio/kottar-en/idle.1.mp3",
    "seconds": 4.2295,
    "lines": [
      0.0
    ]
  },
  "idle.2": {
    "path": "@project/assets/audio/kottar-en/idle.2.mp3",
    "seconds": 4.987916666666667,
    "lines": [
      0.0
    ]
  },
  "idle.3": {
    "path": "@project/assets/audio/kottar-en/idle.3.mp3",
    "seconds": 4.121666666666667,
    "lines": [
      0.0
    ]
  },
  "idle.4": {
    "path": "@project/assets/audio/kottar-en/idle.4.mp3",
    "seconds": 3.6035,
    "lines": [
      0.0
    ]
  },
  "idle.5": {
    "path": "@project/assets/audio/kottar-en/idle.5.mp3",
    "seconds": 3.523041666666667,
    "lines": [
      0.0
    ]
  },
  "idle.6": {
    "path": "@project/assets/audio/kottar-en/idle.6.mp3",
    "seconds": 3.9132083333333334,
    "lines": [
      0.0
    ]
  },
  "winter.bell": {
    "path": "@project/assets/audio/kottar-en/winter.bell.mp3",
    "seconds": 7.9779583333333335,
    "lines": [
      0.0,
      3.9164
    ]
  },
  "v.reply.fir": {
    "path": "@project/assets/audio/kottar-en/v.reply.fir.mp3",
    "seconds": 5.009625,
    "lines": [
      0.0
    ]
  },
  "v.reply.bells": {
    "path": "@project/assets/audio/kottar-en/v.reply.bells.mp3",
    "seconds": 5.699416666666667,
    "lines": [
      0.0
    ]
  },
  "v.reply.stones": {
    "path": "@project/assets/audio/kottar-en/v.reply.stones.mp3",
    "seconds": 4.81625,
    "lines": [
      0.0
    ]
  },
  "v.reply.whistle": {
    "path": "@project/assets/audio/kottar-en/v.reply.whistle.mp3",
    "seconds": 4.035458333333334,
    "lines": [
      0.0
    ]
  },
  "v.reply.notes": {
    "path": "@project/assets/audio/kottar-en/v.reply.notes.mp3",
    "seconds": 4.5252083333333335,
    "lines": [
      0.0
    ]
  },
  "v.reply.bird": {
    "path": "@project/assets/audio/kottar-en/v.reply.bird.mp3",
    "seconds": 4.702708333333334,
    "lines": [
      0.0
    ]
  },
  "v.reply.chapel": {
    "path": "@project/assets/audio/kottar-en/v.reply.chapel.mp3",
    "seconds": 4.26,
    "lines": [
      0.0
    ]
  },
  "v.reply.wool": {
    "path": "@project/assets/audio/kottar-en/v.reply.wool.mp3",
    "seconds": 4.043916666666667,
    "lines": [
      0.0
    ]
  },
  "v.reply.lure": {
    "path": "@project/assets/audio/kottar-en/v.reply.lure.mp3",
    "seconds": 2.692,
    "lines": [
      0.0
    ]
  },
  "v.reply.loose": {
    "path": "@project/assets/audio/kottar-en/v.reply.loose.mp3",
    "seconds": 5.290666666666667,
    "lines": [
      0.0
    ]
  },
  "v.reply.goat": {
    "path": "@project/assets/audio/kottar-en/v.reply.goat.mp3",
    "seconds": 2.7812916666666667,
    "lines": [
      0.0
    ]
  },
  "v.reply.knots": {
    "path": "@project/assets/audio/kottar-en/v.reply.knots.mp3",
    "seconds": 4.26,
    "lines": [
      0.0
    ]
  },
  "v.reply.escort": {
    "path": "@project/assets/audio/kottar-en/v.reply.escort.mp3",
    "seconds": 5.036291666666667,
    "lines": [
      0.0
    ]
  },
  "v.reply.home": {
    "path": "@project/assets/audio/kottar-en/v.reply.home.mp3",
    "seconds": 4.006666666666667,
    "lines": [
      0.0
    ]
  },
  "v.lure": {
    "path": "@project/assets/audio/kottar-en/v.lure.mp3",
    "seconds": 4.970041666666667,
    "lines": [
      0.0,
      1.87
    ]
  },
  "v.bundle": {
    "path": "@project/assets/audio/kottar-en/v.bundle.mp3",
    "seconds": 7.399958333333333,
    "lines": [
      0.0,
      3.6968
    ]
  },
  "v.knots": {
    "path": "@project/assets/audio/kottar-en/v.knots.mp3",
    "seconds": 8.068958333333333,
    "lines": [
      0.0,
      3.3835
    ]
  },
  "v.home": {
    "path": "@project/assets/audio/kottar-en/v.home.mp3",
    "seconds": 6.524041666666666,
    "lines": [
      0.0,
      2.937
    ]
  },
  "v.arrival": {
    "path": "@project/assets/audio/kottar-en/v.arrival.mp3",
    "seconds": 5.5055,
    "lines": [
      0.0,
      2.0668
    ]
  },
  "v.cart": {
    "path": "@project/assets/audio/kottar-en/v.cart.mp3",
    "seconds": 7.293458333333334,
    "lines": [
      0.0,
      2.8273
    ]
  },
  "v.brake": {
    "path": "@project/assets/audio/kottar-en/v.brake.mp3",
    "seconds": 5.35375,
    "lines": [
      0.0,
      1.63
    ]
  },
  "v.safe": {
    "path": "@project/assets/audio/kottar-en/v.safe.mp3",
    "seconds": 9.234,
    "lines": [
      0.0,
      5.5756
    ]
  },
  "v.west": {
    "path": "@project/assets/audio/kottar-en/v.west.mp3",
    "seconds": 8.517,
    "lines": [
      0.0,
      5.4099
    ]
  },
  "v.mouse": {
    "path": "@project/assets/audio/kottar-en/v.mouse.mp3",
    "seconds": 7.0265,
    "lines": [
      0.0,
      3.2465
    ]
  },
  "v.buns": {
    "path": "@project/assets/audio/kottar-en/v.buns.mp3",
    "seconds": 7.394916666666667,
    "lines": [
      0.0,
      4.5941
    ]
  },
  "v.packed": {
    "path": "@project/assets/audio/kottar-en/v.packed.mp3",
    "seconds": 5.6146666666666665,
    "lines": [
      0.0,
      2.1166
    ]
  },
  "v.foxLate": {
    "path": "@project/assets/audio/kottar-en/v.foxLate.mp3",
    "seconds": 5.303791666666666,
    "lines": [
      0.0,
      2.3668
    ]
  },
  "v.bells": {
    "path": "@project/assets/audio/kottar-en/v.bells.mp3",
    "seconds": 5.699208333333333,
    "lines": [
      0.0,
      2.5905
    ]
  },
  "v.fox": {
    "path": "@project/assets/audio/kottar-en/v.fox.mp3",
    "seconds": 6.588375,
    "lines": [
      0.0,
      2.7638
    ]
  },
  "v.whistle": {
    "path": "@project/assets/audio/kottar-en/v.whistle.mp3",
    "seconds": 4.399708333333334,
    "lines": [
      0.0,
      1.4748
    ]
  },
  "v.trail": {
    "path": "@project/assets/audio/kottar-en/v.trail.mp3",
    "seconds": 5.1978333333333335,
    "lines": [
      0.0,
      1.8849
    ]
  },
  "v.snow": {
    "path": "@project/assets/audio/kottar-en/v.snow.mp3",
    "seconds": 5.1495,
    "lines": [
      0.0,
      2.957
    ]
  },
  "v.secret": {
    "path": "@project/assets/audio/kottar-en/v.secret.mp3",
    "seconds": 8.844416666666667,
    "lines": [
      0.0,
      4.9233
    ]
  },
  "v.door": {
    "path": "@project/assets/audio/kottar-en/v.door.mp3",
    "seconds": 6.363166666666666,
    "lines": [
      0.0,
      2.9111
    ]
  },
  "v.ingrid": {
    "path": "@project/assets/audio/kottar-en/v.ingrid.mp3",
    "seconds": 10.261625,
    "lines": [
      0.0,
      3.7673
    ]
  },
  "v.scarf": {
    "path": "@project/assets/audio/kottar-en/v.scarf.mp3",
    "seconds": 7.501916666666666,
    "lines": [
      0.0,
      2.6391
    ]
  },
  "v.last": {
    "path": "@project/assets/audio/kottar-en/v.last.mp3",
    "seconds": 9.178791666666667,
    "lines": [
      0.0,
      4.6115
    ]
  },
  "v.fir": {
    "path": "@project/assets/audio/kottar-en/v.fir.mp3",
    "seconds": 7.576375,
    "lines": [
      0.0,
      4.1192
    ]
  },
  "v.notes": {
    "path": "@project/assets/audio/kottar-en/v.notes.mp3",
    "seconds": 5.860666666666667,
    "lines": [
      0.0,
      1.8927
    ]
  },
  "v.bird": {
    "path": "@project/assets/audio/kottar-en/v.bird.mp3",
    "seconds": 6.203083333333334,
    "lines": [
      0.0,
      2.6382
    ]
  },
  "v.chapel": {
    "path": "@project/assets/audio/kottar-en/v.chapel.mp3",
    "seconds": 6.74275,
    "lines": [
      0.0,
      3.1772
    ]
  },
  "v.wool": {
    "path": "@project/assets/audio/kottar-en/v.wool.mp3",
    "seconds": 7.076625,
    "lines": [
      0.0,
      3.387
    ]
  },
  "v.loose": {
    "path": "@project/assets/audio/kottar-en/v.loose.mp3",
    "seconds": 7.3373333333333335,
    "lines": [
      0.0,
      2.6214
    ]
  },
  "v.goat": {
    "path": "@project/assets/audio/kottar-en/v.goat.mp3",
    "seconds": 8.982416666666667,
    "lines": [
      0.0,
      3.6821
    ]
  },
  "v.escort": {
    "path": "@project/assets/audio/kottar-en/v.escort.mp3",
    "seconds": 7.493458333333334,
    "lines": [
      0.0,
      2.8478
    ]
  },
  "winter.silence": {
    "path": "@project/assets/audio/kottar-en/winter.silence.mp3",
    "seconds": 6.194458333333333,
    "lines": [
      0.0,
      3.1462
    ]
  },
  "winter.tune": {
    "path": "@project/assets/audio/kottar-en/winter.tune.mp3",
    "seconds": 5.737166666666667,
    "lines": [
      0.0,
      2.034
    ]
  },
  "winter.gunnar": {
    "path": "@project/assets/audio/kottar-en/winter.gunnar.mp3",
    "seconds": 6.566833333333333,
    "lines": [
      0.0,
      2.5123
    ]
  },
  "winter.present": {
    "path": "@project/assets/audio/kottar-en/winter.present.mp3",
    "seconds": 6.457083333333333,
    "lines": [
      0.0,
      2.7272
    ]
  },
  "winter.star": {
    "path": "@project/assets/audio/kottar-en/winter.star.mp3",
    "seconds": 5.014125,
    "lines": [
      0.0,
      2.5775
    ]
  },
  "winter.next": {
    "path": "@project/assets/audio/kottar-en/winter.next.mp3",
    "seconds": 4.051,
    "lines": [
      0.0,
      2.0567
    ]
  },
  "night.start.3.clear": {
    "path": "@project/assets/audio/kottar-en/night.start.3.clear.mp3",
    "seconds": 12.281416666666667,
    "lines": [
      0.0,
      2.7087,
      4.6905,
      7.0358,
      9.4014
    ]
  },
  "night.start.3.found": {
    "path": "@project/assets/audio/kottar-en/night.start.3.found.mp3",
    "seconds": 11.451625,
    "lines": [
      0.0,
      2.0571,
      4.5685,
      7.2803,
      9.1103
    ]
  },
  "night.start.5.ready": {
    "path": "@project/assets/audio/kottar-en/night.start.5.ready.mp3",
    "seconds": 12.946458333333334,
    "lines": [
      0.0,
      2.9377,
      5.9543,
      8.4543,
      10.6986
    ]
  },
  "night.start.packed": {
    "path": "@project/assets/audio/kottar-en/night.start.packed.mp3",
    "seconds": 11.09625,
    "lines": [
      0.0,
      2.3747,
      4.6552,
      6.5957,
      8.9199
    ]
  }
};
