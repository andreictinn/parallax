/**
 * OWASP LLM05 External URL Sanitizer.
 *
 * Strictly allowlists `https://` URLs with valid hostnames to block
 * `javascript:`, `data:`, `vbscript:`, `file:`, or insecure schemes.
 */

export function sanitizeExternalUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) return null;

  // Reject relative paths so `new URL(trimmed, base)` is never needed or abused
  if (!trimmed.toLowerCase().startsWith('https://')) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || parsed.hostname.length < 3) return null;
    if (!parsed.hostname.includes('.')) return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
