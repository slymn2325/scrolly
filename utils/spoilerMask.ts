export const SPOILER_MASK = '[ ??? ]';

export interface SpoilerSegment {
  text: string;
  isSpoiler: boolean;
}

export interface SpoilerTarget {
  correctValue?: number | null;
  unit?: string | null;
  extraValues?: readonly number[];
  binaryOption?: string | null;
}

const WORD_CHAR_CLASS = '0-9A-Za-z\\u00C0-\\u024F\\u1E00-\\u1EFF_';
const BOUNDARY_LEFT = `(^|[^${WORD_CHAR_CLASS}.,/:-])`;
const BOUNDARY_RIGHT = `(?![${WORD_CHAR_CLASS}]|(?:[.,/:-]\\d))`;

const UNIT_ALIAS_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['%', 'yüzde', 'percent', 'percentage', 'pct'],
  ['km', 'kilometre', 'kilometer', 'kilometers', 'kilometrelik'],
  ['k', 'kelvin'],
  ['°c', 'c', 'santigrat', 'celsius', 'derece'],
  ['gün', 'day', 'days'],
  ['yıl', 'yılı', 'sene', 'year', 'years'],
  ['saat', 'hour', 'hours', 'hr', 'hrs'],
  ['dk', 'dakika', 'min', 'minute', 'minutes'],
  ['sn', 'saniye', 'sec', 'second', 'seconds'],
  ['m', 'metre', 'meter', 'meters', 'metrelik'],
  ['cm', 'santimetre', 'centimeter', 'centimeters', 'santimetrelik'],
  ['mm', 'milimetre', 'millimeter', 'millimeters'],
  ['kat', 'kez', 'defa', 'kere', 'time', 'times', 'x'],
  ['kişi', 'person', 'people', 'persons'],
  ['damla', 'drop', 'drops'],
  ['kalp', 'kalbi', 'heart', 'hearts'],
  ['pilot', 'pilots'],
  ['kg', 'kilogram', 'kilograms'],
  ['g', 'gram', 'grams'],
  ['ton', 'tons', 'tonne', 'tonnes'],
  ['bin', 'thousand'],
  ['milyon', 'million'],
  ['milyar', 'billion'],
];

const TRIVIAL_BINARY_OPTIONS = new Set([
  'evet',
  'hayır',
  'hayir',
  'doğru',
  'dogru',
  'yanlış',
  'yanlis',
  'yes',
  'no',
  'true',
  'false',
]);

