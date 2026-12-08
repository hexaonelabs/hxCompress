import { Injectable, InjectionToken, inject } from '@angular/core';
import Compressor from 'compressorjs';
import { CompressionResult, CompressionSettings, EncoderSupport } from './models';


/** Minimal handle returned by the compressor factory. */
export interface CompressorHandle {
  abort(): void;
}

/** Creates a compressor.js run. Default builds `new Compressor(file, options)`; fake it in tests. */
export type CompressorFactory = (
  file: File | Blob,
  options: Compressor.Options,
) => CompressorHandle;

export const COMPRESSOR_FACTORY = new InjectionToken<CompressorFactory>('COMPRESSOR_FACTORY', {
  providedIn: 'root',
  factory: () => (file, options) => new Compressor(file, options),
});

/** Creates the canvas used by the encoder probe. Default: document.createElement('canvas'). */
export const CANVAS_FACTORY = new InjectionToken<() => HTMLCanvasElement>('CANVAS_FACTORY', {
  providedIn: 'root',
  factory: () => () => document.createElement('canvas'),
});

/**
 * Maps settings to compressor.js options:
 * quality, maxWidth/maxHeight (omitted when null), mimeType ('auto' for 'source'),
 * checkOrientation: true, strict: true, convertSize: Infinity.
 */
export function toCompressorOptions(settings: CompressionSettings): Compressor.Options {
  const options: Compressor.Options = {
    quality: settings.quality,
    mimeType: settings.format === 'source' ? 'auto' : settings.format,
    checkOrientation: true,
    strict: true,
    convertSize: Infinity,
  };
  if (settings.maxWidth !== null) {
    options.maxWidth = settings.maxWidth;
  }
  if (settings.maxHeight !== null) {
    options.maxHeight = settings.maxHeight;
  }
  return options;
}

@Injectable({ providedIn: 'root' })
export class CompressorService {
  private readonly createCompressor = inject(COMPRESSOR_FACTORY);
  private readonly createCanvas = inject(CANVAS_FACTORY);

  /**
   * Compresses `file`. Rejects with an Error on decode failure.
   * Result: real MIME type, `fallback` when it differs from the requested type,
   * `noGain` when result size >= file.size.
   */
  compress(file: File, settings: CompressionSettings): Promise<CompressionResult> {
    const requested = settings.format === 'source' ? file.type : settings.format;
    return new Promise<CompressionResult>((resolve, reject) => {
      this.createCompressor(file, {
        ...toCompressorOptions(settings),
        success: (result: File) =>
          resolve({
            blob: result,
            mimeType: result.type,
            size: result.size,
            noGain: result === file || result.size >= file.size,
            fallback:
              result.type === requested ? null : { requested, actual: result.type },
          }),
        error: (error: Error) => reject(error),
      });
    });
  }

  /** 1x1 canvas.toBlob probe for image/jpeg and image/webp (png is always true). */
  async probeEncoderSupport(): Promise<EncoderSupport> {
    const [jpeg, webp] = await Promise.all([
      this.canEncode('image/jpeg'),
      this.canEncode('image/webp'),
    ]);
    return { jpeg, png: true, webp };
  }

  private canEncode(type: string): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      try {
        const canvas = this.createCanvas();
        canvas.width = 1;
        canvas.height = 1;
        canvas.toBlob((blob) => resolve(blob !== null && blob.type === type), type);
      } catch {
        resolve(false);
      }
    });
  }
}
