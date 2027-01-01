export type KeepsakeKind = 'open' | 'hidden' | 'silk' | 'nest' | 'sealed';

export interface KeepsakeSpot { id: number; area: number; x: number; z: number; kind: KeepsakeKind; name: string; hint: string }

export const KEEPSAKE_AREAS = ['Spring Square','Filter Crossing','Old Well','Orchard Terrace','North Dam'] as const;
export const KEEPSAKES: readonly KeepsakeSpot[] = [
  {"id": 0, "area": 0, "x": 5, "z": 34, "name": "The tiny thimble", "kind": "open", "hint": "East of the pump."},
  {"id": 1, "area": 0, "x": -9, "z": 30, "name": "A lucky acorn", "kind": "hidden", "hint": "West of the pump. Play the kalimba to uncover it."},
  {"id": 2, "area": 0, "x": -18, "z": 27, "name": "A wool cap", "kind": "open", "hint": "East of school."},
  {"id": 3, "area": 0, "x": -30, "z": 25, "name": "A toffee apple", "kind": "open", "hint": "West of school."},
  {"id": 4, "area": 0, "x": -25, "z": 20, "name": "A wishbone", "kind": "hidden", "hint": "North of school. Play the kalimba to uncover it."},
  {"id": 5, "area": 1, "x": -7, "z": 12, "name": "The scout’s key", "kind": "open", "hint": "West of the filter."},
  {"id": 6, "area": 1, "x": 1, "z": 15, "name": "A raven feather", "kind": "hidden", "hint": "Southeast of the wheel. Play the kalimba to uncover it."},
  {"id": 7, "area": 1, "x": 5, "z": 8, "name": "A folded chart", "kind": "open", "hint": "East of the filter."},
  {"id": 8, "area": 1, "x": -4, "z": 5, "name": "A moth brooch", "kind": "open", "hint": "Northwest of the wheel."},
  {"id": 9, "area": 1, "x": 5, "z": 2, "name": "A ginger star", "kind": "hidden", "hint": "Northeast of the crossing. Play the kalimba to uncover it."},
  {"id": 10, "area": 2, "x": -12, "z": -14, "name": "A wishing penny", "kind": "open", "hint": "West of the well."},
  {"id": 11, "area": 2, "x": -7, "z": -9, "name": "The bucket bell", "kind": "hidden", "hint": "South of the well. Play the kalimba to uncover it."},
  {"id": 12, "area": 2, "x": -2, "z": -17, "name": "A tiny crown", "kind": "open", "hint": "Northeast of the well."},
  {"id": 13, "area": 2, "x": -10, "z": -19, "name": "A silver spoon", "kind": "open", "hint": "Northwest of the well."},
  {"id": 14, "area": 2, "x": -4, "z": -22, "name": "A glass marble", "kind": "hidden", "hint": "North of the well. Play the kalimba to uncover it."},
  {"id": 15, "area": 3, "x": 24, "z": -32, "name": "A golden pear", "kind": "open", "hint": "Southwest of the terrace."},
  {"id": 16, "area": 3, "x": 29, "z": -39, "name": "A brass button", "kind": "hidden", "hint": "West of the valves. Play the kalimba to uncover it."},
  {"id": 17, "area": 3, "x": 34, "z": -36, "name": "A hive charm", "kind": "open", "hint": "South of the valves."},
  {"id": 18, "area": 3, "x": 38, "z": -40, "name": "A cider cork", "kind": "open", "hint": "East of the valves."},
  {"id": 19, "area": 3, "x": 31, "z": -34, "name": "A lost mitten", "kind": "hidden", "hint": "Southwest of the valves. Play the kalimba to uncover it."},
  {"id": 20, "area": 4, "x": -3, "z": -51, "name": "The ferry bell", "kind": "open", "hint": "West of the far landing."},
  {"id": 21, "area": 4, "x": 5, "z": -55, "name": "A moonstone", "kind": "hidden", "hint": "East of the far landing. Play the kalimba to uncover it."},
  {"id": 22, "area": 4, "x": -7, "z": -61, "name": "A silk purse", "kind": "open", "hint": "West of the dam trail."},
  {"id": 23, "area": 4, "x": 2, "z": -67, "name": "An iced fir biscuit", "kind": "open", "hint": "Southeast of the dam."},
  {"id": 24, "area": 4, "x": -6, "z": -73, "name": "A signal spark", "kind": "hidden", "hint": "West of the rake. Play the kalimba to uncover it."}
];
