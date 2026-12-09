/**
 * Browser-adapted safe JSON parser inspired by Ruflo's json-security.ts.
 * Strips prototype-pollution keys (__proto__, constructor, prototype) and enforces depth bounds.
 */

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeValue(value: unknown, depth: number, maxDepth: number): unknown {
  if (depth > maxDepth) {
    throw new Error('JSON structure exceeds maximum allowed nesting depth.');
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1, maxDepth));
  }
  const clean: Record<string, unknown> = Object.create(null);
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) {
      continue;
    }
    clean[key] = sanitizeValue(val, depth + 1, maxDepth);
  }
  return Object.assign({}, clean);
}

export function safeJsonParse<T = unknown>(raw: string, maxDepth = 20): T {
  const parsed: unknown = JSON.parse(raw);
  return sanitizeValue(parsed, 0, maxDepth) as T;
}
