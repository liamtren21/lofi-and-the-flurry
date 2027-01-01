export const KEEPSAKES = 25;
export function heroPoints(gifts:number, lanterns:number, crew:number):number {
  return gifts * 100 + lanterns * 50 + crew * 10;
}

export const NAME_PATTERN = /^[\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)*$/u;
export const NAME_RULE = 'Use 2–16 letters, numbers, spaces, - or _.';
export const NAME_UNKIND = 'Pick a kinder name.';

/**
 * Words a public board will not show, matched inside a name squashed to plain letters (case, spaces, marks, repeats and
 * look-alike digits folded away; repeated letters too, for words without a double of their own). Kept short and unmistakable: a longer list starts catching ordinary names.
 */
const UNKIND = [
  'fuck', 'shit', 'cunt', 'bitch', 'whore', 'slut', 'nigger', 'nigga', 'faggot', 'retard', 'nazi', 'hitler', 'kike',
  'chink', 'tranny', 'pussy', 'penis', 'vagina', 'porn',
];
const LOOKALIKE: Record<string, string> = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', $: 's', '@': 'a' };

const plainLetters = (name: string): string =>
  Array.from(name.normalize('NFKD').toLowerCase(), char => LOOKALIKE[char] ?? char).join('').replace(/[^a-z]/g, '');
const foldRepeats = (letters: string): string => letters.replace(/(.)\1+/g, '$1');
/** A word with a double letter of its own is matched as spelled ("nigger", not "Niger"); the rest also when stretched. */
const hasDouble = (word: string): boolean => /(.)\1/.test(word);

export function unkindName(name: string): boolean {
  const plain = plainLetters(name), folded = foldRepeats(plain);
  return UNKIND.some(word => (hasDouble(word) ? plain : folded).includes(word) || plain.includes(word));
}

/** A name as it will be stored, or the reason it cannot be. */
export function cleanName(value: unknown): { value: string; error: string | null } {
  if (typeof value !== 'string') return { value: '', error: NAME_RULE };
  const name = value.normalize('NFC').trim().replace(/\s+/gu, ' ');
  const length = Array.from(name).length;
  if (length < 2 || length > 16 || !NAME_PATTERN.test(name)) return { value: name, error: NAME_RULE };
  return { value: name, error: unkindName(name) ? NAME_UNKIND : null };
}
