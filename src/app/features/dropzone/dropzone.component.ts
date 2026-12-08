import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { DRAG_DROP } from '../../core/drag-drop.service';
import { CompressionStore } from '../../state/compression.store';

/** "Add images" button, OS drag-and-drop (path based, via DRAG_DROP) and rejected-file messages. */
@Component({
  selector: 'app-dropzone',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.dragging]': 'dragging()' },
  template: `
    <section aria-label="Add images" data-testid="dropzone" class="dropzone">
      <p>Drop JPEG, PNG or WebP images here</p>
      <button type="button" class="primary" (click)="onAddClick()">Add images</button>
      @if (store.rejected().length > 0) {
        <div role="alert" data-testid="rejected-message" class="notice">
          <ul>
            @for (file of store.rejected(); track $index) {
              <li>{{ file.name }}: {{ file.reason }}</li>
            }
          </ul>
        </div>
      }
    </section>
  `,
})
export class DropzoneComponent implements OnInit {
  protected readonly store = inject(CompressionStore);
  private readonly dragDrop = inject(DRAG_DROP);
  private readonly destroyRef = inject(DestroyRef);

  /** True while files hover over the window. */
  readonly dragging = signal(false);

  ngOnInit(): void {
    let destroyed = false;
    let unlisten: (() => void) | null = null;
    this.destroyRef.onDestroy(() => {
      destroyed = true;
      unlisten?.();
    });
    // Wrapped so a synchronous failure (e.g. running in a plain browser, outside Tauri) is tolerated.
    new Promise<() => void>((resolve) =>
      resolve(
        this.dragDrop.listen({
          hover: (active) => this.dragging.set(active),
          drop: (paths) => void this.onDropPaths(paths),
        }),
      ),
    )
      .then((fn) => {
        if (destroyed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => undefined);
  }

  onAddClick(): Promise<void> {
    return this.store.addImages();
  }

  /** Handles a drop of absolute paths. */
  onDropPaths(paths: string[]): Promise<void> {
    return this.store.addPaths(paths);
  }
}