function escapeRegexLiteral(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildGroupedIntegerVariants(absInt: number): string[] {
  const variants = new Set<string>([String(absInt)]);
  if (absInt >= 1000) {
    const en = absInt.toLocaleString('en-US'); // 30,000
    const tr = en.replace(/,/g, '.'); // 30.000
    const spaced = en.replace(/,/g, ' '); // 30 000
    variants.add(en);
    variants.add(tr);
    variants.add(spaced);
  }
  return Array.from(variants);
}

/**
 * Generates formatting variants for a number, handling `.` and `,` decimal
 * separators plus `.`, `,`, and space thousand groupings.
 */
function buildNumericCorePattern(value: number, allowTrailingDecimal: boolean): string {
  const abs = Math.abs(value);
  const signPrefix = value < 0 ? '-\\s*' : '';

  if (Number.isInteger(abs)) {
    const intCore = buildGroupedIntegerVariants(abs)
      .sort((a, b) => b.length - a.length)
      .map(escapeRegexLiteral)
      .join('|');
    const decimalSuffix = allowTrailingDecimal ? '(?:[.,]0{1,2}(?!\\d))?' : '';
    return `${signPrefix}(?:${intCore})${decimalSuffix}`;
  }

  // Normalize floating point precision artifacts (e.g. 3.8000000001)
  const raw = Number(abs.toPrecision(12)).toString();
  const [intPart, decPart] = raw.split('.');
  const intNum = Number(intPart);
  const intVariants = Number.isFinite(intNum)
    ? buildGroupedIntegerVariants(intNum)
    : [intPart];
  const intCore = intVariants
    .sort((a, b) => b.length - a.length)
    .map(escapeRegexLiteral)
    .join('|');
  const decCore = decPart ? `[.,]${escapeRegexLiteral(decPart)}0*` : '';
  return `${signPrefix}(?:${intCore})${decCore}`;
}

function resolveScaledCandidates(
  value: number,
  unit?: string | null
): Array<{ val: number; requireScaleWord?: string }> {
  const results: Array<{ val: number; requireScaleWord?: string }> = [{ val: value }];
  const lowerUnit = (unit || '').toLocaleLowerCase('tr-TR');
  if (!lowerUnit || !Number.isFinite(value) || value === 0) {
    return results;
  }

  const hasBin = /\b(bin|thousand)\b/i.test(lowerUnit) || /(?:^|\s)k(?:$|[\s/])/.test(lowerUnit);
  const hasMilyon = /\b(milyon|million|mn)\b/i.test(lowerUnit);
  const hasMilyar = /\b(milyar|billion|bn)\b/i.test(lowerUnit);

  // e.g. answer_val = 30 with unit = "bin km" -> match 30.000 / 30,000 / 30000
  if (hasBin && Math.abs(value) < 10_000) {
    const expanded = Math.round(value * 1_000 * 100) / 100;
    if (expanded >= 1000) results.push({ val: expanded });
  }
  if (hasMilyon && Math.abs(value) < 10_000) {
    const expanded = Math.round(value * 1_000_000 * 100) / 100;
    if (expanded >= 1000) results.push({ val: expanded });
  }
  if (hasMilyar && Math.abs(value) < 10_000) {
    const expanded = Math.round(value * 1_000_000_000 * 100) / 100;
    if (expanded >= 1000) results.push({ val: expanded });
  }

  // e.g. answer_val = 30000 with unit = "km" -> also match "30 bin", "30k", "30 thousand"
  if (Math.abs(value) >= 1_000 && Math.abs(value) < 1_000_000 && value % 1_000 === 0) {
    results.push({
      val: value / 1_000,
      requireScaleWord: '(?:\\s*(?:bin|thousand|k)(?![0-9A-Za-z]))',
    });
  }
  if (Math.abs(value) >= 1_000_000 && Math.abs(value) < 1_000_000_000 && value % 100_000 === 0) {
    results.push({
      val: value / 1_000_000,
      requireScaleWord: '(?:\\s*(?:milyon|million|mn)(?![0-9A-Za-z]))',
    });
  }
  if (Math.abs(value) >= 1_000_000_000 && value % 100_000_000 === 0) {
    results.push({
      val: value / 1_000_000_000,
      requireScaleWord: '(?:\\s*(?:milyar|billion|bn)(?![0-9A-Za-z]))',
    });
  }

  return results;
}

function getUnitTokens(unit?: string | null): string[] {
  const clean = unit?.trim();
  if (!clean) return [];
  const lower = clean.toLocaleLowerCase('tr-TR');
  const set = new Set<string>([clean]);
  for (const part of lower.split(/\s+/).filter(Boolean)) {
    set.add(part);
    for (const group of UNIT_ALIAS_GROUPS) {
      if (group.includes(part)) {
        for (const alias of group) set.add(alias);
      }
    }
  }
  return Array.from(set).sort((a, b) => b.length - a.length);
}

function buildCorePatterns(target: SpoilerTarget): string[] {
  const patterns: string[] = [];
  const rawValues: number[] = [];

  if (typeof target.correctValue === 'number' && Number.isFinite(target.correctValue)) {
    rawValues.push(target.correctValue);
  }
  if (Array.isArray(target.extraValues)) {
    for (const v of target.extraValues) {
      if (typeof v === 'number' && Number.isFinite(v) && !rawValues.includes(v)) {
        rawValues.push(v);
      }
    }
  }

  const unitStr = target.unit?.trim() || '';
  const unitTokens = getUnitTokens(unitStr);
  const isPercentUnit =
    unitStr === '%' || unitTokens.includes('%') || /\byüzde\b|\bpercent\b/i.test(unitStr);
  const isScaleUnit = /\b(bin|thousand|milyon|million|milyar|billion)\b/i.test(unitStr);
  const optionalScaleSuffix = isScaleUnit
    ? '(?:\\s+(?:bin|thousand|milyon|million|milyar|billion)(?![0-9A-Za-z]))?'
    : '';
  const bareRatioGuard = '(?!\\s+(?:in|out\\s+of)\\s+\\d)';

  const expandedList: Array<{ val: number; requireScaleWord?: string }> = [];
  const seenKey = new Set<string>();
  for (const v of rawValues) {
    for (const cand of resolveScaledCandidates(v, unitStr)) {
      const key = `${cand.val}|${cand.requireScaleWord ?? ''}`;
      if (!seenKey.has(key)) {
        seenKey.add(key);
        expandedList.push(cand);
      }
    }
  }

  // Process larger magnitudes / decimal forms first so `30.000` wins over `30`
  expandedList.sort((a, b) => Math.abs(b.val) - Math.abs(a.val));

  for (const cand of expandedList) {
    const numPattern = buildNumericCorePattern(cand.val, Number.isInteger(cand.val));
    if (cand.requireScaleWord) {
      patterns.push(`${numPattern}${cand.requireScaleWord}`);
      continue;
    }

    if (isPercentUnit) {
      // Mask "%30,1", "30,1%", "yüzde 30,1", or "30 percent"
      patterns.push(`(?:%|yüzde\\s+|percent\\s+)${numPattern}(?:\\s*%)?`);
      patterns.push(`${numPattern}\\s*(?:%|yüzde|percent|percentage)`);
      // Only match bare number when it is a decimal or >= 10
      if (!Number.isInteger(cand.val) || Math.abs(cand.val) >= 10) {
        patterns.push(`${numPattern}${bareRatioGuard}`);
      }
    } else {
      if (optionalScaleSuffix) {
        patterns.push(`${numPattern}${optionalScaleSuffix}${bareRatioGuard}`);
      }
      patterns.push(`${numPattern}${bareRatioGuard}`);
    }
  }

  if (target.binaryOption) {
    const opt = target.binaryOption.trim();
    const lowerOpt = opt.toLocaleLowerCase('tr-TR');
    const wordCount = opt.split(/\s+/).filter(Boolean).length;
    const isTrivial =
      TRIVIAL_BINARY_OPTIONS.has(lowerOpt) ||
      /^(evet|hayır|hayir|yes|no|true|false|doğru|yanlış)[,;:.!\s]/i.test(lowerOpt);
    if (opt.length >= 2 && opt.length <= 36 && wordCount <= 4 && !isTrivial) {
      patterns.push(escapeRegexLiteral(opt).replace(/\s+/g, '\\s+'));
    }
  }

  return patterns;
}

/**
 * Splits a headline or summary into plain and spoiler segments so callers can
 * render masked badges or smooth blur-to-clear reveal transitions without
 * modifying backend data.
 */
export function splitSpoilerSegments(
  text: string,
  target?: SpoilerTarget | null
): SpoilerSegment[] {
  if (!text) return [];
  if (!target) return [{ text, isSpoiler: false }];

  const cores = buildCorePatterns(target);
  if (cores.length === 0) return [{ text, isSpoiler: false }];

  const combinedPattern = `${BOUNDARY_LEFT}(${cores.join('|')})${BOUNDARY_RIGHT}`;
  const regex = new RegExp(combinedPattern, 'gi');

  const segments: SpoilerSegment[] = [];
  let cursor = 0;
  let matchedAny = false;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const lead = match[1] ?? '';
    const core = match[2] ?? '';
    if (!core) {
      if (regex.lastIndex === match.index) regex.lastIndex += 1;
      continue;
    }

    const coreStart = match.index + lead.length;
    const coreEnd = coreStart + core.length;

    if (coreStart > cursor) {
      segments.push({ text: text.slice(cursor, coreStart), isSpoiler: false });
    }
    segments.push({ text: core, isSpoiler: true });
    cursor = coreEnd;
    matchedAny = true;
  }

  if (!matchedAny) {
    return [{ text, isSpoiler: false }];
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), isSpoiler: false });
  }

  // Merge consecutive plain segments for clean rendering
  const merged: SpoilerSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && !prev.isSpoiler && !seg.isSpoiler) {
      prev.text += seg.text;
    } else {
      merged.push(seg);
    }
  }
  return merged;
}

