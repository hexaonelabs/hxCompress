import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { FILE_SYSTEM } from './core/file-system.service';
import { TauriFileSystemService } from './core/tauri-file-system.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: FILE_SYSTEM, useExisting: TauriFileSystemService },
  ],
};
