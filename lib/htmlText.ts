export const HTML_NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(
    /&(?:#x([0-9a-f]+)|#(\d+)|(amp|quot|apos|lt|gt|nbsp));/gi,
    (match, hex, dec, named) => {
      if (hex) {
        const code = Number.parseInt(hex, 16);
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (dec) {
        const code = Number.parseInt(dec, 10);
        return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
      }
      if (named) {
        return HTML_NAMED_ENTITIES[named.toLowerCase()] ?? match;
      }
      return match;
    }
  );
}

const RAW_SKIP_TAGS = new Set(['script', 'style', 'noscript']);
const CONTAINER_SKIP_TAGS = new Set(['svg', 'nav', 'footer', 'template', 'iframe']);

function findClosingCommentEnd(html: string, startIndex: number): number {
  const closeIdx = html.indexOf('-->', startIndex + 4);
  return closeIdx === -1 ? html.length : closeIdx + 3;
}

/**
 * Parses from `<` to its matching `>`, respecting single/double quoted
 * attribute values. If an unquoted `<` appears inside the tag header
 * (e.g. `<scr<script>`), returns `restartedAt` so the caller can re-parse
 * from the inner `<`.
 */
function scanTagBounds(
  html: string,
  openIndex: number
): { endIndex: number; restartedAt: number | null } {
  let quote: '"' | "'" | null = null;
  const len = html.length;
  for (let i = openIndex + 1; i < len; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '<') {
      return { endIndex: i, restartedAt: i };
    } else if (ch === '>') {
      return { endIndex: i + 1, restartedAt: null };
    }
  }
  return { endIndex: len, restartedAt: null };
}

function parseTagMeta(rawTagInner: string): {
  isClosing: boolean;
  isSelfClosing: boolean;
  name: string;
} {
  let trimmed = rawTagInner.trim();
  const isClosing = trimmed.startsWith('/');
  if (isClosing) {
    trimmed = trimmed.slice(1).trimStart();
  }
  const isSelfClosing = !isClosing && trimmed.endsWith('/');
  let nameEnd = 0;
  while (nameEnd < trimmed.length) {
    const code = trimmed.charCodeAt(nameEnd);
    const isNameChar =
      (code >= 97 && code <= 122) ||
      (code >= 65 && code <= 90) ||
      (code >= 48 && code <= 57) ||
      code === 45 ||
      code === 95 ||
      code === 58;
    if (!isNameChar) break;
    nameEnd += 1;
  }
  return {
    isClosing,
    isSelfClosing,
    name: trimmed.slice(0, nameEnd).toLowerCase(),
  };
}

/**
 * State-machine HTML-to-plain-text extractor that replaces fragile regex tag
 * stripping (`js/bad-tag-filter` / ReDoS) with a deterministic O(n) scan.
 */
export function extractPlainTextFromHtml(rawHtml: string): {
  rawTitle: string;
  plainText: string;
} {
  const html = String(rawHtml || '');
  const len = html.length;
  const plainChunks: string[] = [];
  const titleChunks: string[] = [];
  const skipStack: string[] = [];
  let rawSkipTag: string | null = null;
  let inTitle = false;
  let capturedTitle = false;
  let lastPlainChar = '';

  const pushPlain = (text: string) => {
    if (!text) return;
    plainChunks.push(text);
    lastPlainChar = text[text.length - 1];
  };

  const pushSpaceBoundary = () => {
    if (lastPlainChar && !/\s/.test(lastPlainChar)) {
      pushPlain(' ');
    }
  };

  let i = 0;
  while (i < len) {
    if (rawSkipTag) {
      const nextClose = html.indexOf('</', i);
      if (nextClose === -1) break;
      const bounds = scanTagBounds(html, nextClose);
      if (bounds.restartedAt !== null) {
        i = bounds.restartedAt;
        continue;
      }
      const meta = parseTagMeta(html.slice(nextClose + 1, Math.max(nextClose + 1, bounds.endIndex - 1)));
      if (meta.isClosing && meta.name === rawSkipTag) {
        rawSkipTag = null;
        pushSpaceBoundary();
      }
      i = bounds.endIndex;
      continue;
    }

    const lt = html.indexOf('<', i);
    const textSlice = lt === -1 ? html.slice(i) : html.slice(i, lt);
    if (textSlice && skipStack.length === 0) {
      pushPlain(textSlice);
      if (inTitle) {
        titleChunks.push(textSlice);
      }
    }
    if (lt === -1) break;

    if (html.startsWith('<!--', lt)) {
      i = findClosingCommentEnd(html, lt);
      pushSpaceBoundary();
      continue;
    }

    const bounds = scanTagBounds(html, lt);
    if (bounds.restartedAt !== null) {
      i = bounds.restartedAt;
      continue;
    }

    const hasClosingBracket = bounds.endIndex <= len && html[bounds.endIndex - 1] === '>';
    const rawInner = html.slice(lt + 1, hasClosingBracket ? bounds.endIndex - 1 : bounds.endIndex);
    const trimmedInner = rawInner.trim();

    // Skip doctype/processing declarations cleanly
    if (trimmedInner.startsWith('!') || trimmedInner.startsWith('?')) {
      i = bounds.endIndex;
      continue;
    }

    const meta = parseTagMeta(rawInner);
    if (!meta.name) {
      if (skipStack.length === 0) {
        pushPlain('<');
      }
      i = lt + 1;
      continue;
    }

    if (meta.isClosing) {
      if (meta.name === 'title' && inTitle) {
        inTitle = false;
        capturedTitle = true;
      }
      if (CONTAINER_SKIP_TAGS.has(meta.name)) {
        const stackIdx = skipStack.lastIndexOf(meta.name);
        if (stackIdx !== -1) {
          skipStack.splice(stackIdx);
        }
      }
      pushSpaceBoundary();
    } else if (!meta.isSelfClosing) {
      if (RAW_SKIP_TAGS.has(meta.name)) {
        rawSkipTag = meta.name;
      } else if (CONTAINER_SKIP_TAGS.has(meta.name)) {
        skipStack.push(meta.name);
      } else if (meta.name === 'title' && !capturedTitle && skipStack.length === 0) {
        inTitle = true;
      }
      pushSpaceBoundary();
    } else {
      pushSpaceBoundary();
    }

    i = bounds.endIndex;
  }

  return {
    rawTitle: titleChunks.join('').replace(/\s+/g, ' ').trim(),
    plainText: plainChunks.join(''),
  };
}
