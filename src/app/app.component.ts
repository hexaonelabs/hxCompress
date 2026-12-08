import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { DropzoneComponent } from './features/dropzone/dropzone.component';
import { FileListComponent } from './features/file-list/file-list.component';
import { PreviewComponent } from './features/preview/preview.component';
import { SettingsPanelComponent } from './features/settings-panel/settings-panel.component';
import { CompressionStore } from './state/compression.store';

/** Layout shell only: files (left), preview (center), settings (right). */
@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DropzoneComponent, FileListComponent, PreviewComponent, SettingsPanelComponent],
  template: `
    <header><h1>hxCompress</h1></header>
    <main>
      <aside aria-label="Files" data-testid="area-files">
        <app-dropzone />
        <app-file-list />
      </aside>
      <section aria-label="Preview area" data-testid="area-preview">
        <app-preview />
      </section>
      <aside aria-label="Options" data-testid="area-settings">
        <app-settings-panel />
      </aside>
    </main>
  `,
})
export class AppComponent implements OnInit {
  private readonly store = inject(CompressionStore);

  ngOnInit(): void {
    this.store.init().catch(() => undefined);
  }
}
