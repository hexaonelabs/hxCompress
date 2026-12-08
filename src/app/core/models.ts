/** Output format chosen by the user. `source` keeps the input MIME type. */
export type OutputFormat = 'source' | 'image/jpeg' | 'image/png' | 'image/webp';

/** MIME types accepted as input and produced as output. */
export type ImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export type ItemStatus = 'pending' | 'compressing' | 'done' | 'skipped' | 'error';

export interface CompressionSettings {
  /** 0..1, step 0.05 in the UI. */
  quality: number;
  /** Positive integer in px, `null` = no limit. */
  maxWidth: number | null;
  /** Positive integer in px, `null` = no limit. */
  maxHeight: number | null;
  format: OutputFormat;
}

export const DEFAULT_SETTINGS: CompressionSettings = {
  quality: 0.8,
  maxWidth: null,
  maxHeight: null,
  format: 'source',
};

/** A file selected by the user, as returned by the file system layer. */
export interface PickedFile {
  path: string;
  name: string;
  size: number;
}

export interface ImageItem {
  id: string;
  path: string;
  name: string;
  size: number;
  mimeType: ImageMimeType;
  status: ItemStatus;
  /** Error message when status is `error`. */
  error?: string;
  /** Final file name written in the destination (done / skipped). */
  outputName?: string;
  /** Final size in bytes written (done / skipped). */
  outputSize?: number;
  /** Set when the written format differs from the requested one. */
  fallback?: FormatFallback;
}

/** Requested output type could not be produced by the WebView encoder. */
export interface FormatFallback {
  requested: string;
  actual: string;
}

export interface CompressionResult {
  blob: Blob;
  /** Real MIME type of `blob` (may differ from the requested one). */
  mimeType: string;
  size: number;
  /** True when `size >= original size`: the caller must keep the original bytes. */
  noGain: boolean;
  /** Non-null when `mimeType` differs from the requested type. */
  fallback: FormatFallback | null;
}

export interface EncoderSupport {
  jpeg: boolean;
  png: boolean;
  webp: boolean;
}

export interface RejectedFile {
  name: string;
  reason: string;
}

export type PreviewStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PreviewState {
  status: PreviewStatus;
  originalUrl: string | null;
  compressedUrl: string | null;
  originalSize: number;
  compressedSize: number;
  /** Rounded to 1 decimal, may be negative. */
  savedPercent: number;
  noGain: boolean;
  fallback: FormatFallback | null;
  error: string | null;
}

export interface BatchProgress {
  total: number;
  completed: number;
  /** Id of the item being processed, or null. */
  currentId: string | null;
}

export interface BatchSummary {
  done: number;
  skipped: number;
  failed: number;
  totalBefore: number;
  totalAfter: number;
  savedBytes: number;
  savedPercent: number;
}
