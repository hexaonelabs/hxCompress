import { TestBed } from '@angular/core/testing';
import Compressor from 'compressorjs';
import {
  CANVAS_FACTORY,
  COMPRESSOR_FACTORY,
  CompressorFactory,
  CompressorService,
  toCompressorOptions,
} from './compressor.service';
import { CompressionSettings, DEFAULT_SETTINGS } from './models';

const settings = (patch: Partial<CompressionSettings> = {}): CompressionSettings => ({
  ...DEFAULT_SETTINGS,
  ...patch,
});

describe('toCompressorOptions', () => {
  it('maps the default settings', () => {
    const options = toCompressorOptions(settings());
    expect(options).toMatchObject({
      quality: 0.8,
      mimeType: 'auto',
      checkOrientation: true,
      strict: true,
      convertSize: Infinity,
    });
  });

  it('omits maxWidth and maxHeight when they are null', () => {
    const options = toCompressorOptions(settings({ maxWidth: null, maxHeight: null }));
    expect('maxWidth' in options).toBe(false);
    expect('maxHeight' in options).toBe(false);
  });

  it('includes only the limit that is set', () => {
    const w = toCompressorOptions(settings({ maxWidth: 1200 }));
    expect(w.maxWidth).toBe(1200);
    expect('maxHeight' in w).toBe(false);
    const h = toCompressorOptions(settings({ maxHeight: 800 }));
    expect(h.maxHeight).toBe(800);
    expect('maxWidth' in h).toBe(false);
  });

  it('passes both limits when set', () => {
    const options = toCompressorOptions(settings({ maxWidth: 1920, maxHeight: 1080 }));
    expect(options.maxWidth).toBe(1920);
    expect(options.maxHeight).toBe(1080);
  });

  it('maps different qualities to different quality options', () => {
    expect(toCompressorOptions(settings({ quality: 1 })).quality).toBe(1);
    expect(toCompressorOptions(settings({ quality: 0.5 })).quality).toBe(0.5);
  });

  it("maps format 'source' to mimeType 'auto'", () => {
    expect(toCompressorOptions(settings({ format: 'source' })).mimeType).toBe('auto');
  });

  it.each(['image/jpeg', 'image/png', 'image/webp'] as const)(
    'passes explicit format %s as mimeType',
    (format) => {
      expect(toCompressorOptions(settings({ format })).mimeType).toBe(format);
    },
  );

  it('always disables implicit PNG conversion and enables orientation and strict', () => {
    for (const format of ['source', 'image/png', 'image/webp'] as const) {
      const options = toCompressorOptions(settings({ format }));
      expect(options.convertSize).toBe(Infinity);
      expect(options.checkOrientation).toBe(true);
      expect(options.strict).toBe(true);
    }
  });
});

