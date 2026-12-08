import { ImageMimeType } from './models';

export const SUPPORTED_MIME_TYPES: readonly ImageMimeType[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

const MIME_BY_EXTENSION: Record<string, ImageMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const UNITS = ['B', 'KB', 'MB', 'GB'];

/** "1.5 MB", base 1024, units B/KB/MB/GB; invalid or negative input gives "0 B". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  let unit = 0;
  let value = bytes;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  if (unit === 0) {
    return `${Math.round(value)} B`;
  }
  return `${value.toFixed(1)} ${UNITS[unit]}`;
}

/** (before - after) / before * 100 rounded to 1 decimal; 0 when before <= 0. May be negative. */
export function percentSaved(before: number, after: number): number {
  if (!(before > 0)) {
    return 0;
  }
  const value = Math.round(((before - after) / before) * 1000) / 10;
  return value === 0 ? 0 : value;
}

function splitName(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) {
    return { base: name, ext: '' };
  }
  return { base: name.slice(0, dot), ext: name.slice(dot) };
}

/** Maps .jpg/.jpeg/.png/.webp (case-insensitive) to a MIME type, else null. */
export function mimeTypeFromName(name: string): ImageMimeType | null {
  const { ext } = splitName(name);
  return MIME_BY_EXTENSION[ext.slice(1).toLowerCase()] ?? null;
}

/** image/jpeg -> "jpg", image/png -> "png", image/webp -> "webp", else null. */
export function extensionForMime(mime: string): string | null {
  return EXTENSION_BY_MIME[mime] ?? null;
}

/** Strips path separators, control and reserved characters; never returns an empty string. */
export function sanitizeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\u0000-\u001f<>:"|?*/\\]/g, '_').trim();
  return /^[_.\s]*$/.test(cleaned) ? 'image' : cleaned;
}

/** Replaces (or appends) the extension of a file name. `ext` has no leading dot. */
export function replaceExtension(name: string, ext: string): string {
  return `${splitName(name).base}.${ext}`;
}

/** "photo.jpg", 1 -> "photo (1).jpg". */
export function withSuffix(name: string, n: number): string {
  const { base, ext } = splitName(name);
  return `${base} (${n})${ext}`;
}

/**
 * Returns `name` if `exists(name)` is false, else the first free "name (n).ext" with n >= 1.
 * Pure: the only I/O is the injected async predicate.
 */
export async function resolveUniqueName(
  name: string,
  exists: (candidate: string) => Promise<boolean>,
): Promise<string> {
  let candidate = name;
  for (let n = 1; await exists(candidate); n++) {
    candidate = withSuffix(name, n);
  }
  return candidate;
}
