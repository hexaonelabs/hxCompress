import { TestBed } from '@angular/core/testing';
import { CompressorService } from '../core/compressor.service';
import { FILE_SYSTEM, FileSystem } from '../core/file-system.service';
import { percentSaved } from '../core/format.util';
import {
  CompressionResult,
  CompressionSettings,
  DEFAULT_SETTINGS,
  EncoderSupport,
  PickedFile,
} from '../core/models';
import {
  CompressionStore,
  PREFERENCES_STORAGE,
  PREVIEW_DEBOUNCE_MS,
  PreferencesStorage,
} from './compression.store';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets pending promise chains and zero-delay timers run under fake timers. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

async function advance(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await flush();
}

function resultOf(
  size: number,
  mimeType: string,
  patch: Partial<CompressionResult> = {},
  fill = 1,
): CompressionResult {
  return {
    blob: new Blob([new Uint8Array(size).fill(fill)], { type: mimeType }),
    mimeType,
    size,
    noGain: false,
    fallback: null,
    ...patch,
  };
}

function bytesOf(data: Uint8Array): number[] {
  return Array.from(data);
}

type CompressFn = (file: File, settings: CompressionSettings) => Promise<CompressionResult>;

class FakeFileSystem implements FileSystem {
  /** Bytes served by readFile, keyed by path. */
  readonly sources = new Map<string, Uint8Array>();
  /** Paths that exist in the destination. */
  readonly existing = new Set<string>();
  /** Every write, in order. */
  readonly writes: { path: string; bytes: Uint8Array }[] = [];

  readonly pickImages = vi.fn<() => Promise<PickedFile[]>>(() => Promise.resolve([]));
  readonly describePaths = vi.fn<(paths: string[]) => Promise<PickedFile[]>>(() =>
    Promise.resolve([]),
  );
  readonly pickFolder = vi.fn<() => Promise<string | null>>(() => Promise.resolve('/out'));
  readonly readFile = vi.fn((path: string): Promise<Uint8Array> => {
    const data = this.sources.get(path);
    return data ? Promise.resolve(data) : Promise.reject(new Error(`ENOENT ${path}`));
  });
  readonly writeFile = vi.fn((path: string, bytes: Uint8Array): Promise<void> => {
    this.writes.push({ path, bytes });
    this.existing.add(path);
    return Promise.resolve();
  });
  readonly exists = vi.fn((path: string): Promise<boolean> =>
    Promise.resolve(this.existing.has(path)),
  );
  readonly joinPath = vi.fn((dir: string, name: string): Promise<string> =>
    Promise.resolve(`${dir}/${name}`),
  );
  readonly openFolder = vi.fn((_path: string): Promise<void> => Promise.resolve());

  /** Registers a source file (filled with 7s) and returns its PickedFile descriptor. */
  file(name: string, size: number, dir = '/in'): PickedFile {
    const path = `${dir}/${name}`;
    this.sources.set(path, new Uint8Array(size).fill(7));
    return { path, name, size };
  }
}

class FakeStorage implements PreferencesStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

const SUPPORT: EncoderSupport = { jpeg: true, png: true, webp: false };

// ---------------------------------------------------------------------------
// Object URL tracking (jsdom has neither createObjectURL nor revokeObjectURL)
// ---------------------------------------------------------------------------

const created: string[] = [];
const revoked: string[] = [];
let urlCounter = 0;
const realCreate = (URL as unknown as Record<string, unknown>)['createObjectURL'];
const realRevoke = (URL as unknown as Record<string, unknown>)['revokeObjectURL'];

/** URLs created and not yet revoked. */
function liveUrls(): string[] {
  return created.filter((u) => !revoked.includes(u));
}

function expectNoUrlLeak(store: CompressionStore): void {
  const p = store.preview();
  const expected = [p.originalUrl, p.compressedUrl].filter((u): u is string => u !== null);
  expect(liveUrls().sort()).toEqual(expected.sort());
}

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

interface Harness {
  store: CompressionStore;
  fs: FakeFileSystem;
  compress: ReturnType<typeof vi.fn<CompressFn>>;
  probe: ReturnType<typeof vi.fn<() => Promise<EncoderSupport>>>;
  storage: FakeStorage | null;
}

interface SetupOptions {
  fs?: FakeFileSystem;
  storage?: PreferencesStorage | null;
  compress?: CompressFn;
}

/** Default fake compressor: halves the size and keeps the input type. */
const halve: CompressFn = (file) => {
  const size = Math.floor(file.size / 2);
  return Promise.resolve(resultOf(size, file.type, {}, 1));
};

function setup(options: SetupOptions = {}): Harness {
  const fs = options.fs ?? new FakeFileSystem();
  const compress = vi.fn<CompressFn>(options.compress ?? halve);
  const probe = vi.fn(() => Promise.resolve(SUPPORT));
  const storage = options.storage === undefined ? new FakeStorage() : options.storage;
  TestBed.configureTestingModule({
    providers: [
      { provide: FILE_SYSTEM, useValue: fs },
      { provide: CompressorService, useValue: { compress, probeEncoderSupport: probe } },
      { provide: PREFERENCES_STORAGE, useValue: storage },
    ],
  });
  const store = TestBed.inject(CompressionStore);
  return { store, fs, compress, probe, storage: storage as FakeStorage | null };
}

/** Adds files to the store and returns their ids in order. */
function addAll(h: Harness, files: PickedFile[]): string[] {
  h.store.addFiles(files);
  return h.store.items().map((i) => i.id);
}

// ---------------------------------------------------------------------------

