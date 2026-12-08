import {
  SUPPORTED_MIME_TYPES,
  extensionForMime,
  formatBytes,
  mimeTypeFromName,
  percentSaved,
  replaceExtension,
  resolveUniqueName,
  sanitizeFileName,
  withSuffix,
} from './format.util';

describe('SUPPORTED_MIME_TYPES', () => {
  it('lists exactly jpeg, png and webp', () => {
    expect([...SUPPORTED_MIME_TYPES].sort()).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });
});

describe('formatBytes', () => {
  it('formats zero and small values in bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1)).toBe('1 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('uses base 1024 with one decimal', () => {
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024 * 1.5)).toBe('1.5 MB');
    expect(formatBytes(1024 * 1024 * 1024 * 2.5)).toBe('2.5 GB');
  });

  it('formats exact unit boundaries', () => {
    expect(formatBytes(1024)).toMatch(/^1(\.0)? KB$/);
    expect(formatBytes(1024 * 1024)).toMatch(/^1(\.0)? MB$/);
    expect(formatBytes(1024 ** 3)).toMatch(/^1(\.0)? GB$/);
  });

  it('returns "0 B" for invalid or negative input', () => {
    expect(formatBytes(-1)).toBe('0 B');
    expect(formatBytes(-2048)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
    expect(formatBytes(Number.POSITIVE_INFINITY)).toBe('0 B');
    expect(formatBytes(Number.NEGATIVE_INFINITY)).toBe('0 B');
  });
});

describe('percentSaved', () => {
  it('computes the saved percentage rounded to one decimal', () => {
    expect(percentSaved(1000, 500)).toBe(50);
    expect(percentSaved(1000, 750)).toBe(25);
    expect(percentSaved(3, 2)).toBe(33.3);
    expect(percentSaved(1000, 0)).toBe(100);
  });

  it('returns 0 when nothing is saved', () => {
    expect(percentSaved(1000, 1000)).toBe(0);
  });

  it('returns a negative value when the result is larger', () => {
    expect(percentSaved(1000, 1500)).toBe(-50);
  });

  it('returns 0 when the original size is zero or negative', () => {
    expect(percentSaved(0, 100)).toBe(0);
    expect(percentSaved(-10, 5)).toBe(0);
  });
});

describe('mimeTypeFromName', () => {
  it.each([
    ['photo.jpg', 'image/jpeg'],
    ['photo.jpeg', 'image/jpeg'],
    ['photo.png', 'image/png'],
    ['photo.webp', 'image/webp'],
  ])('maps %s to %s', (name, mime) => {
    expect(mimeTypeFromName(name)).toBe(mime);
  });

  it('is case-insensitive', () => {
    expect(mimeTypeFromName('PHOTO.JPG')).toBe('image/jpeg');
    expect(mimeTypeFromName('Photo.JpEg')).toBe('image/jpeg');
    expect(mimeTypeFromName('a.PNG')).toBe('image/png');
    expect(mimeTypeFromName('a.WebP')).toBe('image/webp');
  });

  it('uses only the last extension', () => {
    expect(mimeTypeFromName('archive.png.jpg')).toBe('image/jpeg');
    expect(mimeTypeFromName('my.holiday.photo.webp')).toBe('image/webp');
  });

  it('returns null for unsupported or missing extensions', () => {
    expect(mimeTypeFromName('anim.gif')).toBeNull();
    expect(mimeTypeFromName('doc.txt')).toBeNull();
    expect(mimeTypeFromName('image.jpg.exe')).toBeNull();
    expect(mimeTypeFromName('noextension')).toBeNull();
    expect(mimeTypeFromName('')).toBeNull();
  });
});

describe('extensionForMime', () => {
  it('maps supported MIME types to extensions without a dot', () => {
    expect(extensionForMime('image/jpeg')).toBe('jpg');
    expect(extensionForMime('image/png')).toBe('png');
    expect(extensionForMime('image/webp')).toBe('webp');
  });

  it('returns null for anything else', () => {
    expect(extensionForMime('image/gif')).toBeNull();
    expect(extensionForMime('text/plain')).toBeNull();
    expect(extensionForMime('')).toBeNull();
  });
});

