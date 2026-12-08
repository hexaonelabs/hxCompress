/*
 * Init script injected into the page BEFORE the Angular app boots (page.addInitScript).
 * It replaces the Tauri runtime with an in-memory mock so the front end runs in a plain browser:
 *  - window.__TAURI_INTERNALS__ (invoke, transformCallback, unregisterCallback, convertFileSrc, metadata)
 *  - window.__TAURI_EVENT_PLUGIN_INTERNALS__ (unregisterListener)
 *  - an in-memory virtual file system seeded with images generated on a canvas at runtime
 *
 * IPC commands handled (verified against @tauri-apps/api 2.12, plugin-fs 2.7, plugin-dialog 2.8,
 * plugin-opener 2):
 *  - plugin:dialog|open        { options: { directory?, multiple?, filters? } }
 *  - plugin:fs|read_file       { path }                  -> ArrayBuffer
 *  - plugin:fs|write_file      body = bytes, headers.path = encodeURIComponent(path)
 *  - plugin:fs|exists          { path }                  -> boolean
 *  - plugin:fs|stat            { path }                  -> FileInfo-like object
 *  - plugin:opener|reveal_item_in_dir { paths }
 *  - plugin:path|join          { paths }                 -> string
 *  - plugin:event|listen / unlisten (drag and drop events are only registered, never fired)
 *
 * Test hooks exposed on window.__TAURI_MOCK__: written(), calls(), emit(event, payload).
 */
