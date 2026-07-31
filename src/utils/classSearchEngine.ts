/**
 * Class-name search with IDEA-style smart-case matching.
 *
 * Uppercase abbreviations are intentionally strict: `RA` only matches camel
 * humps that start at the first word of the class name. Lowercase queries keep
 * the broader prefix/contains/subsequence behaviour users expect from search.
 */

export interface ClassDocument {
  fullName: string;
  simpleName: string;
  packageName: string;
  filePath: string;
  projectPath?: string;
}

export const MatchType = {
  EXACT: 'exact',
  PREFIX: 'prefix',
  CAMEL_HUMPS: 'camel',
  CONTAINS: 'contains',
  SUBSEQUENCE: 'subsequence'
} as const;

export type MatchTypeValue = typeof MatchType[keyof typeof MatchType];

export interface SearchResult extends ClassDocument {
  score: number;
  matchType: MatchTypeValue;
  highlights: [number, number][];
}

interface CamelMatch {
  positions: number[];
  skippedHumps: number;
  isExactAbbreviation: boolean;
}

function isLetter(char: string): boolean {
  return char.toLowerCase() !== char.toUpperCase();
}

function isUppercaseLetter(char: string): boolean {
  return isLetter(char) && char === char.toUpperCase();
}

function isLowercaseLetter(char: string): boolean {
  return isLetter(char) && char === char.toLowerCase();
}

function isSeparator(char: string): boolean {
  return char === '_' || char === '-' || char === ' ' || char === '.' || char === '$';
}

function charactersMatch(patternChar: string, textChar: string): boolean {
  return isUppercaseLetter(patternChar)
    ? patternChar === textChar
    : patternChar.toLowerCase() === textChar.toLowerCase();
}

function matchesPatternAt(pattern: string, text: string, startIndex: number): boolean {
  if (startIndex < 0 || startIndex + pattern.length > text.length) return false;

  for (let index = 0; index < pattern.length; index++) {
    if (!charactersMatch(pattern[index], text[startIndex + index])) return false;
  }

  return true;
}

function findContiguousPattern(pattern: string, text: string): number {
  for (let startIndex = 0; startIndex <= text.length - pattern.length; startIndex++) {
    if (matchesPatternAt(pattern, text, startIndex)) return startIndex;
  }

  return -1;
}

/** Return the indexes of camel-case and separator-delimited word starts. */
function getWordStarts(text: string): number[] {
  const starts: number[] = [];

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (!isLetter(char) && !/\d/.test(char)) continue;

    if (index === 0 || isSeparator(text[index - 1])) {
      starts.push(index);
      continue;
    }

    if (!isUppercaseLetter(char)) continue;

    const previous = text[index - 1];
    const next = text[index + 1] || '';
    const followsLowercaseOrDigit = isLowercaseLetter(previous) || /\d/.test(previous);
    const startsAfterAcronym = isUppercaseLetter(previous) && isLowercaseLetter(next);

    if (followsLowercaseOrDigit || startsAfterAcronym) {
      starts.push(index);
    }
  }

  return starts;
}

function isUppercaseAbbreviation(pattern: string): boolean {
  return pattern.length >= 2 && [...pattern].every(isUppercaseLetter);
}

/** Include every capital in acronym runs, e.g. HTTPClient -> H,T,T,P,C. */
function getAbbreviationHumps(text: string): number[] {
  const wordStartSet = new Set(getWordStarts(text));
  const humps: number[] = [];

  for (let index = 0; index < text.length; index++) {
    if (wordStartSet.has(index) || isUppercaseLetter(text[index])) {
      humps.push(index);
    }
  }

  return humps;
}

function matchCamelAbbreviation(pattern: string, text: string): CamelMatch | null {
  const humps = getAbbreviationHumps(text);
  if (humps.length === 0) return null;

  // Smart-case abbreviations are anchored. This prevents RA from matching the
  // inner R/A humps of WebRtcAudioPusher while still matching Robot*Activity.
  if (!charactersMatch(pattern[0], text[humps[0]])) {
    return null;
  }

  const positions = [humps[0]];
  let previousHump = 0;
  let skippedHumps = 0;

  for (let patternIndex = 1; patternIndex < pattern.length; patternIndex++) {
    let matchedHump = -1;

    for (let humpIndex = previousHump + 1; humpIndex < humps.length; humpIndex++) {
      const textIndex = humps[humpIndex];
      if (charactersMatch(pattern[patternIndex], text[textIndex])) {
        matchedHump = humpIndex;
        positions.push(textIndex);
        break;
      }
    }

    if (matchedHump === -1) return null;

    skippedHumps += matchedHump - previousHump - 1;
    previousHump = matchedHump;
  }

  return {
    positions,
    skippedHumps,
    isExactAbbreviation: pattern.length === humps.length && skippedHumps === 0
  };
}

