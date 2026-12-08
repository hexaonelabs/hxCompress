import { Injectable } from '@angular/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { DragDropHandlers, DragDropSource } from './drag-drop.service';

/**
 * Tauri implementation of `DragDropSource`. With `tauri-file-system.service.ts`, one of the
 * two files allowed to import Tauri APIs.
 */
@Injectable({ providedIn: 'root' })
export class TauriDragDropService implements DragDropSource {
  listen(handlers: DragDropHandlers): Promise<() => void> {
    return getCurrentWebview().onDragDropEvent((event) => {
      const payload = event.payload;
      switch (payload.type) {
        case 'enter':
        case 'over':
          handlers.hover(true);
          break;
        case 'leave':
          handlers.hover(false);
          break;
        case 'drop':
          handlers.hover(false);
          handlers.drop(payload.paths);
          break;
      }
    });
  }
}
