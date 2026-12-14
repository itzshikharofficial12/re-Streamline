import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity';
import type { AutoModLevel } from '@streamline/types';

/**
 * AutoMod: flags messages for moderator review. Built on the `obscenity` English dataset,
 * which resolves leetspeak, look-alike characters, repeated letters and spacing tricks
 * ("sh1t", "f.u.c.k"), grouped into categories, plus our own hostility and spam rules.
 *
 *   level 1 (low)    identity-based hate, threats and encouragement of self-harm
 *   level 2 (medium) + explicit sexual language
 *   level 3 (high)   + profanity, mild sexual terms and spam patterns (caps, floods)
 */
const HATE = new Set([
  'abo',
  'abeed',
  'africoon',
  'arabush',
  'boonga',
  'chingchong',
  'chink',
  'dyke',
  'fag',
  'kike',
  'negro',
  'nigger',
  'retard',
  'spastic',
  'tranny'
]);
const MILD_SEXUAL = new Set(['sex', 'boob', 'tit', 'anal', 'anus', 'penis', 'vagina', 'orgasm']);
const PROFANITY = new Set([
  'arse',
  'ass',
  'bastard',
  'bitch',
  'bollocks',
  'cuck',
  'cunt',
  'dick',
  'fuck',
  'piss',
  'prick',
  'shit',
  'turd',
  'twat'
]);

const HOSTILITY = [
  /\bk+y+s+\b/i,
  /\bkill\s+(your\s*self|urself|yourselves)\b/i,
  /\b(go|should|hope\s+you|hope\s+u)\s+(die|d1e)\b/i,
  /\bneck\s+(your\s*self|urself)\b/i,
  /\b(i\s*(will|'ll|ll|am\s+going\s+to|'m\s+going\s+to|m\s+gonna|'m\s+gonna|am\s+gonna))\s+(kill|murder|shoot|stab|rape|find)\s+(you|u|ya)\b/i,
  /\byou\s+(deserve|need)\s+to\s+die\b/i
];

const dataset = englishDataset.build();
const matcher = new RegExpMatcher({ ...dataset, ...englishRecommendedTransformers });

function categoryOf(word: string): 'hate' | 'sexual' | 'mild' | 'profanity' {
  if (HATE.has(word)) return 'hate';
  if (PROFANITY.has(word)) return 'profanity';
  if (MILD_SEXUAL.has(word)) return 'mild';
  return 'sexual';
}

const MIN_LEVEL = { hate: 1, sexual: 2, mild: 3, profanity: 3 } as const;
const LABEL = {
  hate: 'Identity-based hate',
  sexual: 'Sexual content',
  mild: 'Sexual content',
  profanity: 'Profanity'
} as const;

/** Removes allowed terms so AutoMod does not flag them. */
function stripAllowed(text: string, allowed: string[]): string {
  let out = text;
  for (const term of allowed) {
    const re = termRegex(term);
    if (re) out = out.replace(new RegExp(re.source, 'giu'), ' ');
  }
  return out;
}

/** Returns the reason a message should be held for review, or null. */
export function autoModReason(
  body: string,
  level: AutoModLevel,
  allowed: string[] = []
): string | null {
  if (level <= 0) return null;
  const text = stripAllowed(body, allowed);
  if (HOSTILITY.some((re) => re.test(text))) return 'Threats or encouraging self-harm';
  let worst: keyof typeof LABEL | null = null;
  for (const m of matcher.getAllMatches(text)) {
    const word = englishDataset.getPayloadWithPhraseMetadata(m).phraseMetadata?.originalWord ?? '';
    const cat = categoryOf(word);
    if (MIN_LEVEL[cat] <= level && (!worst || MIN_LEVEL[cat] < MIN_LEVEL[worst])) worst = cat;
  }
  if (worst) return LABEL[worst];
  if (level >= 3) {
    const letters = text.replace(/[^\p{L}]/gu, '');
    const upper = letters.replace(/[^\p{Lu}]/gu, '').length;
    if (letters.length >= 16 && upper / letters.length > 0.8) return 'Excessive caps';
    if (/(.)\1{11,}/u.test(text)) return 'Repeated characters';
    if (/(\b\S+\b)(\s+\1\b){5,}/iu.test(text)) return 'Repeated words';
  }
  return null;
}

const regexCache = new Map<string, RegExp | null>();

/** A term as a whole-word, case-insensitive pattern; `*` matches any letters. */
export function termRegex(term: string): RegExp | null {
  if (regexCache.has(term)) return regexCache.get(term)!;
  const core = term
    .split('*')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
    .join('[\\p{L}\\p{N}]*');
  let re: RegExp | null = null;
  try {
    re = new RegExp(`(?<![\\p{L}\\p{N}])${core}(?![\\p{L}\\p{N}])`, 'iu');
  } catch {
    re = null;
  }
  if (regexCache.size > 5000) regexCache.clear();
  regexCache.set(term, re);
  return re;
}

/** Folds common look-alikes so "fr33 v-bucks" still matches "free v-bucks". */
function fold(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(
      /[0134578@$]/g,
      (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's' })[c] ?? c
    );
}

/** Returns the first blocked term the message contains, or null. */
export function blockedTermIn(body: string, terms: string[]): string | null {
  if (terms.length === 0) return null;
  const plain = body.normalize('NFKC');
  const folded = fold(body);
  for (const term of terms) {
    const re = termRegex(term);
    if (re && (re.test(plain) || re.test(folded))) return term;
  }
  return null;
}
