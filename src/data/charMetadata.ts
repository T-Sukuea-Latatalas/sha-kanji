import { KanjiEntry } from '../types/kanji';
import { getUnicodeHex } from '../utils/kanjiLogic';

export interface CharMetadata {
  char: string;
  radical: string;
  radicalName: string;
  radicalStrokes: number;
  strokes: number;
  fourCorner: string;
  unicode: string;
  isExact: boolean;
}

export const RADICAL_STROKES_MAP: Record<string, number> = {
  冖: 2,
  人: 2,
  八: 2,
  十: 2,
  力: 2,
  亠: 2,
  宀: 3,
  山: 3,
  川: 3,
  氵: 3,
  子: 3,
  口: 3,
  巾: 3,
  辶: 3,
  水: 4,
  木: 4,
  心: 4,
  文: 4,
  欠: 4,
  曰: 4,
  日: 4,
  止: 4,
  癶: 5,
  立: 5,
  矢: 5,
  石: 5,
  生: 5,
  糸: 6,
  言: 7,
  見: 7,
  貝: 7,
  足: 7,
  門: 8,
};

interface CharMetaSeed {
  radical: string;
  radicalName: string;
  strokes: number;
  fourCorner: string;
}

/**
 * Standard Japanese school / Kanjipedia metadata for all 46 built-in vocabulary kanji.
 * Stroke counts match the bundled AnimCJK/subAnimJ stroke order animations.
 */
export const CHAR_METADATA_MAP: Record<string, CharMetaSeed> = {
  写: { radical: '冖', radicalName: 'わかんむり', strokes: 5, fourCorner: '37127' },
  実: { radical: '宀', radicalName: 'うかんむり', strokes: 8, fourCorner: '30430' },
  永: { radical: '水', radicalName: 'みず', strokes: 5, fourCorner: '30232' },
  遠: { radical: '辶', radicalName: 'しんにょう', strokes: 13, fourCorner: '34303' },
  山: { radical: '山', radicalName: 'やま', strokes: 3, fourCorner: '22770' },
  川: { radical: '川', radicalName: 'かわ', strokes: 3, fourCorner: '22000' },
  登: { radical: '癶', radicalName: 'はつがしら', strokes: 12, fourCorner: '12108' },
  水: { radical: '水', radicalName: 'みず', strokes: 4, fourCorner: '12230' },
  源: { radical: '氵', radicalName: 'さんずい', strokes: 13, fourCorner: '31196' },
  核: { radical: '木', radicalName: 'きへん', strokes: 10, fourCorner: '40982' },
  心: { radical: '心', radicalName: 'こころ', strokes: 4, fourCorner: '33000' },
  宣: { radical: '宀', radicalName: 'うかんむり', strokes: 9, fourCorner: '30106' },
  言: { radical: '言', radicalName: 'ごんべん', strokes: 7, fourCorner: '00601' },
  意: { radical: '心', radicalName: 'こころ', strokes: 13, fourCorner: '00336' },
  欲: { radical: '欠', radicalName: 'あくび', strokes: 11, fourCorner: '87682' },
  思: { radical: '心', radicalName: 'こころ', strokes: 9, fourCorner: '60330' },
  索: { radical: '糸', radicalName: 'いと', strokes: 10, fourCorner: '40903' },
  文: { radical: '文', radicalName: 'ぶん', strokes: 4, fourCorner: '00400' },
  章: { radical: '立', radicalName: 'たつ', strokes: 11, fourCorner: '00406' },
  学: { radical: '子', radicalName: 'こ', strokes: 8, fourCorner: '90407' },
  問: { radical: '口', radicalName: 'くち', strokes: 11, fourCorner: '77601' },
  知: { radical: '矢', radicalName: 'や', strokes: 8, fourCorner: '86400' },
  恵: { radical: '心', radicalName: 'こころ', strokes: 10, fourCorner: '50336' },
  書: { radical: '曰', radicalName: 'ひらび', strokes: 10, fourCorner: '50601' },
  発: { radical: '癶', radicalName: 'はつがしら', strokes: 9, fourCorner: '12403' },
  見: { radical: '見', radicalName: 'みる', strokes: 7, fourCorner: '60210' },
  明: { radical: '日', radicalName: 'ひ', strokes: 8, fourCorner: '67020' },
  確: { radical: '石', radicalName: 'いしへん', strokes: 15, fourCorner: '14614' },
  人: { radical: '人', radicalName: 'ひと', strokes: 2, fourCorner: '80000' },
  格: { radical: '木', radicalName: 'きへん', strokes: 10, fourCorner: '47964' },
  日: { radical: '日', radicalName: 'ひ', strokes: 4, fourCorner: '60100' },
  常: { radical: '巾', radicalName: 'はば', strokes: 11, fourCorner: '90227' },
  本: { radical: '木', radicalName: 'き', strokes: 5, fourCorner: '50230' },
  質: { radical: '貝', radicalName: 'かい', strokes: 15, fourCorner: '72806' },
  道: { radical: '辶', radicalName: 'しんにょう', strokes: 12, fourCorner: '38306' },
  路: { radical: '足', radicalName: 'あしへん', strokes: 13, fourCorner: '67164' },
  公: { radical: '八', radicalName: 'はち', strokes: 4, fourCorner: '80732' },
  正: { radical: '止', radicalName: 'とめる', strokes: 5, fourCorner: '10101' },
  時: { radical: '日', radicalName: 'ひ', strokes: 10, fourCorner: '64041' },
  間: { radical: '門', radicalName: 'もんがまえ', strokes: 12, fourCorner: '77601' },
  交: { radical: '亠', radicalName: 'なべぶた', strokes: 6, fourCorner: '00408' },
  流: { radical: '氵', radicalName: 'さんずい', strokes: 10, fourCorner: '30113' },
  生: { radical: '生', radicalName: 'うまれる', strokes: 5, fourCorner: '25100' },
  活: { radical: '氵', radicalName: 'さんずい', strokes: 9, fourCorner: '32164' },
  協: { radical: '十', radicalName: 'じゅう', strokes: 8, fourCorner: '44027' },
  力: { radical: '力', radicalName: 'ちから', strokes: 2, fourCorner: '40027' },
};