(() => {
  const PICTURES = '/Users/demo/Pictures';
  const DESTINATION = '/Users/demo/Pictures/Compressed';

  // ---- Fixture generation (deterministic, in the page, no binary files in the repo) ----
  function rng(seed) {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function addNoise(ctx, w, h, amount, seed) {
    const random = rng(seed);
    const image = ctx.getImageData(0, 0, w, h);
    const px = image.data;
    for (let i = 0; i < px.length; i += 4) {
      const n = (random() - 0.5) * amount;
      px[i] += n;
      px[i + 1] += n;
      px[i + 2] += n;
    }
    ctx.putImageData(image, 0, 0);
  }

  function drawLandscape(ctx, w, h, hue, seed) {
    const random = rng(seed);
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.7);
    sky.addColorStop(0, `hsl(${hue}, 70%, 28%)`);
    sky.addColorStop(0.55, `hsl(${(hue + 25) % 360}, 85%, 58%)`);
    sky.addColorStop(1, `hsl(${(hue + 45) % 360}, 95%, 78%)`);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const sun = ctx.createRadialGradient(w * 0.7, h * 0.42, 10, w * 0.7, h * 0.42, h * 0.3);
    sun.addColorStop(0, 'rgba(255,250,220,1)');
    sun.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);
    for (let layer = 0; layer < 4; layer++) {
      const base = h * (0.5 + layer * 0.12);
      ctx.fillStyle = `hsl(${(hue + 200 + layer * 12) % 360}, ${40 - layer * 5}%, ${34 - layer * 7}%)`;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += w / 60) {
        ctx.lineTo(x, base - random() * h * 0.16 - Math.sin(x / (w / 7) + layer) * h * 0.05);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }
  }

  async function makeJpeg() {
    const w = 2400;
    const h = 1600;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    drawLandscape(ctx, w, h, 12, 1);
    addNoise(ctx, w, h, 44, 11);
    return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.97 });
  }

  async function makePng() {
    const w = 1600;
    const h = 1000;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0f172a');
    bg.addColorStop(1, '#7c3aed');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    const random = rng(2);
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `hsla(${Math.floor(random() * 360)}, 80%, 60%, 0.55)`;
      ctx.beginPath();
      ctx.arc(random() * w, random() * h, 30 + random() * 150, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = 'bold 190px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Graphic', w / 2, h / 2 + 60);
    addNoise(ctx, w, h, 18, 22);
    return canvas.convertToBlob({ type: 'image/png' });
  }

  async function makeWebp() {
    const w = 2000;
    const h = 1334;
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    drawLandscape(ctx, w, h, 170, 3);
    addNoise(ctx, w, h, 36, 33);
    return canvas.convertToBlob({ type: 'image/webp', quality: 0.95 });
  }

  /** path -> Uint8Array, filled once on first use. */
  const files = new Map();
  const written = new Map();
  const callLog = [];
  const IMAGE_PATHS = [
    `${PICTURES}/sunset-mountains.jpg`,
    `${PICTURES}/poster-graphic.png`,
    `${PICTURES}/glacier-valley.webp`,
  ];

  let seeded = null;
  function seed() {
    seeded ??= (async () => {
      const blobs = await Promise.all([makeJpeg(), makePng(), makeWebp()]);
      for (let i = 0; i < blobs.length; i++) {
        files.set(IMAGE_PATHS[i], new Uint8Array(await blobs[i].arrayBuffer()));
      }
    })();
    return seeded;
  }

  function toArrayBuffer(bytes) {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }

  // ---- Callbacks and events ----
  const callbacks = new Map();
  const listeners = new Map();
  function registerCallback(callback, once) {
    const id = crypto.getRandomValues(new Uint32Array(1))[0];
    callbacks.set(id, (data) => {
      if (once) callbacks.delete(id);
      return callback && callback(data);
    });
    return id;
  }

  // ---- IPC ----
  async function invoke(cmd, args, options) {
    callLog.push(cmd);
    switch (cmd) {
      case 'plugin:dialog|open': {
        const dialogOptions = (args && args.options) || {};
        if (dialogOptions.directory) return DESTINATION;
        return dialogOptions.multiple ? [...IMAGE_PATHS] : IMAGE_PATHS[0];
      }
      case 'plugin:fs|stat': {
        await seed();
        const bytes = files.get(args.path) ?? written.get(args.path);
        if (!bytes) throw new Error(`stat: no such file ${args.path}`);
        return {
          isFile: true,
          isDirectory: false,
          isSymlink: false,
          size: bytes.byteLength,
          mtime: null,
          atime: null,
          birthtime: null,
          readonly: false,
          fileAttributes: null,
          dev: null,
          ino: null,
          mode: null,
          nlink: null,
          uid: null,
          gid: null,
          rdev: null,
          blksize: null,
          blocks: null,
        };
      }
      case 'plugin:fs|read_file': {
        await seed();
        const bytes = files.get(args.path) ?? written.get(args.path);
        if (!bytes) throw new Error(`read_file: no such file ${args.path}`);
        return toArrayBuffer(bytes);
      }
      case 'plugin:fs|exists':
        await seed();
        return files.has(args.path) || written.has(args.path);
      case 'plugin:fs|write_file': {
        const path = decodeURIComponent(options.headers.path);
        const body = args instanceof ArrayBuffer ? new Uint8Array(args) : new Uint8Array(args.buffer ?? args);
        written.set(path, new Uint8Array(body));
        return null;
      }
      case 'plugin:path|join':
        return args.paths.join('/').replace(/\/{2,}/g, '/');
      case 'plugin:opener|reveal_item_in_dir':
        return null;
      case 'plugin:event|listen': {
        const list = listeners.get(args.event) ?? [];
        list.push(args.handler);
        listeners.set(args.event, list);
        return args.handler;
      }
      case 'plugin:event|unlisten': {
        const list = listeners.get(args.event) ?? [];
        const index = list.indexOf(args.eventId);
        if (index !== -1) list.splice(index, 1);
        callbacks.delete(args.eventId);
        return null;
      }
      default:
        throw new Error(`Unmocked Tauri command: ${cmd}`);
    }
  }

  window.__TAURI_INTERNALS__ = {
    invoke,
    transformCallback: registerCallback,
    unregisterCallback: (id) => callbacks.delete(id),
    runCallback: (id, data) => callbacks.get(id)?.(data),
    callbacks,
    convertFileSrc: (path, protocol = 'asset') => `${protocol}://localhost/${encodeURIComponent(path)}`,
    metadata: {
      currentWindow: { label: 'main' },
      currentWebview: { windowLabel: 'main', label: 'main' },
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener: (_event, id) => callbacks.delete(id),
  };

  window.__TAURI_MOCK__ = {
    /** Files written through plugin:fs|write_file: [{ path, size }]. */
    written: () => [...written.entries()].map(([path, bytes]) => ({ path, size: bytes.byteLength })),
    /** Sizes of the generated source images: [{ path, size }]. */
    sources: async () => {
      await seed();
      return [...files.entries()].map(([path, bytes]) => ({ path, size: bytes.byteLength }));
    },
    calls: () => [...callLog],
    emit: (event, payload) => {
      for (const id of listeners.get(event) ?? []) {
        callbacks.get(id)?.({ event, id, payload });
      }
    },
  };
})();
