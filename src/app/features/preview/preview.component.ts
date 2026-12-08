import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { formatBytes } from '../../core/format.util';
import { CompressionStore } from '../../state/compression.store';

/** Before/after panes with sizes, saved percentage and notices. */
@Component({
  selector: 'app-preview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = store.preview();
    <section aria-label="Preview" class="preview">
      <p role="status" data-testid="preview-status" class="muted">{{ message() }}</p>
      @if (p.status === 'error') {
        <p role="alert" data-testid="preview-error" class="notice">{{ p.error }}</p>
      }
      @if (p.noGain && p.status === 'ready') {
        <p data-testid="no-gain-notice" class="notice">
          The result is not smaller than the original, so the original file will be kept.
        </p>
      }
      @if (p.fallback; as fb) {
        <p role="alert" data-testid="fallback-warning" class="notice">
          Requested {{ fb.requested }} but the encoder produced {{ fb.actual }}
        </p>
      }
      <div class="panes">
        <figure aria-label="Original">
          @if (p.status === 'ready' && p.originalUrl) {
            <img [src]="p.originalUrl" alt="Original image" />
          }
          <figcaption>
            Original
            <span data-testid="original-size">{{ p.status === 'idle' ? '' : bytes(p.originalSize) }}</span>
          </figcaption>
        </figure>
        <figure aria-label="Compressed">
          @if (p.status === 'ready' && p.compressedUrl) {
            <img [src]="p.compressedUrl" alt="Compressed image" />
          }
          <figcaption>
            Compressed
            <span data-testid="compressed-size">{{ p.status === 'ready' ? bytes(p.compressedSize) : '' }}</span>
            <span data-testid="saved-percent" class="accent">{{ saved() }}</span>
          </figcaption>
        </figure>
      </div>
    </section>
  `,
})
export class PreviewComponent {
  protected readonly store = inject(CompressionStore);
  protected readonly bytes = formatBytes;

  protected readonly message = computed(() => {
    switch (this.store.preview().status) {
      case 'idle':
        return 'Select an image to preview';
      case 'loading':
        return 'Generating preview...';
      default:
        return '';
    }
  });

  protected readonly saved = computed(() => {
    const p = this.store.preview();
    if (p.status !== 'ready') {
      return '';
    }
    return p.savedPercent < 0 ? `${p.savedPercent}%` : `${p.savedPercent}% saved`;
  });
}
