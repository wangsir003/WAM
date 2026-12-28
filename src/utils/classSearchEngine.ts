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
  relativePath?: string;
  sourceRoot?: string;
  line?: number;
}

export const MatchType = {
  EXACT: 'exact',
  PREFIX: 'prefix',
  CAMEL_HUMPS: 'camel',
  CONTAINS: 'contains',
  SUBSEQUENCE: 'subsequence',
  WILDCARD: 'wildcard',
  PATH: 'path'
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

/** The optional line suffix is a navigation target, never part of the class name. */
export function parseClassQuery(text: string) {
  const trimmed = text.trim();
  const line = trimmed.match(/:(\d{1,8})$/);
  const query = line ? trimmed.slice(0, -line[0].length).trim() : trimmed;
  return { query, line: line ? Math.max(1, Number(line[1])) : undefined };
}

// Match '*' as an arbitrary span without compiling user input into a regular expression.
function matchWildcard(pattern: string, name: string): [number, number][] | null {
  const ranges: [number, number][] = [];
  const lower = name.toLowerCase();
  let cursor = 0;
  for (const fragment of pattern.toLowerCase().split('*')) {
    if (!fragment) continue;
    const at = lower.indexOf(fragment, cursor);
    if (at < 0) return null;
    cursor = at + fragment.length;
    ranges.push([at, cursor]);
  }
  return ranges;
}

function hasQualifier(qualifier: string, doc: ClassDocument, fileQuery: boolean) {
  const path = doc.filePath.replace(/\\/g, '/');
  const value = fileQuery ? path.slice(0, path.lastIndexOf('/') + 1).replace(/\//g, '.') : doc.packageName;
  if (!qualifier.includes('*')) return value.toLowerCase().includes(qualifier);
  return !!matchWildcard(qualifier, value);
}

export class ClassSearchEngine {
  private documents: ClassDocument[] = [];
  private scorer = new SearchScorer();

  buildIndex(classes: ClassDocument[]): void {
    this.documents = [...classes];
  }

  search(pattern: string, currentProjectPath?: string, limit: number = 50): SearchResult[] {
    const { query } = parseClassQuery(pattern);
    if (!query || limit <= 0) return [];

    // A query may be a qualified class, a pasted source path, or several name fragments.
    const extension = query.match(/\.(kt|java)$/i)?.[0].toLowerCase();
    const normalized = (extension ? query.slice(0, -extension.length) : query).replace(/[\\/]/g, '.');
    const splitAt = normalized.lastIndexOf('.');
    const qualifier = splitAt < 0 ? '' : normalized.slice(0, splitAt).toLowerCase();
    const name = normalized.slice(splitAt + 1).trim().replace(/\s+/g, '*');
    const wildcard = name.includes('*');
    const fileQuery = /[\\/]/.test(query);
    const results: SearchResult[] = [];
    for (const doc of this.documents) {
      if (extension && !doc.filePath.toLowerCase().endsWith(extension)) continue;
      if (qualifier && !hasQualifier(qualifier, doc, fileQuery)) continue;
      let result: SearchResult | null = null;
      if (wildcard || (!name && qualifier)) {
        const highlights = matchWildcard(name, doc.simpleName);
        if (highlights) {
          const prefix = highlights[0]?.[0] === 0;
          result = { ...doc, score: prefix ? 700 : 600, matchType: MatchType.WILDCARD, highlights };
        }
      } else if (name) {
        result = this.scorer.calculateScore(name, doc, currentProjectPath);
      }
      if (!result) {
        // A Kotlin file may declare several classes with names unrelated to the filename.
        const file = doc.filePath.split(/[\\/]/).pop()?.replace(/\.(java|kt)$/i, '');
        const sameFile = name && file?.toLowerCase() === name.toLowerCase();
        const inPackage = !extension && !wildcard && normalized.length > 2
          && doc.packageName.toLowerCase().includes(normalized.toLowerCase());
        if (sameFile || inPackage) {
          result = { ...doc, score: sameFile ? 500 : 100, matchType: MatchType.PATH, highlights: [] };
        }
      }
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