/** Match queries such as `RobotA` or `RoA` across camel humps. */
function matchMixedCamelPattern(pattern: string, text: string): number[] | null {
  if (![...pattern].some(isUppercaseLetter)) return null;

  const wordStarts = getWordStarts(text);
  const wordStartSet = new Set(wordStarts);
  const positions: number[] = [];
  let cursor = 0;

  for (let patternIndex = 0; patternIndex < pattern.length; patternIndex++) {
    const patternChar = pattern[patternIndex];

    if (isUppercaseLetter(patternChar)) {
      let textIndex = -1;
      for (const wordStart of wordStarts) {
        if (wordStart < cursor) continue;
        if (charactersMatch(patternChar, text[wordStart])) {
          textIndex = wordStart;
          break;
        }
      }

      if (textIndex === -1) return null;
      if (positions.length === 0 && textIndex !== wordStarts[0]) return null;

      positions.push(textIndex);
      cursor = textIndex + 1;
      continue;
    }

    if (cursor >= text.length || wordStartSet.has(cursor)) return null;
    if (text[cursor].toLowerCase() !== patternChar.toLowerCase()) return null;

    positions.push(cursor);
    cursor++;
  }

  return positions;
}

function matchSubsequence(pattern: string, text: string): number[] | null {
  const positions: number[] = [];
  let patternIndex = 0;

  for (let textIndex = 0; textIndex < text.length && patternIndex < pattern.length; textIndex++) {
    if (charactersMatch(pattern[patternIndex], text[textIndex])) {
      positions.push(textIndex);
      patternIndex++;
    }
  }

  return patternIndex === pattern.length ? positions : null;
}

function positionsToHighlights(positions: number[]): [number, number][] {
  if (positions.length === 0) return [];

  const highlights: [number, number][] = [];
  let start = positions[0];
  let end = start + 1;

  for (let index = 1; index < positions.length; index++) {
    if (positions[index] === end) {
      end++;
    } else {
      highlights.push([start, end]);
      start = positions[index];
      end = start + 1;
    }
  }

  highlights.push([start, end]);
  return highlights;
}

class SearchScorer {
  calculateScore(pattern: string, doc: ClassDocument, currentProjectPath?: string): SearchResult | null {
    const name = doc.simpleName;
    let score: number;
    let matchType: MatchTypeValue;
    let highlights: [number, number][];

    if (name.length === pattern.length && matchesPatternAt(pattern, name, 0)) {
      score = name === pattern ? 1100 : 1050;
      matchType = MatchType.EXACT;
      highlights = [[0, name.length]];
    } else if (isUppercaseAbbreviation(pattern)) {
      // Do not fall through to case-insensitive prefix or fuzzy matching. In
      // smart-case mode every uppercase character must hit a camel hump.
      const camelMatch = matchCamelAbbreviation(pattern, name);
      if (!camelMatch) return null;

      score = 820 - camelMatch.skippedHumps * 25;
      if (camelMatch.isExactAbbreviation) score += 80;
      matchType = MatchType.CAMEL_HUMPS;
      highlights = positionsToHighlights(camelMatch.positions);
    } else if (matchesPatternAt(pattern, name, 0)) {
      score = 900 - Math.min(80, name.length - pattern.length);
      matchType = MatchType.PREFIX;
      highlights = [[0, pattern.length]];
    } else {
      const mixedCamelPositions = matchMixedCamelPattern(pattern, name);
      if (mixedCamelPositions) {
        const span = mixedCamelPositions[mixedCamelPositions.length - 1] - mixedCamelPositions[0] + 1;
        score = 760 - Math.min(120, span - pattern.length);
        matchType = MatchType.CAMEL_HUMPS;
        highlights = positionsToHighlights(mixedCamelPositions);
      } else {
        const containsAt = findContiguousPattern(pattern, name);
        if (containsAt !== -1) {
          const isBoundary = getWordStarts(name).includes(containsAt);
          score = (isBoundary ? 650 : 540) - Math.min(100, containsAt);
          matchType = MatchType.CONTAINS;
          highlights = [[containsAt, containsAt + pattern.length]];
        } else {
          // Two-character subsequences are too permissive for class lists. A
          // longer query must also start at a word boundary and remain dense.
          if (pattern.length < 3) return null;

          const subsequencePositions = matchSubsequence(pattern, name);
          if (!subsequencePositions) return null;

          const wordStarts = getWordStarts(name);
          const span = subsequencePositions[subsequencePositions.length - 1] - subsequencePositions[0] + 1;
          const density = pattern.length / span;
          if (!wordStarts.includes(subsequencePositions[0]) || density < 0.5) return null;

          score = 300 + density * 100;
          matchType = MatchType.SUBSEQUENCE;
          highlights = positionsToHighlights(subsequencePositions);
        }
      }
    }

    score += Math.max(0, 25 - name.length / 2);
    if (currentProjectPath && doc.projectPath === currentProjectPath) score += 40;

    return { ...doc, score, matchType, highlights };
  }
}

export class ClassSearchEngine {
  private documents: ClassDocument[] = [];
  private scorer = new SearchScorer();

  buildIndex(classes: ClassDocument[]): void {
    this.documents = [...classes];
  }

  search(pattern: string, currentProjectPath?: string, limit: number = 50): SearchResult[] {
    const normalizedPattern = pattern.trim();
    if (!normalizedPattern || limit <= 0) return [];

    const results: SearchResult[] = [];
    for (const doc of this.documents) {
      const result = this.scorer.calculateScore(normalizedPattern, doc, currentProjectPath);
      if (result) results.push(result);
    }

    results.sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score;
      if (left.simpleName.length !== right.simpleName.length) {
        return left.simpleName.length - right.simpleName.length;
      }
      return left.simpleName.localeCompare(right.simpleName);
    });

    return results.slice(0, limit);
  }

  getDocumentCount(): number {
    return this.documents.length;
  }
}
