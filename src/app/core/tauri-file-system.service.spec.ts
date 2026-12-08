import { TestBed } from '@angular/core/testing';
import { TauriFileSystemService } from './tauri-file-system.service';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
  exists: vi.fn(),
  stat: vi.fn(),
  revealItemInDir: vi.fn(),
  join: vi.fn(),
}));

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: mocks.open }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  readFile: mocks.readFile,
  writeFile: mocks.writeFile,
  exists: mocks.exists,
  stat: mocks.stat,
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ revealItemInDir: mocks.revealItemInDir }));
vi.mock('@tauri-apps/api/path', () => ({ join: mocks.join }));

describe('TauriFileSystemService', () => {
  let service: TauriFileSystemService;
  const sizes: Record<string, number> = {};

  beforeEach(() => {
    for (const mock of Object.values(mocks)) {
      mock.mockReset();
    }
    for (const key of Object.keys(sizes)) {
      delete sizes[key];
    }
    mocks.stat.mockImplementation((path: string) =>
      Promise.resolve({ size: sizes[path] ?? 0, isFile: true, isDirectory: false }),
    );
    mocks.join.mockImplementation((...parts: string[]) => Promise.resolve(parts.join('/')));
    mocks.writeFile.mockResolvedValue(undefined);
    mocks.revealItemInDir.mockResolvedValue(undefined);
    service = TestBed.inject(TauriFileSystemService);
  });

  describe('pickImages', () => {
    it('returns an empty array when the dialog is cancelled', async () => {
      mocks.open.mockResolvedValue(null);
      await expect(service.pickImages()).resolves.toEqual([]);
    });

    it('opens a multi-selection dialog filtered to image extensions', async () => {
      mocks.open.mockResolvedValue(null);
      await service.pickImages();
      expect(mocks.open).toHaveBeenCalledTimes(1);
      const options = mocks.open.mock.calls[0][0];
      expect(options.multiple).toBe(true);
      expect(options.directory).not.toBe(true);
      const extensions: string[] = options.filters.flatMap(
        (f: { extensions: string[] }) => f.extensions,
      );
      for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
        expect(extensions).toContain(ext);
      }
    });

    it('describes a single selected path (plugin returns a string)', async () => {
      sizes['/pics/cat.jpg'] = 2048;
      mocks.open.mockResolvedValue('/pics/cat.jpg');
      await expect(service.pickImages()).resolves.toEqual([
        { path: '/pics/cat.jpg', name: 'cat.jpg', size: 2048 },
      ]);
    });

    it('describes several selected paths in order (plugin returns an array)', async () => {
      sizes['/pics/a.png'] = 10;
      sizes['/pics/sub/b.webp'] = 20;
      mocks.open.mockResolvedValue(['/pics/a.png', '/pics/sub/b.webp']);
      await expect(service.pickImages()).resolves.toEqual([
        { path: '/pics/a.png', name: 'a.png', size: 10 },
        { path: '/pics/sub/b.webp', name: 'b.webp', size: 20 },
      ]);
    });

    it('returns an empty array when the selection is empty', async () => {
      mocks.open.mockResolvedValue([]);
      await expect(service.pickImages()).resolves.toEqual([]);
    });
  });

  describe('describePaths', () => {
    it('returns an empty array for no paths', async () => {
      await expect(service.describePaths([])).resolves.toEqual([]);
    });

    it('stats each path and derives the file name', async () => {
      sizes['/drop/one.jpg'] = 111;
      sizes['/drop/two.png'] = 222;
      const out = await service.describePaths(['/drop/one.jpg', '/drop/two.png']);
      expect(out).toEqual([
        { path: '/drop/one.jpg', name: 'one.jpg', size: 111 },
        { path: '/drop/two.png', name: 'two.png', size: 222 },
      ]);
      expect(mocks.stat).toHaveBeenCalledWith('/drop/one.jpg');
      expect(mocks.stat).toHaveBeenCalledWith('/drop/two.png');
    });

    it('derives the name from Windows style paths', async () => {
      sizes['C:\\Users\\me\\pic.webp'] = 5;
      const out = await service.describePaths(['C:\\Users\\me\\pic.webp']);
      expect(out).toEqual([{ path: 'C:\\Users\\me\\pic.webp', name: 'pic.webp', size: 5 }]);
    });

    it('describes non-image paths faithfully when it returns them (the store rejects them)', async () => {
      sizes['/drop/ok.jpg'] = 1;
      sizes['/drop/notes.txt'] = 2;
      const out = await service.describePaths(['/drop/ok.jpg', '/drop/notes.txt']);
      expect(out).toContainEqual({ path: '/drop/ok.jpg', name: 'ok.jpg', size: 1 });
      const txt = out.find((f) => f.path === '/drop/notes.txt');
      if (txt) {
        expect(txt).toEqual({ path: '/drop/notes.txt', name: 'notes.txt', size: 2 });
      }
    });
  });

  describe('pickFolder', () => {
    it('returns null when cancelled', async () => {
      mocks.open.mockResolvedValue(null);
      await expect(service.pickFolder()).resolves.toBeNull();
    });

    it('returns the selected folder and opens a directory dialog', async () => {
      mocks.open.mockResolvedValue('/Users/me/out');
      await expect(service.pickFolder()).resolves.toBe('/Users/me/out');
      const options = mocks.open.mock.calls[0][0];
      expect(options.directory).toBe(true);
      expect(options.multiple).not.toBe(true);
    });
  });

  describe('readFile', () => {
    it('returns the bytes from the fs plugin', async () => {
      const bytes = new Uint8Array([1, 2, 3]);
      mocks.readFile.mockResolvedValue(bytes);
      await expect(service.readFile('/pics/a.jpg')).resolves.toEqual(bytes);
      expect(mocks.readFile).toHaveBeenCalledWith('/pics/a.jpg');
    });

    it('propagates plugin errors', async () => {
      mocks.readFile.mockRejectedValue(new Error('forbidden path'));
      await expect(service.readFile('/x')).rejects.toThrow('forbidden path');
    });
  });

  describe('writeFile', () => {
    it('writes the bytes through the fs plugin', async () => {
      const bytes = new Uint8Array([9, 8, 7]);
      await service.writeFile('/out/a.jpg', bytes);
      expect(mocks.writeFile).toHaveBeenCalledTimes(1);
      expect(mocks.writeFile.mock.calls[0][0]).toBe('/out/a.jpg');
      expect(mocks.writeFile.mock.calls[0][1]).toEqual(bytes);
    });

    it('propagates plugin errors', async () => {
      mocks.writeFile.mockRejectedValue(new Error('disk full'));
      await expect(service.writeFile('/out/a.jpg', new Uint8Array(1))).rejects.toThrow('disk full');
    });
  });

  describe('exists', () => {
    it('returns the plugin answer', async () => {
      mocks.exists.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      await expect(service.exists('/out/a.jpg')).resolves.toBe(true);
      await expect(service.exists('/out/b.jpg')).resolves.toBe(false);
      expect(mocks.exists).toHaveBeenNthCalledWith(1, '/out/a.jpg');
      expect(mocks.exists).toHaveBeenNthCalledWith(2, '/out/b.jpg');
    });
  });

  describe('joinPath', () => {
    it('joins directory and name through the path API', async () => {
      await expect(service.joinPath('/out', 'a.jpg')).resolves.toBe('/out/a.jpg');
      expect(mocks.join).toHaveBeenCalledWith('/out', 'a.jpg');
    });
  });

  describe('openFolder', () => {
    it('reveals the folder through the opener plugin', async () => {
      await service.openFolder('/out');
      expect(mocks.revealItemInDir).toHaveBeenCalledWith('/out');
    });

    it('propagates opener errors', async () => {
      mocks.revealItemInDir.mockRejectedValue(new Error('cannot open'));
      await expect(service.openFolder('/out')).rejects.toThrow('cannot open');
    });
  });
});