/**
 * Resolve radical, stroke count, four-corner code, and Unicode for a single character.
 * Prefers the active entry when its primary `kanji` matches, then the built-in per-char table,
 * then any other matching catalog/sheet entry.
 */
export function resolveCharMetadata(
  ch: string,
  activeEntry: KanjiEntry,
  entries: KanjiEntry[]
): CharMetadata {
  const unicode = getUnicodeHex(ch);

  const hasMeta = (e: KanjiEntry) =>
    Boolean(e.radical.trim()) || e.strokes > 0 || Boolean(e.fourCorner.trim());

  if (activeEntry.kanji === ch && hasMeta(activeEntry)) {
    return {
      char: ch,
      radical: activeEntry.radical || '—',
      radicalName: activeEntry.radicalName,
      radicalStrokes: activeEntry.radicalStrokes || RADICAL_STROKES_MAP[activeEntry.radical] || 0,
      strokes: activeEntry.strokes,
      fourCorner: activeEntry.fourCorner,
      unicode,
      isExact: true,
    };
  }

  const builtIn = CHAR_METADATA_MAP[ch];
  if (builtIn) {
    return {
      char: ch,
      radical: builtIn.radical,
      radicalName: builtIn.radicalName,
      radicalStrokes: RADICAL_STROKES_MAP[builtIn.radical] ?? 0,
      strokes: builtIn.strokes,
      fourCorner: builtIn.fourCorner,
      unicode,
      isExact: true,
    };
  }

  const otherEntry = entries.find((e) => e.kanji === ch && hasMeta(e));
  if (otherEntry) {
    return {
      char: ch,
      radical: otherEntry.radical || '—',
      radicalName: otherEntry.radicalName,
      radicalStrokes: otherEntry.radicalStrokes || RADICAL_STROKES_MAP[otherEntry.radical] || 0,
      strokes: otherEntry.strokes,
      fourCorner: otherEntry.fourCorner,
      unicode,
      isExact: true,
    };
  }

  return {
    char: ch,
    radical: '—',
    radicalName: '',
    radicalStrokes: 0,
    strokes: 0,
    fourCorner: '',
    unicode,
    isExact: false,
  };
}
