import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { formatBytes } from '../../core/format.util';
import { ImageItem } from '../../core/models';
import { CompressionStore } from '../../state/compression.store';

/** Queue list: selection, remove, size and status per item. */
@Component({
  selector: 'app-file-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Queue">
      @if (store.items().length === 0) {
        <p data-testid="empty-state" class="muted">No images yet</p>
      }
      <ul aria-label="Images" class="file-list">
        @for (item of store.items(); track item.id) {
          <li data-testid="file-item" class="file-item">
            <button
              type="button"
              class="file-select"
              [attr.aria-pressed]="store.selectedId() === item.id"
              (click)="onSelect(item.id)"
            >
              {{ item.name }}
            </button>
            <span data-testid="file-size" class="muted">{{ sizeLabel(item) }}</span>
            <span data-testid="file-status" class="status" [attr.data-status]="item.status">{{
              statusLabel(item)
            }}</span>
            <button
              type="button"
              class="file-remove"
              [attr.aria-label]="'Remove ' + item.name"
              [disabled]="item.status === 'compressing'"
              (click)="onRemove(item.id)"
            >
              &times;
            </button>
          </li>
        }
      </ul>
    </section>
  `,
})
export class FileListComponent {
  protected readonly store = inject(CompressionStore);

  protected sizeLabel(item: ImageItem): string {
    const before = formatBytes(item.size);
    return item.outputSize === undefined ? before : `${before} → ${formatBytes(item.outputSize)}`;
  }

  protected statusLabel(item: ImageItem): string {
    switch (item.status) {
      case 'pending':
        return 'Pending';
      case 'compressing':
        return 'Compressing';
      case 'done':
        return 'Done';
      case 'skipped':
        return 'Skipped (no gain)';
      case 'error':
        return `Error: ${item.error ?? 'Unknown error'}`;
    }
  }

  onSelect(id: string): void {
    this.store.select(id);
  }

  onRemove(id: string): void {
    this.store.remove(id);
  }
}
