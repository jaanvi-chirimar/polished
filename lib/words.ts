/** The word filter. No Firebase or React Native in here, so it's easy to test. */

/** Slurs, sexual harassment and telling someone to hurt themselves. Never allowed. */
const NEVER = [
  'nigger', 'nigga', 'faggot', 'fag', 'kike', 'chink', 'gook', 'spic', 'wetback', 'paki', 'raghead', 'towelhead',
  'tranny', 'shemale', 'retard', 'retarded', 'cunt', 'slut', 'whore', 'rape', 'raped', 'rapist', 'blowjob', 'handjob', 'kys',
];
const NEVER_PHRASES = ['kill yourself', 'kill urself', 'send nudes', 'send me nudes', 'dick pic', 'dick pics', 'suck my dick', 'suck my cock'];

/** Swearing. Fine between two people in a chat, not on a profile or a review. */
const NOT_IN_PUBLIC = [
  'fuck', 'fucked', 'fucker', 'fucking', 'fuckin', 'motherfucker', 'motherfucking', 'shit', 'shitty', 'bullshit', 'asshole',
  'bitch', 'bitches', 'dick', 'cock', 'pussy', 'porn',
];

/** Whole words only, so "spicy" and "cocktail" are fine. Repeated letters and an extra "s" still count. */
const matcher = (words: string[]) => new RegExp(`^(${words.map((w) => w.split('').join('+') + '+').join('|')})s*$`);
const never = matcher(NEVER);
const notInPublic = matcher(NOT_IN_PUBLIC);

const LOOKALIKES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

/** "Sh!t" → "shit". Accents go too. */
const plain = (word: string) =>
  word.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[013457@$!]/g, (c) => LOOKALIKES[c]);

/**
 * The first word that isn't allowed, as they typed it, or null if it's all fine.
 * `isPublic` is for anything other than a message between two people.
 */
export function findBadWord(texts: (string | null | undefined)[], isPublic: boolean): string | null {
  for (const text of texts) {
    // A "!" at the end of a word is punctuation, not a letter.
    const words = (text?.match(/[\p{L}\p{M}\p{N}@$!]+/gu) ?? []).map((w) => w.replace(/!+$/, '')).filter(Boolean);
    const plainWords = words.map(plain);
    const i = plainWords.findIndex((w) => never.test(w) || (isPublic && notInPublic.test(w)));
    if (i >= 0) return words[i];
    const all = ` ${plainWords.join(' ')} `;
    const phrase = NEVER_PHRASES.find((p) => all.includes(` ${p} `));
    if (phrase) return phrase;
  }
  return null;
}