/**
 * Plain-string masking helper (replaces spoiler segments with `[ ??? ]`).
 */
export function maskSpoilerText(
  text: string,
  target?: SpoilerTarget | null,
  replacement = SPOILER_MASK
): string {
  const segments = splitSpoilerSegments(text, target);
  if (segments.length === 0) return text;
  return segments.map((s) => (s.isSpoiler ? replacement : s.text)).join('');
}

/**
 * Extracts distinct numbers from a quiz option string so quiz card headlines
 * can also avoid leaking numeric answers before the user picks an option.
 */
export function extractNumericHintsFromText(text: string): number[] {
  if (!text) return [];
  const matches = text.match(/(?:-?\d{1,3}(?:[.,]\d{3})+|-?\d+(?:[.,]\d+)?)/g);
  if (!matches) return [];
  const out: number[] = [];
  for (const token of matches) {
    let normalized = token;
    if (/^\d{1,3}(?:\.\d{3})+$/.test(token)) {
      normalized = token.replace(/\./g, '');
    } else if (/^\d{1,3}(?:,\d{3})+$/.test(token)) {
      normalized = token.replace(/,/g, '');
    } else if (token.includes(',') && !token.includes('.')) {
      normalized = token.replace(',', '.');
    }
    const parsed = Number(normalized);
    if (Number.isFinite(parsed) && !out.includes(parsed)) {
      out.push(parsed);
    }
  }
  return out;
}
