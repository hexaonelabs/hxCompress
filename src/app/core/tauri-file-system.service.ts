import { Injectable } from '@angular/core';
import { join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { exists, readFile, stat, writeFile } from '@tauri-apps/plugin-fs';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { FileSystem } from './file-system.service';
import { PickedFile } from './models';

/**
 * Tauri implementation of `FileSystem`. The ONLY file allowed to import
 * `@tauri-apps/plugin-dialog`, `@tauri-apps/plugin-fs`, `@tauri-apps/plugin-opener`
 * and `@tauri-apps/api/path`.
 */
@Injectable({ providedIn: 'root' })
export class TauriFileSystemService implements FileSystem {
  async pickImages(): Promise<PickedFile[]> {
    const selected = await open({
      multiple: true,
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (selected === null) {
      return [];
    }
    return this.describePaths(Array.isArray(selected) ? selected : [selected]);
  }

  describePaths(paths: string[]): Promise<PickedFile[]> {
    return Promise.all(
      paths.map(async (path) => ({
        path,
        name: path.split(/[\\/]/).pop() ?? path,
        size: (await stat(path)).size,
      })),
    );
  }

  async pickFolder(): Promise<string | null> {
    const selected = await open({ directory: true });
    return typeof selected === 'string' ? selected : null;
  }

  readFile(path: string): Promise<Uint8Array> {
    return readFile(path);
  }

  writeFile(path: string, bytes: Uint8Array): Promise<void> {
    return writeFile(path, bytes);
  }

  exists(path: string): Promise<boolean> {
    return exists(path);
  }

  joinPath(dir: string, name: string): Promise<string> {
    return join(dir, name);
  }

  openFolder(path: string): Promise<void> {
    return revealItemInDir(path);
  }
}