describe('CompressionStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    created.length = 0;
    revoked.length = 0;
    urlCounter = 0;
    Object.assign(URL, {
      createObjectURL: vi.fn(() => {
        const url = `blob:test/${++urlCounter}`;
        created.push(url);
        return url;
      }),
      revokeObjectURL: vi.fn((url: string) => {
        revoked.push(url);
      }),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.assign(URL, { createObjectURL: realCreate, revokeObjectURL: realRevoke });
    if (realCreate === undefined) {
      delete (URL as unknown as Record<string, unknown>)['createObjectURL'];
    }
    if (realRevoke === undefined) {
      delete (URL as unknown as Record<string, unknown>)['revokeObjectURL'];
    }
  });

  describe('initial state', () => {
    it('starts empty with default settings', () => {
      const { store } = setup();
      expect(store.items()).toEqual([]);
      expect(store.selectedId()).toBeNull();
      expect(store.selectedItem()).toBeNull();
      expect(store.settings()).toEqual(DEFAULT_SETTINGS);
      expect(store.destination()).toBeNull();
      expect(store.encoderSupport()).toBeNull();
      expect(store.rejected()).toEqual([]);
      expect(store.preview().status).toBe('idle');
      expect(store.running()).toBe(false);
      expect(store.canCompress()).toBe(false);
    });

    it('has an empty summary and progress', () => {
      const { store } = setup();
      expect(store.summary()).toEqual({
        done: 0,
        skipped: 0,
        failed: 0,
        totalBefore: 0,
        totalAfter: 0,
        savedBytes: 0,
        savedPercent: 0,
      });
      expect(store.progress().completed).toBe(0);
      expect(store.progress().currentId).toBeNull();
    });
  });

  describe('init', () => {
    it('probes the encoder and stores the result', async () => {
      const h = setup();
      await h.store.init();
      expect(h.probe).toHaveBeenCalledTimes(1);
      expect(h.store.encoderSupport()).toEqual(SUPPORT);
    });
  });

  describe('addFiles', () => {
    it('adds supported files as pending items with their MIME type', () => {
      const h = setup();
      h.store.addFiles([
        h.fs.file('a.jpg', 100),
        h.fs.file('b.PNG', 200),
        h.fs.file('c.webp', 300),
        h.fs.file('d.jpeg', 400),
      ]);
      const items = h.store.items();
      expect(items.map((i) => i.name)).toEqual(['a.jpg', 'b.PNG', 'c.webp', 'd.jpeg']);
      expect(items.map((i) => i.mimeType)).toEqual([
        'image/jpeg',
        'image/png',
        'image/webp',
        'image/jpeg',
      ]);
      expect(items.map((i) => i.size)).toEqual([100, 200, 300, 400]);
      expect(items.every((i) => i.status === 'pending')).toBe(true);
      expect(items[0].path).toBe('/in/a.jpg');
    });

    it('gives every item a unique id', () => {
      const h = setup();
      h.store.addFiles([h.fs.file('a.jpg', 1), h.fs.file('b.jpg', 1), h.fs.file('c.jpg', 1)]);
      const ids = h.store.items().map((i) => i.id);
      expect(new Set(ids).size).toBe(3);
      expect(ids.every((id) => id.length > 0)).toBe(true);
    });

    it('ignores duplicates by path', () => {
      const h = setup();
      const a = h.fs.file('a.jpg', 100);
      h.store.addFiles([a]);
      h.store.addFiles([a, h.fs.file('b.jpg', 50)]);
      h.store.addFiles([{ ...a, size: 999 }]);
      expect(h.store.items().map((i) => i.path)).toEqual(['/in/a.jpg', '/in/b.jpg']);
    });

    it('ignores duplicates inside a single call', () => {
      const h = setup();
      const a = h.fs.file('a.jpg', 100);
      h.store.addFiles([a, a]);
      expect(h.store.items()).toHaveLength(1);
    });

    it('accepts the same file name from different folders', () => {
      const h = setup();
      h.store.addFiles([h.fs.file('a.jpg', 1, '/x'), h.fs.file('a.jpg', 1, '/y')]);
      expect(h.store.items()).toHaveLength(2);
    });

    it('rejects unsupported files with a reason and does not queue them', () => {
      const h = setup();
      h.store.addFiles([
        h.fs.file('ok.jpg', 10),
        h.fs.file('anim.gif', 10),
        h.fs.file('notes.txt', 10),
        h.fs.file('noext', 10),
      ]);
      expect(h.store.items().map((i) => i.name)).toEqual(['ok.jpg']);
      const rejected = h.store.rejected();
      expect(rejected.map((r) => r.name).sort()).toEqual(['anim.gif', 'noext', 'notes.txt']);
      for (const r of rejected) {
        expect(r.reason.length).toBeGreaterThan(0);
      }
    });

    it('does not select anything automatically', () => {
      const h = setup();
      h.store.addFiles([h.fs.file('a.jpg', 10)]);
      expect(h.store.selectedId()).toBeNull();
      expect(h.compress).not.toHaveBeenCalled();
    });
  });

  describe('addImages / addPaths', () => {
    it('addImages queues what the native picker returns', async () => {
      const h = setup();
      h.fs.pickImages.mockResolvedValue([h.fs.file('a.jpg', 10), h.fs.file('b.png', 20)]);
      await h.store.addImages();
      expect(h.store.items().map((i) => i.name)).toEqual(['a.jpg', 'b.png']);
    });

    it('addImages does nothing when the picker is cancelled', async () => {
      const h = setup();
      h.fs.pickImages.mockResolvedValue([]);
      await h.store.addImages();
      expect(h.store.items()).toEqual([]);
    });

    it('addPaths describes the dropped paths then adds them', async () => {
      const h = setup();
      const dropped = [h.fs.file('a.jpg', 10), h.fs.file('b.txt', 5)];
      h.fs.describePaths.mockResolvedValue(dropped);
      await h.store.addPaths(['/in/a.jpg', '/in/b.txt']);
      expect(h.fs.describePaths).toHaveBeenCalledWith(['/in/a.jpg', '/in/b.txt']);
      expect(h.store.items().map((i) => i.name)).toEqual(['a.jpg']);
      expect(h.store.rejected().map((r) => r.name)).toEqual(['b.txt']);
    });
  });

  describe('select and selectedItem', () => {
    it('exposes the selected item', () => {
      const h = setup();
      const [a, b] = addAll(h, [h.fs.file('a.jpg', 10), h.fs.file('b.jpg', 20)]);
      h.store.select(b);
      expect(h.store.selectedId()).toBe(b);
      expect(h.store.selectedItem()?.id).toBe(b);
      expect(h.store.selectedItem()?.name).toBe('b.jpg');
      h.store.select(a);
      expect(h.store.selectedItem()?.name).toBe('a.jpg');
    });

    it('select(null) clears the selection', async () => {
      const h = setup();
      const [a] = addAll(h, [h.fs.file('a.jpg', 100)]);
      h.store.select(a);
      await flush();
      h.store.select(null);
      await flush();
      expect(h.store.selectedId()).toBeNull();
      expect(h.store.selectedItem()).toBeNull();
      expect(h.store.preview().status).toBe('idle');
      expectNoUrlLeak(h.store);
    });
  });

  describe('preview', () => {
    it('is generated immediately on select (no debounce)', async () => {
      const h = setup();
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      expect(h.compress).toHaveBeenCalledTimes(1);
      const [file, settings] = h.compress.mock.calls[0];
      expect(file.name).toBe('a.jpg');
      expect(file.type).toBe('image/jpeg');
      expect(file.size).toBe(1000);
      expect(settings).toEqual(DEFAULT_SETTINGS);
    });

    it('is loading while compression runs, then ready with sizes and savings', async () => {
      const h = setup();
      const d = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(d.promise);
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      expect(h.store.preview().status).toBe('loading');
      d.resolve(resultOf(400, 'image/jpeg'));
      await flush();
      const p = h.store.preview();
      expect(p.status).toBe('ready');
      expect(p.originalSize).toBe(1000);
      expect(p.compressedSize).toBe(400);
      expect(p.savedPercent).toBe(percentSaved(1000, 400));
      expect(p.savedPercent).toBe(60);
      expect(p.noGain).toBe(false);
      expect(p.fallback).toBeNull();
      expect(p.error).toBeNull();
      expect(p.originalUrl).toEqual(expect.any(String));
      expect(p.compressedUrl).toEqual(expect.any(String));
      expect(p.originalUrl).not.toBe(p.compressedUrl);
    });

    it('reports noGain and a negative saved percentage', async () => {
      const h = setup({ compress: () => Promise.resolve(resultOf(1500, 'image/jpeg', { noGain: true })) });
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      expect(h.store.preview().noGain).toBe(true);
      expect(h.store.preview().savedPercent).toBe(-50);
    });

    it('exposes the fallback when the encoder produced another format', async () => {
      const fallback = { requested: 'image/webp', actual: 'image/png' };
      const h = setup({
        compress: () => Promise.resolve(resultOf(500, 'image/png', { fallback })),
      });
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.updateSettings({ format: 'image/webp' });
      h.store.select(a);
      await flush();
      expect(h.store.preview().fallback).toEqual(fallback);
    });

    it('enters the error state when compression fails', async () => {
      const h = setup({ compress: () => Promise.reject(new Error('decode failed')) });
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      expect(h.store.preview().status).toBe('error');
      expect(h.store.preview().error).toContain('decode failed');
    });

    it('enters the error state when the file cannot be read', async () => {
      const h = setup();
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.fs.sources.delete('/in/a.jpg');
      h.store.select(a);
      await flush();
      expect(h.store.preview().status).toBe('error');
      expect(h.store.preview().error).toEqual(expect.any(String));
    });

    it('does not run when nothing is selected', async () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.updateSettings({ quality: 0.3 });
      await advance(PREVIEW_DEBOUNCE_MS * 2);
      expect(h.compress).not.toHaveBeenCalled();
      expect(h.store.preview().status).toBe('idle');
    });

    it('replaces the previous preview on a new selection and revokes its URLs', async () => {
      const h = setup();
      const [a, b] = addAll(h, [h.fs.file('a.jpg', 1000), h.fs.file('b.jpg', 2000)]);
      h.store.select(a);
      await flush();
      const first = h.store.preview();
      expect(liveUrls()).toHaveLength(2);
      h.store.select(b);
      await flush();
      const second = h.store.preview();
      expect(second.originalSize).toBe(2000);
      expect(second.originalUrl).not.toBe(first.originalUrl);
      expect(revoked).toContain(first.originalUrl);
      expect(revoked).toContain(first.compressedUrl);
      expectNoUrlLeak(h.store);
    });
  });

  describe('updateSettings', () => {
    it('merges patches into the current settings', () => {
      const { store } = setup();
      store.updateSettings({ quality: 0.5 });
      store.updateSettings({ maxWidth: 1200, format: 'image/webp' });
      expect(store.settings()).toEqual({
        quality: 0.5,
        maxWidth: 1200,
        maxHeight: null,
        format: 'image/webp',
      });
    });

    it('clamps quality to 0..1', () => {
      const { store } = setup();
      store.updateSettings({ quality: 1.7 });
      expect(store.settings().quality).toBe(1);
      store.updateSettings({ quality: -0.4 });
      expect(store.settings().quality).toBe(0);
      store.updateSettings({ quality: 0.35 });
      expect(store.settings().quality).toBe(0.35);
    });

    it('normalises max width and height to positive integers or null', () => {
      const { store } = setup();
      store.updateSettings({ maxWidth: 0, maxHeight: -20 });
      expect(store.settings().maxWidth).toBeNull();
      expect(store.settings().maxHeight).toBeNull();
      store.updateSettings({ maxWidth: 1920, maxHeight: 1080 });
      expect(store.settings().maxWidth).toBe(1920);
      expect(store.settings().maxHeight).toBe(1080);
      store.updateSettings({ maxWidth: 800.4 });
      const w = store.settings().maxWidth;
      expect(Number.isInteger(w)).toBe(true);
      expect(w).toBeGreaterThanOrEqual(800);
      expect(w).toBeLessThanOrEqual(801);
      store.updateSettings({ maxWidth: null });
      expect(store.settings().maxWidth).toBeNull();
      expect(store.settings().maxHeight).toBe(1080);
    });

    it('debounces the preview by PREVIEW_DEBOUNCE_MS', async () => {
      const h = setup();
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      expect(h.compress).toHaveBeenCalledTimes(1);

      h.store.updateSettings({ quality: 0.5 });
      await advance(PREVIEW_DEBOUNCE_MS - 1);
      expect(h.compress).toHaveBeenCalledTimes(1);
      await advance(1);
      expect(h.compress).toHaveBeenCalledTimes(2);
      expect(h.compress.mock.calls[1][1].quality).toBe(0.5);
    });

    it('PREVIEW_DEBOUNCE_MS is about 300 ms', () => {
      expect(PREVIEW_DEBOUNCE_MS).toBe(300);
    });

    it('restarts the debounce on every change and previews only the latest settings', async () => {
      const h = setup();
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      h.compress.mockClear();

      h.store.updateSettings({ quality: 0.9 });
      await advance(100);
      h.store.updateSettings({ quality: 0.7 });
      await advance(100);
      h.store.updateSettings({ quality: 0.2 });
      await advance(PREVIEW_DEBOUNCE_MS - 1);
      expect(h.compress).not.toHaveBeenCalled();
      await advance(1);
      expect(h.compress).toHaveBeenCalledTimes(1);
      expect(h.compress.mock.calls[0][1].quality).toBe(0.2);
    });

    it('discards superseded preview results and revokes their object URLs', async () => {
      const h = setup();
      const first = deferred<CompressionResult>();
      const second = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);

      h.store.select(a);
      await flush();
      expect(h.compress).toHaveBeenCalledTimes(1);

      h.store.updateSettings({ quality: 0.4 });
      await advance(PREVIEW_DEBOUNCE_MS);
      expect(h.compress).toHaveBeenCalledTimes(2);

      // The newest run finishes first, then the stale one.
      second.resolve(resultOf(300, 'image/jpeg'));
      await flush();
      expect(h.store.preview().compressedSize).toBe(300);

      first.resolve(resultOf(900, 'image/jpeg'));
      await flush();
      expect(h.store.preview().status).toBe('ready');
      expect(h.store.preview().compressedSize).toBe(300);
      expectNoUrlLeak(h.store);
    });

    it('discards a stale result that arrives before the newest one', async () => {
      const h = setup();
      const first = deferred<CompressionResult>();
      const second = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      h.store.updateSettings({ quality: 0.4 });
      await advance(PREVIEW_DEBOUNCE_MS);

      first.resolve(resultOf(900, 'image/jpeg'));
      await flush();
      expect(h.store.preview().compressedSize).not.toBe(900);
      expect(h.store.preview().status).toBe('loading');

      second.resolve(resultOf(300, 'image/jpeg'));
      await flush();
      expect(h.store.preview().status).toBe('ready');
      expect(h.store.preview().compressedSize).toBe(300);
      expectNoUrlLeak(h.store);
    });

    it('discards a stale failure', async () => {
      const h = setup();
      const first = deferred<CompressionResult>();
      const second = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      h.store.updateSettings({ quality: 0.4 });
      await advance(PREVIEW_DEBOUNCE_MS);
      second.resolve(resultOf(300, 'image/jpeg'));
      await flush();
      first.reject(new Error('stale failure'));
      await flush();
      expect(h.store.preview().status).toBe('ready');
      expect(h.store.preview().error).toBeNull();
    });

    it('discards the result of the previous item after a new selection', async () => {
      const h = setup();
      const slow = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(slow.promise);
      const [a, b] = addAll(h, [h.fs.file('a.jpg', 1000), h.fs.file('b.jpg', 4000)]);
      h.store.select(a);
      await flush();
      h.store.select(b);
      await flush();
      slow.resolve(resultOf(100, 'image/jpeg'));
      await flush();
      expect(h.store.preview().originalSize).toBe(4000);
      expect(h.store.preview().compressedSize).toBe(2000);
      expectNoUrlLeak(h.store);
    });
  });

  describe('remove', () => {
    it('removes an item', () => {
      const h = setup();
      const [a, b] = addAll(h, [h.fs.file('a.jpg', 10), h.fs.file('b.jpg', 10)]);
      h.store.remove(a);
      expect(h.store.items().map((i) => i.id)).toEqual([b]);
    });

    it('ignores unknown ids', () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 10)]);
      h.store.remove('does-not-exist');
      expect(h.store.items()).toHaveLength(1);
    });

    it('clears the selection and the preview and revokes URLs when the selected item is removed', async () => {
      const h = setup();
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      expect(liveUrls()).toHaveLength(2);
      h.store.remove(a);
      await flush();
      expect(h.store.selectedId()).toBeNull();
      expect(h.store.selectedItem()).toBeNull();
      expect(h.store.preview().status).toBe('idle');
      expect(liveUrls()).toEqual([]);
    });

    it('keeps the selection and preview when another item is removed', async () => {
      const h = setup();
      const [a, b] = addAll(h, [h.fs.file('a.jpg', 1000), h.fs.file('b.jpg', 2000)]);
      h.store.select(a);
      await flush();
      h.store.remove(b);
      await flush();
      expect(h.store.selectedId()).toBe(a);
      expect(h.store.preview().status).toBe('ready');
      expectNoUrlLeak(h.store);
    });

    it('discards an in-flight preview of the removed item', async () => {
      const h = setup();
      const slow = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(slow.promise);
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      h.store.remove(a);
      slow.resolve(resultOf(100, 'image/jpeg'));
      await flush();
      expect(h.store.preview().status).toBe('idle');
      expect(liveUrls()).toEqual([]);
    });

    it('is ignored while the item is compressing', async () => {
      const h = setup();
      const d = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(d.promise);
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      await h.store.chooseDestination();
      const run = h.store.compressAll();
      await flush();
      expect(h.store.items()[0].status).toBe('compressing');
      h.store.remove(a);
      expect(h.store.items()).toHaveLength(1);
      d.resolve(resultOf(400, 'image/jpeg'));
      await run;
      expect(h.store.items()[0].status).toBe('done');
    });
  });

  describe('chooseDestination', () => {
    it('stores the picked folder', async () => {
      const h = setup();
      h.fs.pickFolder.mockResolvedValue('/Users/me/out');
      await h.store.chooseDestination();
      expect(h.store.destination()).toBe('/Users/me/out');
    });

    it('keeps the previous destination when the picker is cancelled', async () => {
      const h = setup();
      h.fs.pickFolder.mockResolvedValueOnce('/first').mockResolvedValueOnce(null);
      await h.store.chooseDestination();
      await h.store.chooseDestination();
      expect(h.store.destination()).toBe('/first');
    });

    it('leaves the destination unset when cancelled the first time', async () => {
      const h = setup();
      h.fs.pickFolder.mockResolvedValue(null);
      await h.store.chooseDestination();
      expect(h.store.destination()).toBeNull();
    });

    it('replaces the destination with a new pick', async () => {
      const h = setup();
      h.fs.pickFolder.mockResolvedValueOnce('/first').mockResolvedValueOnce('/second');
      await h.store.chooseDestination();
      await h.store.chooseDestination();
      expect(h.store.destination()).toBe('/second');
    });
  });

  describe('canCompress', () => {
    it('is false without a destination', () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 10)]);
      expect(h.store.canCompress()).toBe(false);
    });

    it('is false without items', async () => {
      const h = setup();
      await h.store.chooseDestination();
      expect(h.store.canCompress()).toBe(false);
    });

    it('is true with a destination and a pending item', async () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 10)]);
      await h.store.chooseDestination();
      expect(h.store.canCompress()).toBe(true);
    });

    it('is false while running', async () => {
      const h = setup();
      const d = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(d.promise);
      addAll(h, [h.fs.file('a.jpg', 100)]);
      await h.store.chooseDestination();
      const run = h.store.compressAll();
      await flush();
      expect(h.store.running()).toBe(true);
      expect(h.store.canCompress()).toBe(false);
      d.resolve(resultOf(40, 'image/jpeg'));
      await run;
      expect(h.store.running()).toBe(false);
    });

    it('is false once every item is done', async () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.store.canCompress()).toBe(false);
    });

    it('is true again when an item failed, and true after adding a new file', async () => {
      const h = setup({ compress: () => Promise.reject(new Error('boom')) });
      addAll(h, [h.fs.file('a.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.store.items()[0].status).toBe('error');
      expect(h.store.canCompress()).toBe(true);
      h.compress.mockImplementation(halve);
      await h.store.compressAll();
      expect(h.store.canCompress()).toBe(false);
      h.store.addFiles([h.fs.file('b.jpg', 100)]);
      expect(h.store.canCompress()).toBe(true);
    });
  });

  describe('compressAll', () => {
    it('is a no-op without a destination', async () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 100)]);
      await h.store.compressAll();
      expect(h.compress).not.toHaveBeenCalled();
      expect(h.fs.writes).toEqual([]);
      expect(h.store.items()[0].status).toBe('pending');
      expect(h.store.running()).toBe(false);
    });

    it('is a no-op without items', async () => {
      const h = setup();
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.compress).not.toHaveBeenCalled();
      expect(h.fs.writes).toEqual([]);
    });

    it('processes the queue sequentially in order', async () => {
      const h = setup();
      const deferreds = [0, 1, 2].map(() => deferred<CompressionResult>());
      let active = 0;
      let maxActive = 0;
      const order: string[] = [];
      h.compress.mockImplementation((file) => {
        const index = order.length;
        order.push(file.name);
        active++;
        maxActive = Math.max(maxActive, active);
        return deferreds[index].promise.finally(() => {
          active--;
        });
      });
      addAll(h, [h.fs.file('a.jpg', 100), h.fs.file('b.jpg', 100), h.fs.file('c.jpg', 100)]);
      await h.store.chooseDestination();

      const run = h.store.compressAll();
      await flush();
      expect(order).toEqual(['a.jpg']);
      deferreds[0].resolve(resultOf(50, 'image/jpeg'));
      await flush();
      expect(order).toEqual(['a.jpg', 'b.jpg']);
      deferreds[1].resolve(resultOf(50, 'image/jpeg'));
      await flush();
      expect(order).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
      deferreds[2].resolve(resultOf(50, 'image/jpeg'));
      await run;

      expect(maxActive).toBe(1);
      expect(h.store.items().every((i) => i.status === 'done')).toBe(true);
    });

    it('passes the current settings to the compressor', async () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 100)]);
      h.store.updateSettings({ quality: 0.42, maxWidth: 640, format: 'image/jpeg' });
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.compress.mock.calls[0][1]).toEqual({
        quality: 0.42,
        maxWidth: 640,
        maxHeight: null,
        format: 'image/jpeg',
      });
      expect(h.compress.mock.calls[0][0].type).toBe('image/jpeg');
    });

    it('tracks per-item status and progress while running', async () => {
      const h = setup();
      const deferreds = [0, 1, 2].map(() => deferred<CompressionResult>());
      let call = 0;
      h.compress.mockImplementation(() => deferreds[call++].promise);
      const [a, b, c] = addAll(h, [
        h.fs.file('a.jpg', 100),
        h.fs.file('b.jpg', 100),
        h.fs.file('c.jpg', 100),
      ]);
      await h.store.chooseDestination();

      const run = h.store.compressAll();
      await flush();
      expect(h.store.running()).toBe(true);
      expect(h.store.progress()).toEqual({ total: 3, completed: 0, currentId: a });
      expect(h.store.items().map((i) => i.status)).toEqual(['compressing', 'pending', 'pending']);

      deferreds[0].resolve(resultOf(50, 'image/jpeg'));
      await flush();
      expect(h.store.progress()).toEqual({ total: 3, completed: 1, currentId: b });
      expect(h.store.items().map((i) => i.status)).toEqual(['done', 'compressing', 'pending']);

      deferreds[1].resolve(resultOf(50, 'image/jpeg'));
      await flush();
      expect(h.store.progress()).toEqual({ total: 3, completed: 2, currentId: c });

      deferreds[2].resolve(resultOf(50, 'image/jpeg'));
      await run;
      expect(h.store.running()).toBe(false);
      expect(h.store.progress().completed).toBe(3);
      expect(h.store.progress().currentId).toBeNull();
    });

    it('writes the compressed bytes under the destination and records the output', async () => {
      const h = setup({
        compress: () => Promise.resolve(resultOf(3, 'image/jpeg', {}, 9)),
      });
      addAll(h, [h.fs.file('a.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.fs.writes).toHaveLength(1);
      expect(h.fs.writes[0].path).toBe('/out/a.jpg');
      expect(bytesOf(h.fs.writes[0].bytes)).toEqual([9, 9, 9]);
      const item = h.store.items()[0];
      expect(item.status).toBe('done');
      expect(item.outputName).toBe('a.jpg');
      expect(item.outputSize).toBe(3);
      expect(item.error).toBeUndefined();
      expect(item.fallback).toBeUndefined();
    });

    it('never touches the original file', async () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.fs.writes.every((w) => !w.path.startsWith('/in/'))).toBe(true);
    });

    it('isolates a compression error to its own item', async () => {
      const h = setup({
        compress: (file) =>
          file.name === 'b.jpg'
            ? Promise.reject(new Error('corrupt image'))
            : Promise.resolve(resultOf(40, 'image/jpeg')),
      });
      addAll(h, [h.fs.file('a.jpg', 100), h.fs.file('b.jpg', 100), h.fs.file('c.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      const items = h.store.items();
      expect(items.map((i) => i.status)).toEqual(['done', 'error', 'done']);
      expect(items[1].error).toContain('corrupt image');
      expect(h.fs.writes.map((w) => w.path)).toEqual(['/out/a.jpg', '/out/c.jpg']);
      expect(h.store.running()).toBe(false);
      expect(h.store.progress().completed).toBe(3);
    });

    it('isolates a read failure to its own item', async () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 100), h.fs.file('b.jpg', 100), h.fs.file('c.jpg', 100)]);
      h.fs.sources.delete('/in/b.jpg');
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.store.items().map((i) => i.status)).toEqual(['done', 'error', 'done']);
      expect(h.store.items()[1].error).toEqual(expect.any(String));
    });

    it('isolates a write failure to its own item', async () => {
      const h = setup();
      const original = h.fs.writeFile.getMockImplementation();
      h.fs.writeFile.mockImplementation((path, bytes) =>
        path.endsWith('b.jpg') ? Promise.reject(new Error('disk full')) : original!(path, bytes),
      );
      addAll(h, [h.fs.file('a.jpg', 100), h.fs.file('b.jpg', 100), h.fs.file('c.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.store.items().map((i) => i.status)).toEqual(['done', 'error', 'done']);
      expect(h.store.items()[1].error).toContain('disk full');
    });

    it('lists failures in the summary and keeps going', async () => {
      const h = setup({
        compress: (file) =>
          file.name === 'a.jpg'
            ? Promise.reject(new Error('bad'))
            : Promise.resolve(resultOf(40, 'image/jpeg')),
      });
      addAll(h, [h.fs.file('a.jpg', 100), h.fs.file('b.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.store.summary().failed).toBe(1);
      expect(h.store.summary().done).toBe(1);
    });

    it('re-runs only errored items on a second call', async () => {
      let failB = true;
      const h = setup({
        compress: (file) =>
          file.name === 'b.jpg' && failB
            ? Promise.reject(new Error('transient'))
            : Promise.resolve(resultOf(40, 'image/jpeg')),
      });
      addAll(h, [h.fs.file('a.jpg', 100), h.fs.file('b.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      expect(h.store.items().map((i) => i.status)).toEqual(['done', 'error']);
      h.compress.mockClear();
      failB = false;
      await h.store.compressAll();
      expect(h.compress).toHaveBeenCalledTimes(1);
      expect(h.compress.mock.calls[0][0].name).toBe('b.jpg');
      expect(h.store.items().map((i) => i.status)).toEqual(['done', 'done']);
      expect(h.store.items()[1].error).toBeUndefined();
    });

    it('only processes items that are pending when it starts', async () => {
      const h = setup();
      addAll(h, [h.fs.file('a.jpg', 100)]);
      await h.store.chooseDestination();
      await h.store.compressAll();
      h.compress.mockClear();
      h.store.addFiles([h.fs.file('b.jpg', 100)]);
      await h.store.compressAll();
      expect(h.compress).toHaveBeenCalledTimes(1);
      expect(h.compress.mock.calls[0][0].name).toBe('b.jpg');
    });

    describe('output naming', () => {
      it('suffixes an existing destination file with " (1)"', async () => {
        const h = setup();
        h.fs.existing.add('/out/a.jpg');
        addAll(h, [h.fs.file('a.jpg', 100)]);
        await h.store.chooseDestination();
        await h.store.compressAll();
        expect(h.fs.writes.map((w) => w.path)).toEqual(['/out/a (1).jpg']);
        expect(h.store.items()[0].outputName).toBe('a (1).jpg');
      });

      it('keeps counting when several candidates exist', async () => {
        const h = setup();
        h.fs.existing.add('/out/a.jpg');
        h.fs.existing.add('/out/a (1).jpg');
        addAll(h, [h.fs.file('a.jpg', 100)]);
        await h.store.chooseDestination();
        await h.store.compressAll();
        expect(h.fs.writes.map((w) => w.path)).toEqual(['/out/a (2).jpg']);
      });

      it('never overwrites: same-named sources from different folders get distinct outputs', async () => {
        const h = setup();
        addAll(h, [h.fs.file('a.jpg', 100, '/x'), h.fs.file('a.jpg', 100, '/y')]);
        await h.store.chooseDestination();
        await h.store.compressAll();
        const paths = h.fs.writes.map((w) => w.path);
        expect(paths).toEqual(['/out/a.jpg', '/out/a (1).jpg']);
        expect(new Set(paths).size).toBe(2);
      });

      it('never writes to a path that existed before the run', async () => {
        const h = setup();
        const before = ['/out/a.jpg', '/out/b.jpg', '/out/b (1).jpg'];
        before.forEach((p) => h.fs.existing.add(p));
        addAll(h, [h.fs.file('a.jpg', 100), h.fs.file('b.jpg', 100), h.fs.file('c.jpg', 100)]);
        await h.store.chooseDestination();
        await h.store.compressAll();
        for (const write of h.fs.writes) {
          expect(before).not.toContain(write.path);
        }
        expect(h.fs.writes).toHaveLength(3);
      });

      it('runs the existence check through the file system layer', async () => {
        const h = setup();
        addAll(h, [h.fs.file('a.jpg', 100)]);
        await h.store.chooseDestination();
        await h.store.compressAll();
        expect(h.fs.exists).toHaveBeenCalledWith('/out/a.jpg');
      });

      it('changes the extension when the output format differs from the source', async () => {
        const h = setup({
          compress: () => Promise.resolve(resultOf(40, 'image/png')),
        });
        addAll(h, [h.fs.file('photo.jpg', 100)]);
        h.store.updateSettings({ format: 'image/png' });
        await h.store.chooseDestination();
        await h.store.compressAll();
        expect(h.fs.writes.map((w) => w.path)).toEqual(['/out/photo.png']);
        expect(h.store.items()[0].outputName).toBe('photo.png');
      });
    });

    describe('no gain', () => {
      it('writes the original bytes under the original name and marks the item skipped', async () => {
        const h = setup({
          compress: () =>
            Promise.resolve(resultOf(150, 'image/jpeg', { noGain: true }, 5)),
        });
        addAll(h, [h.fs.file('a.jpg', 100)]);
        await h.store.chooseDestination();
        await h.store.compressAll();
        expect(h.fs.writes).toHaveLength(1);
        expect(h.fs.writes[0].path).toBe('/out/a.jpg');
        expect(bytesOf(h.fs.writes[0].bytes)).toEqual(Array(100).fill(7));
        const item = h.store.items()[0];
        expect(item.status).toBe('skipped');
        expect(item.outputName).toBe('a.jpg');
        expect(item.outputSize).toBe(100);
      });

      it('keeps the original name even when another format was requested', async () => {
        const h = setup({
          compress: () => Promise.resolve(resultOf(500, 'image/png', { noGain: true })),
        });
        addAll(h, [h.fs.file('a.jpg', 100)]);
        h.store.updateSettings({ format: 'image/png' });
        await h.store.chooseDestination();
        await h.store.compressAll();
        expect(h.fs.writes.map((w) => w.path)).toEqual(['/out/a.jpg']);
        expect(bytesOf(h.fs.writes[0].bytes)).toEqual(Array(100).fill(7));
      });

      it('does not overwrite an existing file either', async () => {
        const h = setup({
          compress: () => Promise.resolve(resultOf(150, 'image/jpeg', { noGain: true })),
        });
        h.fs.existing.add('/out/a.jpg');
        addAll(h, [h.fs.file('a.jpg', 100)]);
        await h.store.chooseDestination();
        await h.store.compressAll();
        expect(h.fs.writes.map((w) => w.path)).toEqual(['/out/a (1).jpg']);
      });
    });

    describe('format fallback', () => {
      it('writes with the real extension and records the fallback on the item', async () => {
        const fallback = { requested: 'image/webp', actual: 'image/png' };
        const h = setup({
          compress: () => Promise.resolve(resultOf(60, 'image/png', { fallback })),
        });
        addAll(h, [h.fs.file('photo.jpg', 100)]);
        h.store.updateSettings({ format: 'image/webp' });
        await h.store.chooseDestination();
        await h.store.compressAll();
        expect(h.fs.writes.map((w) => w.path)).toEqual(['/out/photo.png']);
        const item = h.store.items()[0];
        expect(item.status).toBe('done');
        expect(item.outputName).toBe('photo.png');
        expect(item.fallback).toEqual(fallback);
      });
    });

    describe('summary', () => {
      it('totals sizes over written files and reports the saved percentage', async () => {
        const h = setup({
          compress: (file) => {
            if (file.name === 'a.jpg') {
              return Promise.resolve(resultOf(400, 'image/jpeg'));
            }
            if (file.name === 'b.jpg') {
              return Promise.resolve(resultOf(900, 'image/jpeg', { noGain: true }));
            }
            return Promise.reject(new Error('bad file'));
          },
        });
        addAll(h, [
          h.fs.file('a.jpg', 1000),
          h.fs.file('b.jpg', 500),
          h.fs.file('c.jpg', 2000),
        ]);
        await h.store.chooseDestination();
        await h.store.compressAll();
        // a: 1000 -> 400 (done), b: 500 -> 500 original bytes (skipped), c: failed (excluded)
        const s = h.store.summary();
        expect(s.done).toBe(1);
        expect(s.skipped).toBe(1);
        expect(s.failed).toBe(1);
        expect(s.totalBefore).toBe(1500);
        expect(s.totalAfter).toBe(900);
        expect(s.savedBytes).toBe(600);
        expect(s.savedPercent).toBe(40);
      });

      it('counts pending items in none of the buckets', () => {
        const h = setup();
        addAll(h, [h.fs.file('a.jpg', 1000)]);
        const s = h.store.summary();
        expect(s.done + s.skipped + s.failed).toBe(0);
        expect(s.totalBefore).toBe(0);
      });
    });
  });

  describe('openDestination', () => {
    it('opens the chosen folder through the file system layer', async () => {
      const h = setup();
      h.fs.pickFolder.mockResolvedValue('/Users/me/out');
      await h.store.chooseDestination();
      await h.store.openDestination();
      expect(h.fs.openFolder).toHaveBeenCalledWith('/Users/me/out');
    });

    it('does nothing without a destination', async () => {
      const h = setup();
      await h.store.openDestination();
      expect(h.fs.openFolder).not.toHaveBeenCalled();
    });
  });

  describe('dispose', () => {
    it('revokes every live object URL', async () => {
      const h = setup();
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      expect(liveUrls().length).toBeGreaterThan(0);
      h.store.dispose();
      expect(liveUrls()).toEqual([]);
    });

    it('cancels the pending debounced preview', async () => {
      const h = setup();
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      h.compress.mockClear();
      h.store.updateSettings({ quality: 0.1 });
      h.store.dispose();
      await advance(PREVIEW_DEBOUNCE_MS * 3);
      expect(h.compress).not.toHaveBeenCalled();
    });

    it('does not leak URLs from a preview that finishes after dispose', async () => {
      const h = setup();
      const slow = deferred<CompressionResult>();
      h.compress.mockReturnValueOnce(slow.promise);
      const [a] = addAll(h, [h.fs.file('a.jpg', 1000)]);
      h.store.select(a);
      await flush();
      h.store.dispose();
      slow.resolve(resultOf(100, 'image/jpeg'));
      await flush();
      expect(liveUrls()).toEqual([]);
    });
  });

  describe('preferences persistence (US-10)', () => {
    async function persistAndRestore(storage: FakeStorage): Promise<Harness> {
      const first = setup({ storage });
      await first.store.init();
      first.store.updateSettings({ quality: 0.55, maxWidth: 1200, maxHeight: 900, format: 'image/webp' });
      first.fs.pickFolder.mockResolvedValue('/Users/me/out');
      await first.store.chooseDestination();
      await advance(PREVIEW_DEBOUNCE_MS * 2);
      TestBed.resetTestingModule();
      const second = setup({ storage });
      await second.store.init();
      return second;
    }

    it('restores settings and destination in a new store from the same storage', async () => {
      const restored = await persistAndRestore(new FakeStorage());
      expect(restored.store.settings()).toEqual({
        quality: 0.55,
        maxWidth: 1200,
        maxHeight: 900,
        format: 'image/webp',
      });
      expect(restored.store.destination()).toBe('/Users/me/out');
    });

    it('writes to the storage when settings or destination change', async () => {
      const storage = new FakeStorage();
      const h = setup({ storage });
      await h.store.init();
      expect(storage.data.size).toBe(0);
      h.store.updateSettings({ quality: 0.3 });
      await advance(PREVIEW_DEBOUNCE_MS * 2);
      expect(storage.data.size).toBeGreaterThan(0);
      const afterSettings = [...storage.data.values()].join('|');
      await h.store.chooseDestination();
      await advance(PREVIEW_DEBOUNCE_MS * 2);
      expect([...storage.data.values()].join('|')).not.toBe(afterSettings);
    });

    it('keeps defaults when the storage is empty', async () => {
      const h = setup({ storage: new FakeStorage() });
      await h.store.init();
      expect(h.store.settings()).toEqual(DEFAULT_SETTINGS);
      expect(h.store.destination()).toBeNull();
    });

    it('works without any storage (null)', async () => {
      const h = setup({ storage: null });
      await h.store.init();
      h.store.updateSettings({ quality: 0.3 });
      await h.store.chooseDestination();
      expect(h.store.settings().quality).toBe(0.3);
      expect(h.store.destination()).toBe('/out');
    });

    it.each(['not json {', '42', 'null', '[]', '"text"', '{"quality":"abc","maxWidth":-3,"format":"image/gif"}'])(
      'falls back to default settings when the stored value is invalid (%s)',
      async (garbage) => {
        const storage: PreferencesStorage = { getItem: () => garbage, setItem: () => undefined };
        const h = setup({ storage });
        await expect(h.store.init()).resolves.toBeUndefined();
        expect(h.store.settings()).toEqual(DEFAULT_SETTINGS);
      },
    );

    it('never lets out-of-range stored values through', async () => {
      const storage: PreferencesStorage = {
        getItem: () => '{"quality":7,"maxWidth":0,"maxHeight":-1,"format":"source"}',
        setItem: () => undefined,
      };
      const h = setup({ storage });
      await h.store.init();
      const s = h.store.settings();
      expect(s.quality).toBeGreaterThanOrEqual(0);
      expect(s.quality).toBeLessThanOrEqual(1);
      expect(s.maxWidth === null || s.maxWidth > 0).toBe(true);
      expect(s.maxHeight === null || s.maxHeight > 0).toBe(true);
    });

    it('survives a storage that throws on read', async () => {
      const storage: PreferencesStorage = {
        getItem: () => {
          throw new Error('denied');
        },
        setItem: () => undefined,
      };
      const h = setup({ storage });
      await expect(h.store.init()).resolves.toBeUndefined();
      expect(h.store.settings()).toEqual(DEFAULT_SETTINGS);
    });

    it('survives a storage that throws on write (quota)', async () => {
      const storage: PreferencesStorage = {
        getItem: () => null,
        setItem: () => {
          throw new Error('quota exceeded');
        },
      };
      const h = setup({ storage });
      await h.store.init();
      expect(() => h.store.updateSettings({ quality: 0.4 })).not.toThrow();
      await expect(h.store.chooseDestination()).resolves.toBeUndefined();
      await advance(PREVIEW_DEBOUNCE_MS * 2);
      expect(h.store.settings().quality).toBe(0.4);
      expect(h.store.destination()).toBe('/out');
    });
  });
});
