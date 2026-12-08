import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { formatBytes } from '../../core/format.util';
import { OutputFormat } from '../../core/models';
import { CompressionStore } from '../../state/compression.store';

interface FormatOption {
  value: OutputFormat;
  label: string;
}

const FORMAT_OPTIONS: readonly FormatOption[] = [
  { value: 'source', label: 'Same as source' },
  { value: 'image/jpeg', label: 'JPEG' },
  { value: 'image/png', label: 'PNG' },
  { value: 'image/webp', label: 'WebP' },
];

/** Quality, size limits, format, destination, Compress action, progress and summary. */
@Component({
  selector: 'app-settings-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section aria-label="Settings" class="settings">
      <div class="field">
        <label for="quality">Quality</label>
        <input
          id="quality"
          type="range"
          min="0"
          max="1"
          step="0.05"
          [value]="store.settings().quality"
          (input)="onQualityInput($event)"
        />
        <output data-testid="quality-value" for="quality">{{ store.settings().quality }}</output>
      </div>

      <div class="field">
        <label for="max-width">Max width (px)</label>
        <input
          id="max-width"
          type="number"
          min="1"
          [value]="store.settings().maxWidth ?? ''"
          (input)="onLimitInput('maxWidth', $event)"
        />
      </div>

      <div class="field">
        <label for="max-height">Max height (px)</label>
        <input
          id="max-height"
          type="number"
          min="1"
          [value]="store.settings().maxHeight ?? ''"
          (input)="onLimitInput('maxHeight', $event)"
        />
      </div>

      <div class="field">
        <label for="format">Output format</label>
        <select id="format" (change)="onFormatChange($event)">
          @for (option of formats; track option.value) {
            <option
              [value]="option.value"
              [selected]="option.value === store.settings().format"
              [disabled]="!isSupported(option.value)"
            >{{ option.label }}{{ isSupported(option.value) ? '' : ' (unsupported)' }}</option>
          }
        </select>
        @if (store.settings().format === 'image/png') {
          <p data-testid="png-hint" class="muted">
            PNG is lossless, so quality has no effect. Use a max width or height to reduce its size.
          </p>
        }
      </div>

      <div class="field">
        <button type="button" (click)="onChooseFolder()">Choose folder</button>
        <span data-testid="destination" class="muted">{{
          store.destination() ?? 'No folder selected'
        }}</span>
      </div>

      <button type="button" class="primary" [disabled]="!store.canCompress()" (click)="onCompress()">
        Compress
      </button>
      @if (hint(); as text) {
        <p data-testid="compress-hint" class="muted">{{ text }}</p>
      }

      <div role="status" aria-live="polite" data-testid="progress-live">{{ progressText() }}</div>

      <div data-testid="summary" class="summary">
        @if (hasResults()) {
          @let s = store.summary();
          <p>{{ s.done }} done, {{ s.skipped }} skipped, {{ s.failed }} failed</p>
          <p>
            Before: {{ bytes(s.totalBefore) }}. After: {{ bytes(s.totalAfter) }}.
            <span class="accent">Saved: {{ bytes(s.savedBytes) }} ({{ s.savedPercent }}%)</span>
          </p>
        }
      </div>

      @if (hasWritten() && store.destination()) {
        <button type="button" (click)="onOpenFolder()">Open folder</button>
      }
    </section>
  `,
})
export class SettingsPanelComponent {
  protected readonly store = inject(CompressionStore);
  protected readonly formats = FORMAT_OPTIONS;
  protected readonly bytes = formatBytes;

  protected readonly hasWritten = computed(() => {
    const s = this.store.summary();
    return s.done + s.skipped > 0;
  });

  protected readonly hasResults = computed(() => {
    const s = this.store.summary();
    return s.done + s.skipped + s.failed > 0;
  });

  protected readonly hint = computed(() => {
    if (this.store.canCompress()) {
      return '';
    }
    const noItems = this.store.items().length === 0;
    const noFolder = this.store.destination() === null;
    if (noItems && noFolder) {
      return 'Add images and choose a destination folder.';
    }
    if (noItems) {
      return 'Add at least one image to compress.';
    }
    return noFolder ? 'Choose a destination folder to compress.' : '';
  });

  protected readonly progressText = computed(() => {
    const p = this.store.progress();
    if (p.total === 0) {
      return '';
    }
    if (this.store.running()) {
      return `Compressing ${p.completed + 1} of ${p.total}`;
    }
    const s = this.store.summary();
    return `Finished: ${s.done} done, ${s.skipped} skipped, ${s.failed} failed.`;
  });

  protected isSupported(format: OutputFormat): boolean {
    const support = this.store.encoderSupport();
    switch (format) {
      case 'image/jpeg':
        return support?.jpeg ?? true;
      case 'image/png':
        return support?.png ?? true;
      case 'image/webp':
        return support?.webp ?? true;
      default:
        return true;
    }
  }

  onQualityInput(event: Event): void {
    this.store.updateSettings({ quality: Number((event.target as HTMLInputElement).value) });
  }

  onLimitInput(field: 'maxWidth' | 'maxHeight', event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    this.store.updateSettings({ [field]: raw === '' ? null : Number(raw) });
  }

  onFormatChange(event: Event): void {
    this.store.updateSettings({ format: (event.target as HTMLSelectElement).value as OutputFormat });
  }

  onChooseFolder(): Promise<void> {
    return this.store.chooseDestination();
  }

  onCompress(): Promise<void> {
    return this.store.compressAll();
  }

  onOpenFolder(): Promise<void> {
    return this.store.openDestination();
  }
}