describe('sanitizeFileName', () => {
  it('keeps an already safe name unchanged', () => {
    expect(sanitizeFileName('photo.jpg')).toBe('photo.jpg');
    expect(sanitizeFileName('my photo (1).png')).toBe('my photo (1).png');
  });

  it('removes path separators', () => {
    const out = sanitizeFileName('../../etc/passwd');
    expect(out).not.toContain('/');
    expect(out).not.toContain('\\');
    const win = sanitizeFileName('C:\\Users\\me\\a.jpg');
    expect(win).not.toContain('\\');
    expect(win).not.toContain('/');
  });

  it('removes reserved characters', () => {
    const out = sanitizeFileName('a<b>c:d"e|f?g*h.jpg');
    expect(out).not.toMatch(/[<>:"|?*]/);
    expect(out.endsWith('.jpg')).toBe(true);
  });

  it('removes control characters', () => {
    const out = sanitizeFileName('a\u0000b\u0007c\nd.png');
    // eslint-disable-next-line no-control-regex
    expect(out).not.toMatch(/[\u0000-\u001f]/);
    expect(out.endsWith('.png')).toBe(true);
  });

  it('never returns an empty string', () => {
    for (const input of ['', '   ', '/', '///', '\\', '<>:"|?*', '\u0000']) {
      expect(sanitizeFileName(input).length).toBeGreaterThan(0);
    }
  });
});

describe('replaceExtension', () => {
  it('replaces the existing extension', () => {
    expect(replaceExtension('photo.jpg', 'png')).toBe('photo.png');
    expect(replaceExtension('photo.png', 'webp')).toBe('photo.webp');
  });

  it('only replaces the last extension', () => {
    expect(replaceExtension('my.holiday.photo.jpg', 'png')).toBe('my.holiday.photo.png');
  });

  it('appends the extension when there is none', () => {
    expect(replaceExtension('photo', 'jpg')).toBe('photo.jpg');
  });

  it('keeps the base name case', () => {
    expect(replaceExtension('PHOTO.JPG', 'webp')).toBe('PHOTO.webp');
  });
});

describe('withSuffix', () => {
  it('inserts " (n)" before the extension', () => {
    expect(withSuffix('photo.jpg', 1)).toBe('photo (1).jpg');
    expect(withSuffix('photo.jpg', 12)).toBe('photo (12).jpg');
  });

  it('keeps inner dots in the base name', () => {
    expect(withSuffix('a.b.png', 2)).toBe('a.b (2).png');
  });

  it('appends the suffix when there is no extension', () => {
    expect(withSuffix('noext', 3)).toBe('noext (3)');
  });
});

describe('resolveUniqueName', () => {
  function existsIn(taken: string[]) {
    const calls: string[] = [];
    const fn = (candidate: string): Promise<boolean> => {
      calls.push(candidate);
      return Promise.resolve(taken.includes(candidate));
    };
    return { fn, calls };
  }

  it('returns the name when it is free', async () => {
    const { fn, calls } = existsIn([]);
    await expect(resolveUniqueName('photo.jpg', fn)).resolves.toBe('photo.jpg');
    expect(calls).toEqual(['photo.jpg']);
  });

  it('returns "name (1).ext" when the name is taken', async () => {
    const { fn } = existsIn(['photo.jpg']);
    await expect(resolveUniqueName('photo.jpg', fn)).resolves.toBe('photo (1).jpg');
  });

  it('keeps counting until a free name is found', async () => {
    const { fn } = existsIn(['photo.jpg', 'photo (1).jpg', 'photo (2).jpg']);
    await expect(resolveUniqueName('photo.jpg', fn)).resolves.toBe('photo (3).jpg');
  });

  it('uses the first free number even when a later one is taken', async () => {
    const { fn } = existsIn(['photo.jpg', 'photo (2).jpg']);
    await expect(resolveUniqueName('photo.jpg', fn)).resolves.toBe('photo (1).jpg');
  });

  it('works for names without extension', async () => {
    const { fn } = existsIn(['readme']);
    await expect(resolveUniqueName('readme', fn)).resolves.toBe('readme (1)');
  });

  it('propagates predicate failures', async () => {
    const failing = () => Promise.reject(new Error('io failure'));
    await expect(resolveUniqueName('a.jpg', failing)).rejects.toThrow('io failure');
  });
});
