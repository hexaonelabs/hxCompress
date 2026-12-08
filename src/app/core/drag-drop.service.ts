import { InjectionToken, inject } from '@angular/core';
import { TauriDragDropService } from './tauri-drag-drop.service';

export interface DragDropHandlers {
  /** Called with absolute paths when files are dropped on the window. */
  drop: (paths: string[]) => void;
  /** Called with true when files hover over the window, false when they leave or drop. */
  hover: (active: boolean) => void;
}

/** OS drag-and-drop source (Tauri path based events, see ADR-002). */
export interface DragDropSource {
  /** Starts listening; resolves with an unlisten function. */
  listen(handlers: DragDropHandlers): Promise<() => void>;
}

/** Default is the Tauri implementation; tests provide a fake that captures the handlers. */
export const DRAG_DROP = new InjectionToken<DragDropSource>('DRAG_DROP', {
  providedIn: 'root',
  factory: () => inject(TauriDragDropService),
});
