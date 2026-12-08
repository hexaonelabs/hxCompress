import { InjectionToken, inject } from '@angular/core';
import { TauriFileSystemService } from './tauri-file-system.service';
import { PickedFile } from './models';

/**
 * File access contract. The only implementation that imports Tauri plugins is
 * `TauriFileSystemService`. Tests provide a fake through `FILE_SYSTEM`.
 */
export interface FileSystem {
  /** Native multi-file picker filtered to jpg/jpeg/png/webp. Empty array on cancel. */
  pickImages(): Promise<PickedFile[]>;
  /** Stats absolute paths (e.g. from a drag-drop event) into PickedFile entries. */
  describePaths(paths: string[]): Promise<PickedFile[]>;
  /** Native folder picker. `null` on cancel. */
  pickFolder(): Promise<string | null>;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, bytes: Uint8Array): Promise<void>;
  exists(path: string): Promise<boolean>;
  /** Joins a directory and a file name with the platform separator. */
  joinPath(dir: string, name: string): Promise<string>;
  /** Reveals/opens the folder in the OS file manager. */
  openFolder(path: string): Promise<void>;
}

export const FILE_SYSTEM = new InjectionToken<FileSystem>('FILE_SYSTEM', {
  providedIn: 'root',
  factory: () => inject(TauriFileSystemService),
});