describe('CompressorService.compress', () => {
  type FakeBehaviour = (
    file: File | Blob,
    options: Compressor.Options,
    handle: { abort: () => void },
  ) => void;

  let calls: { file: File | Blob; options: Compressor.Options }[];

  function setup(behaviour: FakeBehaviour): CompressorService {
    calls = [];
    const factory: CompressorFactory = (file, options) => {
      calls.push({ file, options });
      const handle = { abort: vi.fn() };
      queueMicrotask(() => behaviour(file, options, handle));
      return handle;
    };
    TestBed.configureTestingModule({ providers: [{ provide: COMPRESSOR_FACTORY, useValue: factory }] });
    return TestBed.inject(CompressorService);
  }

  const bytes = (n: number) => new Uint8Array(n).fill(1);
  const input = (size: number, name = 'a.jpg', type = 'image/jpeg') =>
    new File([bytes(size)], name, { type });
  const output = (size: number, type: string) => new File([bytes(size)], 'out', { type });

  /** Calls the library success callback the way compressor.js does (`this` = instance). */
  const succeed =
    (result: File): FakeBehaviour =>
    (_file, options, handle) =>
      options.success?.call(handle as unknown as Compressor, result);

  it('passes the file and the mapped options to the factory', async () => {
    const file = input(1000);
    const service = setup(succeed(output(400, 'image/jpeg')));
    await service.compress(file, settings({ quality: 0.6, maxWidth: 640 }));
    expect(calls).toHaveLength(1);
    expect(calls[0].file).toBe(file);
    expect(calls[0].options).toMatchObject({
      quality: 0.6,
      maxWidth: 640,
      mimeType: 'auto',
      strict: true,
      checkOrientation: true,
      convertSize: Infinity,
    });
    expect('maxHeight' in calls[0].options).toBe(false);
  });

  it('resolves with the compressed result', async () => {
    const result = output(400, 'image/jpeg');
    const service = setup(succeed(result));
    const out = await service.compress(input(1000), settings());
    expect(out.mimeType).toBe('image/jpeg');
    expect(out.size).toBe(400);
    expect(out.blob.size).toBe(400);
    expect(out.noGain).toBe(false);
    expect(out.fallback).toBeNull();
  });

  it('rejects with the decode error', async () => {
    const service = setup((_f, options, handle) =>
      options.error?.call(handle as unknown as Compressor, new Error('The file is not an image')),
    );
    await expect(service.compress(input(1000), settings())).rejects.toThrow(
      'The file is not an image',
    );
  });

  it('flags noGain when the result is larger than the original', async () => {
    const service = setup(succeed(output(1500, 'image/jpeg')));
    const out = await service.compress(input(1000), settings());
    expect(out.noGain).toBe(true);
    expect(out.size).toBe(1500);
  });

  it('flags noGain when the result has the same size as the original', async () => {
    const service = setup(succeed(output(1000, 'image/jpeg')));
    expect((await service.compress(input(1000), settings())).noGain).toBe(true);
  });

  it('does not flag noGain when the result is one byte smaller', async () => {
    const service = setup(succeed(output(999, 'image/jpeg')));
    expect((await service.compress(input(1000), settings())).noGain).toBe(false);
  });

  it('flags noGain when the library returns the original file itself (strict)', async () => {
    const file = input(1000);
    const service = setup(succeed(file));
    expect((await service.compress(file, settings())).noGain).toBe(true);
  });

  it('reports a fallback when the requested webp became png', async () => {
    const service = setup(succeed(output(300, 'image/png')));
    const out = await service.compress(input(1000), settings({ format: 'image/webp' }));
    expect(out.mimeType).toBe('image/png');
    expect(out.fallback).toEqual({ requested: 'image/webp', actual: 'image/png' });
  });

  it('reports no fallback when the requested type was honoured', async () => {
    const service = setup(succeed(output(300, 'image/webp')));
    const out = await service.compress(input(1000), settings({ format: 'image/webp' }));
    expect(out.mimeType).toBe('image/webp');
    expect(out.fallback).toBeNull();
  });

  it('compares against the source type when the format is "source"', async () => {
    const same = setup(succeed(output(300, 'image/png')));
    const ok = await same.compress(input(1000, 'a.png', 'image/png'), settings());
    expect(ok.fallback).toBeNull();
  });

  it('reports a fallback when "source" output differs from the source type', async () => {
    const service = setup(succeed(output(300, 'image/png')));
    const out = await service.compress(input(1000, 'a.jpg', 'image/jpeg'), settings());
    expect(out.fallback).toEqual({ requested: 'image/jpeg', actual: 'image/png' });
  });

  it('settles only once per call (one call, one result)', async () => {
    const service = setup(succeed(output(300, 'image/jpeg')));
    await service.compress(input(1000), settings());
    await service.compress(input(1000), settings());
    expect(calls).toHaveLength(2);
  });
});

describe('CompressorService.probeEncoderSupport', () => {
  /** Fake canvas: `encodable` lists the MIME types it really encodes; others fall back to PNG. */
  function setup(
    encodable: string[],
    mode: 'png-fallback' | 'null' | 'throw' = 'png-fallback',
  ): { service: CompressorService; requested: string[] } {
    const requested: string[] = [];
    const factory = () => {
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ fillRect: () => undefined, fillStyle: '', clearRect: () => undefined }),
        toBlob(callback: BlobCallback, type?: string) {
          requested.push(type ?? 'image/png');
          if (mode === 'throw') {
            throw new Error('toBlob unavailable');
          }
          if (mode === 'null') {
            callback(null);
            return;
          }
          const actual = type && encodable.includes(type) ? type : 'image/png';
          callback(new Blob([new Uint8Array(4)], { type: actual }));
        },
      };
      return canvas as unknown as HTMLCanvasElement;
    };
    TestBed.configureTestingModule({ providers: [{ provide: CANVAS_FACTORY, useValue: factory }] });
    return { service: TestBed.inject(CompressorService), requested };
  }

  it('reports everything supported when the canvas encodes all types', async () => {
    const { service, requested } = setup(['image/jpeg', 'image/webp']);
    await expect(service.probeEncoderSupport()).resolves.toEqual({
      jpeg: true,
      png: true,
      webp: true,
    });
    expect(requested).toEqual(expect.arrayContaining(['image/jpeg', 'image/webp']));
  });

  it('reports webp unsupported when the canvas falls back to png', async () => {
    const { service } = setup(['image/jpeg']);
    await expect(service.probeEncoderSupport()).resolves.toEqual({
      jpeg: true,
      png: true,
      webp: false,
    });
  });

  it('reports jpeg unsupported when the canvas falls back to png', async () => {
    const { service } = setup(['image/webp']);
    await expect(service.probeEncoderSupport()).resolves.toEqual({
      jpeg: false,
      png: true,
      webp: true,
    });
  });

  it('treats a null blob as unsupported but keeps png true', async () => {
    const { service } = setup([], 'null');
    await expect(service.probeEncoderSupport()).resolves.toEqual({
      jpeg: false,
      png: true,
      webp: false,
    });
  });

  it('treats a throwing canvas as unsupported but keeps png true', async () => {
    const { service } = setup([], 'throw');
    await expect(service.probeEncoderSupport()).resolves.toEqual({
      jpeg: false,
      png: true,
      webp: false,
    });
  });
});
