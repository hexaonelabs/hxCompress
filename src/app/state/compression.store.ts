import { DestroyRef, Injectable, InjectionToken, Signal, computed, inject, signal } from '@angular/core';
import { CompressorService } from '../core/compressor.service';
import { FILE_SYSTEM } from '../core/file-system.service';
import {
  extensionForMime,
  mimeTypeFromName,
  percentSaved,
  replaceExtension,
  resolveUniqueName,
  sanitizeFileName,
} from '../core/format.util';
import {
  BatchProgress,
  BatchSummary,
  CompressionSettings,
  CompressionResult,
  DEFAULT_SETTINGS,
  OutputFormat,
  EncoderSupport,
  ImageItem,
  PickedFile,
  PreviewState,
  RejectedFile,
} from '../core/models';

/** Debounce applied to preview regeneration after a settings change. */
export const PREVIEW_DEBOUNCE_MS = 300;

/** Storage used to remember settings and destination (US-10). `null` disables persistence. */
export interface PreferencesStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export const PREFERENCES_STORAGE = new InjectionToken<PreferencesStorage | null>(
  'PREFERENCES_STORAGE',
  { providedIn: 'root', factory: () => (typeof localStorage === 'undefined' ? null : localStorage) },
);

const PREFERENCES_KEY = 'hxcompress.preferences';
const OUTPUT_FORMATS: readonly OutputFormat[] = ['source', 'image/jpeg', 'image/png', 'image/webp'];

const EMPTY_PREVIEW: PreviewState = {
  status: 'idle',
  originalUrl: null,
  compressedUrl: null,
  originalSize: 0,
  compressedSize: 0,
  savedPercent: 0,
  noGain: false,
  fallback: null,
  error: null,
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizeQuality(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

function normalizeLimit(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : null;
}

function normalizeFormat(value: unknown, fallback: OutputFormat): OutputFormat {
  return OUTPUT_FORMATS.includes(value as OutputFormat) ? (value as OutputFormat) : fallback;
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Cannot read blob'));
    reader.readAsArrayBuffer(blob);
  });
}

/**
 * Signal store. Injects `FILE_SYSTEM` and `CompressorService`.
 * Behaviour (see spec/02-ard.md §2-3):
 *  - selecting an item previews immediately; settings changes preview after PREVIEW_DEBOUNCE_MS;
 *    results of superseded runs are discarded and their object URLs revoked;
 *  - compressAll runs sequentially, isolates per-file errors, resolves unique output names,
 *    writes original bytes with status `skipped` on no-gain.
 */
@Injectable({ providedIn: 'root' })
export class CompressionStore {
  private readonly fs = inject(FILE_SYSTEM);
  private readonly compressor = inject(CompressorService);
  private readonly storage = inject(PREFERENCES_STORAGE);

  readonly items = signal<ImageItem[]>([]);
  readonly selectedId = signal<string | null>(null);
  readonly settings = signal<CompressionSettings>({ ...DEFAULT_SETTINGS });
  readonly destination = signal<string | null>(null);
  readonly encoderSupport = signal<EncoderSupport | null>(null);
  readonly rejected = signal<RejectedFile[]>([]);
  readonly preview = signal<PreviewState>({ ...EMPTY_PREVIEW });
  readonly running = signal(false);

  private readonly batch = signal<BatchProgress>({ total: 0, completed: 0, currentId: null });
  private nextId = 0;
  private previewRun = 0;
  private previewTimer: ReturnType<typeof setTimeout> | null = null;

