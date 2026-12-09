/**
 * Extracts a top-level JSON object from raw LLM output by stripping optional
 * markdown code fences, attempting direct parsing, and falling back to
 * outer-brace extraction.
 */
export function extractJsonObjectFromText(rawText: string): Record<string, unknown> | null {
  const input = String(rawText || '').trim();
  if (!input) return null;

  const stripped = input
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(stripped) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    // Fall back to outer-brace extraction for prose-wrapped JSON
  }

  const firstBrace = stripped.indexOf('{');
  const lastBrace = stripped.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(stripped.slice(firstBrace, lastBrace + 1)) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }

  return null;
}
