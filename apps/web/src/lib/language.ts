/** Human-readable name for a BCP 47 language tag ("hi" → "Hindi"), in the viewer's locale. */
export function languageName(code: string | null | undefined): string | null {
  if (!code) return null;
  try {
    const names = new Intl.DisplayNames(undefined, { type: 'language' });
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}