  readonly selectedItem: Signal<ImageItem | null> = computed(
    () => this.items().find((i) => i.id === this.selectedId()) ?? null,
  );
  readonly progress: Signal<BatchProgress> = computed(() => this.batch());
  readonly summary: Signal<BatchSummary> = computed(() => {
    const items = this.items();
    const written = items.filter((i) => i.status === 'done' || i.status === 'skipped');
    const totalBefore = written.reduce((sum, i) => sum + i.size, 0);
    const totalAfter = written.reduce((sum, i) => sum + (i.outputSize ?? i.size), 0);
    return {
      done: items.filter((i) => i.status === 'done').length,
      skipped: items.filter((i) => i.status === 'skipped').length,
      failed: items.filter((i) => i.status === 'error').length,
      totalBefore,
      totalAfter,
      savedBytes: totalBefore - totalAfter,
      savedPercent: percentSaved(totalBefore, totalAfter),
    };
  });
  /** True when not running, a destination is set and at least one item is pending or errored. */
  readonly canCompress: Signal<boolean> = computed(
    () =>
      !this.running() &&
      this.destination() !== null &&
      this.items().some((i) => i.status === 'pending' || i.status === 'error'),
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => this.dispose());
  }

  /** Restores preferences, probes encoder support and stores it in `encoderSupport`. */
  async init(): Promise<void> {
    this.restorePreferences();
    this.encoderSupport.set(await this.compressor.probeEncoderSupport());
  }

  /** Opens the native picker then calls `addFiles`. */
  async addImages(): Promise<void> {
    this.addFiles(await this.fs.pickImages());
  }

  /** Drag-drop entry point: describes paths then calls `addFiles`. */
  async addPaths(paths: string[]): Promise<void> {
    this.addFiles(await this.fs.describePaths(paths));
  }

  /** Adds supported, non-duplicate (by path) files as `pending`; others go to `rejected`. */
  addFiles(files: PickedFile[]): void {
    const known = new Set(this.items().map((i) => i.path));
    const added: ImageItem[] = [];
    const rejected: RejectedFile[] = [];
    for (const file of files) {
      const mimeType = mimeTypeFromName(file.name);
      if (mimeType === null) {
        rejected.push({
          name: file.name,
          reason: 'Unsupported file type (only JPEG, PNG and WebP are accepted)',
        });
      } else if (!known.has(file.path)) {
        known.add(file.path);
        added.push({
          id: `img-${++this.nextId}`,
          path: file.path,
          name: file.name,
          size: file.size,
          mimeType,
          status: 'pending',
        });
      }
    }
    this.rejected.set(rejected);
    if (added.length > 0) {
      this.items.update((items) => [...items, ...added]);
    }
  }

  /** Removes an item (ignored while it is compressing); revokes URLs / clears preview if selected. */
  remove(id: string): void {
    const item = this.items().find((i) => i.id === id);
    if (!item || item.status === 'compressing') {
      return;
    }
    this.items.update((items) => items.filter((i) => i.id !== id));
    if (this.selectedId() === id) {
      this.selectedId.set(null);
      this.clearPreview();
    }
  }

  select(id: string | null): void {
    const item = id === null ? null : (this.items().find((i) => i.id === id) ?? null);
    this.selectedId.set(item?.id ?? null);
    this.cancelTimer();
    if (item) {
      void this.runPreview(item);
    } else {
      this.clearPreview();
    }
  }

  /** Merges and normalises (quality clamped 0..1, max W/H positive integer or null); debounced preview. */
  updateSettings(patch: Partial<CompressionSettings>): void {
    const current = this.settings();
    this.settings.set({
      quality:
        patch.quality === undefined
          ? current.quality
          : normalizeQuality(patch.quality, current.quality),
      maxWidth: patch.maxWidth === undefined ? current.maxWidth : normalizeLimit(patch.maxWidth),
      maxHeight:
        patch.maxHeight === undefined ? current.maxHeight : normalizeLimit(patch.maxHeight),
      format: patch.format === undefined ? current.format : normalizeFormat(patch.format, current.format),
    });
    this.persistPreferences();
    this.schedulePreview();
  }

  /** Opens the folder picker and stores the destination (unchanged on cancel). */
  async chooseDestination(): Promise<void> {
    const folder = await this.fs.pickFolder();
    if (folder !== null) {
      this.destination.set(folder);
      this.persistPreferences();
    }
  }

  /** Processes pending and errored items sequentially. No-op unless `canCompress()`. */
  async compressAll(): Promise<void> {
    const destination = this.destination();
    if (!this.canCompress() || destination === null) {
      return;
    }
    const queue = this.items()
      .filter((i) => i.status === 'pending' || i.status === 'error')
      .map((i) => i.id);
    this.running.set(true);
    this.batch.set({ total: queue.length, completed: 0, currentId: null });
    try {
      for (const id of queue) {
        this.batch.update((b) => ({ ...b, currentId: id }));
        await this.processItem(id, destination);
        this.batch.update((b) => ({ ...b, completed: b.completed + 1 }));
      }
    } finally {
      this.batch.update((b) => ({ ...b, currentId: null }));
      this.running.set(false);
    }
  }

  /** Opens the destination folder through the file system layer. */
  async openDestination(): Promise<void> {
    const destination = this.destination();
    if (destination !== null) {
      await this.fs.openFolder(destination);
    }
  }

  /** Revokes all object URLs and cancels pending timers. */
  dispose(): void {
    this.cancelTimer();
    this.clearPreview();
  }

  // --- batch -------------------------------------------------------------

  private patchItem(id: string, patch: Partial<ImageItem>): void {
    this.items.update((items) => items.map((i) => (i.id === id ? { ...i, ...patch } : i)));
  }

  private async processItem(id: string, destination: string): Promise<void> {
    const item = this.items().find((i) => i.id === id);
    if (!item) {
      return;
    }
    this.patchItem(id, {
      status: 'compressing',
      error: undefined,
      outputName: undefined,
      outputSize: undefined,
      fallback: undefined,
    });
    try {
      const original = await this.fs.readFile(item.path);
      const file = new File([original as BlobPart], item.name, { type: item.mimeType });
      const result = await this.compressor.compress(file, this.settings());
      const safeName = sanitizeFileName(item.name);
      const bytes = result.noGain ? original : await blobBytes(result.blob);
      const wanted = result.noGain
        ? safeName
        : replaceExtension(safeName, extensionForMime(result.mimeType) ?? 'img');
      const name = await resolveUniqueName(wanted, async (candidate) =>
        this.fs.exists(await this.fs.joinPath(destination, candidate)),
      );
      await this.fs.writeFile(await this.fs.joinPath(destination, name), bytes);
      this.patchItem(id, {
        status: result.noGain ? 'skipped' : 'done',
        outputName: name,
        outputSize: bytes.byteLength,
        fallback: result.noGain ? undefined : (result.fallback ?? undefined),
      });
    } catch (error) {
      this.patchItem(id, { status: 'error', error: errorMessage(error) });
    }
  }

  // --- preview -----------------------------------------------------------

  private cancelTimer(): void {
    if (this.previewTimer !== null) {
      clearTimeout(this.previewTimer);
      this.previewTimer = null;
    }
  }

  private schedulePreview(): void {
    this.cancelTimer();
    if (this.selectedId() === null) {
      return;
    }
    this.previewTimer = setTimeout(() => {
      this.previewTimer = null;
      const item = this.selectedItem();
      if (item) {
        void this.runPreview(item);
      }
    }, PREVIEW_DEBOUNCE_MS);
  }

  private revokePreviewUrls(): void {
    const { originalUrl, compressedUrl } = this.preview();
    for (const url of [originalUrl, compressedUrl]) {
      if (url !== null) {
        URL.revokeObjectURL(url);
      }
    }
  }

  /** Invalidates in-flight runs, revokes URLs and resets the preview to idle. */
  private clearPreview(): void {
    this.previewRun++;
    this.revokePreviewUrls();
    this.preview.set({ ...EMPTY_PREVIEW });
  }

  private async runPreview(item: ImageItem): Promise<void> {
    const run = ++this.previewRun;
    this.revokePreviewUrls();
    this.preview.set({ ...EMPTY_PREVIEW, status: 'loading', originalSize: item.size });
    try {
      const bytes = await this.fs.readFile(item.path);
      const file = new File([bytes as BlobPart], item.name, { type: item.mimeType });
      const result: CompressionResult = await this.compressor.compress(file, this.settings());
      if (run !== this.previewRun) {
        return;
      }
      this.preview.set({
        status: 'ready',
        originalUrl: URL.createObjectURL(file),
        compressedUrl: URL.createObjectURL(result.blob),
        originalSize: item.size,
        compressedSize: result.size,
        savedPercent: percentSaved(item.size, result.size),
        noGain: result.noGain,
        fallback: result.fallback,
        error: null,
      });
    } catch (error) {
      if (run === this.previewRun) {
        this.preview.set({
          ...EMPTY_PREVIEW,
          status: 'error',
          originalSize: item.size,
          error: errorMessage(error),
        });
      }
    }
  }

  // --- persistence -------------------------------------------------------

  private restorePreferences(): void {
    try {
      const raw = this.storage?.getItem(PREFERENCES_KEY);
      if (!raw) {
        return;
      }
      const data: unknown = JSON.parse(raw);
      if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return;
      }
      const stored = data as Record<string, unknown>;
      const s = (stored['settings'] ?? {}) as Record<string, unknown>;
      this.settings.set({
        quality: normalizeQuality(s['quality'], DEFAULT_SETTINGS.quality),
        maxWidth: normalizeLimit(s['maxWidth']),
        maxHeight: normalizeLimit(s['maxHeight']),
        format: normalizeFormat(s['format'], DEFAULT_SETTINGS.format),
      });
      const destination = stored['destination'];
      this.destination.set(typeof destination === 'string' && destination ? destination : null);
    } catch {
      // Unreadable or invalid storage: keep defaults.
    }
  }

  private persistPreferences(): void {
    try {
      this.storage?.setItem(
        PREFERENCES_KEY,
        JSON.stringify({ settings: this.settings(), destination: this.destination() }),
      );
    } catch {
      // Storage unavailable or full: preferences are best-effort.
    }
  }
}
