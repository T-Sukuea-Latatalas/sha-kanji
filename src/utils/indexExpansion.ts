import { KanjiEntry } from '../types/kanji';
import { splitVocabWords, splitWordChars } from './kanjiLogic';

export interface ExpandedIndexItem {
  key: string;
  entry: KanjiEntry;
  word: string;
  wordIdx: number;
  wordCount: number;
  explicitReading: string;
  firstChar: string;
  allChars: string[];
  rawEntry: KanjiEntry;
}

/**
 * Split multi-word spreadsheet entries (e.g. "覆、絡") into separate cards strictly for the Index view.
 * Single-word entries remain one card. Each expanded card keeps a reference to its parent `rawEntry`
 * so opening it in PracticeView still shows the complete sentence and all target words.
 */
export function expandEntriesForIndex(entries: KanjiEntry[]): ExpandedIndexItem[] {
  const result: ExpandedIndexItem[] = [];

  for (const entry of entries) {
    const words = splitVocabWords(entry.word);
    const wordList = words.length > 0 ? words : [entry.word.trim()].filter(Boolean);
    const explicitParts = entry.reading
      .split(/[、,，/／・;；|\s\u3000]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    wordList.forEach((word, wordIdx) => {
      const allChars = splitWordChars(word);
      const firstChar = allChars[0] ?? entry.kanji;
      const explicitReading =
        wordList.length === 1
          ? entry.reading.trim()
          : explicitParts.length === wordList.length
            ? explicitParts[wordIdx]
            : '';

      result.push({
        key: wordList.length > 1 ? `${entry.id}__w${wordIdx}` : entry.id,
        entry: {
          ...entry,
          word,
          kanji: firstChar,
          reading: explicitReading,
          katakana: wordList.length === 1 ? entry.katakana : '',
        },
        word,
        wordIdx,
        wordCount: wordList.length,
        explicitReading,
        firstChar,
        allChars,
        rawEntry: entry,
      });
    });
  }

  return result;
}
