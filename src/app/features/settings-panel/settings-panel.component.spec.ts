import '@testing-library/jest-dom/vitest';
import { signal } from '@angular/core';
import { fireEvent, render, screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import {
  BatchProgress,
  BatchSummary,
  CompressionSettings,
  DEFAULT_SETTINGS,
  EncoderSupport,
  ImageItem,
} from '../../core/models';
import { CompressionStore } from '../../state/compression.store';
import { SettingsPanelComponent } from './settings-panel.component';

const EMPTY_SUMMARY: BatchSummary = {
  done: 0,
  skipped: 0,
  failed: 0,
  totalBefore: 0,
  totalAfter: 0,
  savedBytes: 0,
  savedPercent: 0,
};

function pendingItem(): ImageItem {
  return {
    id: 'img-1',
    path: '/p/a.jpg',
    name: 'a.jpg',
    size: 1000,
    mimeType: 'image/jpeg',
    status: 'pending',
  };
}

async function setup(init: Partial<{
  settings: CompressionSettings;
  encoderSupport: EncoderSupport | null;
  destination: string | null;
  items: ImageItem[];
  canCompress: boolean;
  running: boolean;
  progress: BatchProgress;
  summary: BatchSummary;
}> = {}) {
  const store = {
    settings: signal<CompressionSettings>(init.settings ?? { ...DEFAULT_SETTINGS }),
    encoderSupport: signal<EncoderSupport | null>(init.encoderSupport ?? null),
    destination: signal<string | null>(init.destination ?? null),
    items: signal<ImageItem[]>(init.items ?? []),
    canCompress: signal(init.canCompress ?? false),
    running: signal(init.running ?? false),
    progress: signal<BatchProgress>(init.progress ?? { total: 0, completed: 0, currentId: null }),
    summary: signal<BatchSummary>(init.summary ?? EMPTY_SUMMARY),
    updateSettings: vi.fn(),
    chooseDestination: vi.fn(() => Promise.resolve()),
    compressAll: vi.fn(() => Promise.resolve()),
    openDestination: vi.fn(() => Promise.resolve()),
  };
  const view = await render(SettingsPanelComponent, {
    providers: [{ provide: CompressionStore, useValue: store }],
  });
  return { store, ...view };
}

describe('SettingsPanelComponent', () => {
  describe('controls bound to settings', () => {
    it('renders labelled controls', async () => {
      await setup();
      expect(screen.getByLabelText('Quality')).toBeInTheDocument();
      expect(screen.getByLabelText('Max width (px)')).toBeInTheDocument();
      expect(screen.getByLabelText('Max height (px)')).toBeInTheDocument();
      expect(screen.getByLabelText('Output format')).toBeInTheDocument();
    });

    it('configures the quality slider 0..1 step 0.05 with the stored value', async () => {
      await setup({ settings: { ...DEFAULT_SETTINGS, quality: 0.6 } });
      const slider = screen.getByLabelText('Quality') as HTMLInputElement;
      expect(slider.type).toBe('range');
      expect(slider).toHaveAttribute('min', '0');
      expect(slider).toHaveAttribute('max', '1');
      expect(slider).toHaveAttribute('step', '0.05');
      expect(Number(slider.value)).toBe(0.6);
    });

    it('displays the quality value', async () => {
      await setup({ settings: { ...DEFAULT_SETTINGS, quality: 0.65 } });
      expect(screen.getByTestId('quality-value')).toHaveTextContent(/0\.65|65/);
    });

    it('binds max width and max height (empty when null)', async () => {
      await setup({ settings: { ...DEFAULT_SETTINGS, maxWidth: 1200, maxHeight: null } });
      expect((screen.getByLabelText('Max width (px)') as HTMLInputElement).value).toBe('1200');
      expect((screen.getByLabelText('Max height (px)') as HTMLInputElement).value).toBe('');
    });

    it('binds the format select', async () => {
      await setup({ settings: { ...DEFAULT_SETTINGS, format: 'image/webp' } });
      expect((screen.getByLabelText('Output format') as HTMLSelectElement).value).toBe(
        'image/webp',
      );
    });
  });

  describe('updating settings', () => {
    it('sends the quality as a number', async () => {
      const { store } = await setup();
      fireEvent.input(screen.getByLabelText('Quality'), { target: { value: '0.5' } });
      expect(store.updateSettings).toHaveBeenCalledWith({ quality: 0.5 });
    });

    it('sends max width and max height as numbers', async () => {
      const { store } = await setup();
      fireEvent.input(screen.getByLabelText('Max width (px)'), { target: { value: '1920' } });
      expect(store.updateSettings).toHaveBeenLastCalledWith({ maxWidth: 1920 });
      fireEvent.input(screen.getByLabelText('Max height (px)'), { target: { value: '1080' } });
      expect(store.updateSettings).toHaveBeenLastCalledWith({ maxHeight: 1080 });
    });

    it('sends null when a limit is emptied', async () => {
      const { store } = await setup({ settings: { ...DEFAULT_SETTINGS, maxWidth: 800 } });
      fireEvent.input(screen.getByLabelText('Max width (px)'), { target: { value: '' } });
      expect(store.updateSettings).toHaveBeenLastCalledWith({ maxWidth: null });
    });

    it('sends the selected format', async () => {
      const { store } = await setup();
      await userEvent.selectOptions(screen.getByLabelText('Output format'), 'JPEG');
      expect(store.updateSettings).toHaveBeenLastCalledWith({ format: 'image/jpeg' });
    });
  });

  describe('format options', () => {
    it('lists Same as source, JPEG, PNG and WebP', async () => {
      await setup();
      const options = screen.getAllByRole('option').map((o) => o.textContent?.trim());
      expect(options).toEqual(['Same as source', 'JPEG', 'PNG', 'WebP']);
    });

    it('disables unsupported formats and suffixes them with " (unsupported)"', async () => {
      await setup({ encoderSupport: { jpeg: true, png: true, webp: false } });
      const webp = screen.getByRole('option', { name: 'WebP (unsupported)' });
      expect(webp).toBeDisabled();
      expect(webp.textContent?.trim()).toBe('WebP (unsupported)');
      expect(screen.getByRole('option', { name: 'JPEG' })).toBeEnabled();
      expect(screen.getByRole('option', { name: 'PNG' })).toBeEnabled();
      expect(screen.getByRole('option', { name: 'Same as source' })).toBeEnabled();
    });

    it('marks every unsupported format', async () => {
      await setup({ encoderSupport: { jpeg: false, png: false, webp: false } });
      expect(screen.getByRole('option', { name: 'JPEG (unsupported)' })).toBeDisabled();
      expect(screen.getByRole('option', { name: 'PNG (unsupported)' })).toBeDisabled();
      expect(screen.getByRole('option', { name: 'WebP (unsupported)' })).toBeDisabled();
    });

    it('shows the PNG hint only when the format is PNG', async () => {
      const { store, fixture } = await setup();
      expect(screen.queryByTestId('png-hint')).not.toBeInTheDocument();
      store.settings.set({ ...DEFAULT_SETTINGS, format: 'image/png' });
      fixture.detectChanges();
      expect(screen.getByTestId('png-hint')).toHaveTextContent(/quality/i);
    });
  });

  describe('destination', () => {
    it('shows "No folder selected" without destination', async () => {
      await setup();
      expect(screen.getByTestId('destination')).toHaveTextContent('No folder selected');
    });

    it('shows the current destination', async () => {
      await setup({ destination: '/Users/me/out' });
      expect(screen.getByTestId('destination')).toHaveTextContent('/Users/me/out');
    });

    it('opens the folder picker through the store', async () => {
      const { store } = await setup();
      await userEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
      expect(store.chooseDestination).toHaveBeenCalledTimes(1);
    });
  });

  describe('compress button', () => {
    it('is disabled unless store.canCompress()', async () => {
      const { store, fixture } = await setup({ canCompress: false });
      const button = screen.getByRole('button', { name: 'Compress' });
      expect(button).toBeDisabled();
      store.canCompress.set(true);
      fixture.detectChanges();
      expect(button).toBeEnabled();
    });

    it('does not call compressAll when disabled', async () => {
      const { store } = await setup({ canCompress: false });
      await userEvent.click(screen.getByRole('button', { name: 'Compress' }));
      expect(store.compressAll).not.toHaveBeenCalled();
    });

    it('calls compressAll on click and on keyboard activation', async () => {
      const { store } = await setup({ canCompress: true, destination: '/out', items: [pendingItem()] });
      const button = screen.getByRole('button', { name: 'Compress' });
      await userEvent.click(button);
      expect(store.compressAll).toHaveBeenCalledTimes(1);
      button.focus();
      await userEvent.keyboard('{Enter}');
      expect(store.compressAll).toHaveBeenCalledTimes(2);
    });

    it('explains the missing destination', async () => {
      await setup({ canCompress: false, destination: null, items: [pendingItem()] });
      expect(screen.getByTestId('compress-hint')).toHaveTextContent(/folder/i);
    });

    it('explains the missing images', async () => {
      await setup({ canCompress: false, destination: '/out', items: [] });
      expect(screen.getByTestId('compress-hint')).toHaveTextContent(/image/i);
    });

    it('hides the hint when compression is possible', async () => {
      await setup({ canCompress: true, destination: '/out', items: [pendingItem()] });
      expect(screen.queryByTestId('compress-hint')).not.toBeInTheDocument();
    });
  });

  describe('progress and summary', () => {
    it('exposes a polite status live region', async () => {
      await setup();
      const live = screen.getByTestId('progress-live');
      expect(live).toHaveAttribute('role', 'status');
      expect(live).toHaveAttribute('aria-live', 'polite');
    });

    it('announces the item being processed while running', async () => {
      await setup({
        running: true,
        progress: { total: 5, completed: 1, currentId: 'img-2' },
      });
      expect(screen.getByTestId('progress-live')).toHaveTextContent('Compressing 2 of 5');
    });

    it('announces a final sentence once the batch is complete', async () => {
      await setup({
        running: false,
        progress: { total: 3, completed: 3, currentId: null },
        summary: { ...EMPTY_SUMMARY, done: 2, failed: 1 },
      });
      const text = screen.getByTestId('progress-live').textContent ?? '';
      expect(text.trim().length).toBeGreaterThan(0);
      expect(text).not.toMatch(/Compressing \d+ of/);
    });

    it('is empty before any batch', async () => {
      await setup();
      expect(screen.getByTestId('progress-live').textContent?.trim()).toBe('');
    });

    it('renders counts, saved bytes and percent in the summary', async () => {
      await setup({
        progress: { total: 4, completed: 4, currentId: null },
        summary: {
          done: 2,
          skipped: 1,
          failed: 1,
          totalBefore: 3 * 1024 * 1024,
          totalAfter: 1024 * 1024,
          savedBytes: 2 * 1024 * 1024,
          savedPercent: 66.7,
        },
      });
      const summary = screen.getByTestId('summary');
      expect(summary).toHaveTextContent(/2\s+done/i);
      expect(summary).toHaveTextContent(/1\s+skipped/i);
      expect(summary).toHaveTextContent(/1\s+failed/i);
      expect(summary).toHaveTextContent('3.0 MB');
      expect(summary).toHaveTextContent('1.0 MB');
      expect(summary).toHaveTextContent('2.0 MB');
      expect(summary).toHaveTextContent('66.7%');
    });
  });

  describe('open folder', () => {
    it('is hidden before anything was written', async () => {
      await setup({ destination: '/out' });
      expect(screen.queryByRole('button', { name: 'Open folder' })).not.toBeInTheDocument();
    });

    it('opens the destination once files were written', async () => {
      const { store } = await setup({
        destination: '/out',
        summary: { ...EMPTY_SUMMARY, done: 1, totalBefore: 10, totalAfter: 5, savedBytes: 5 },
      });
      await userEvent.click(screen.getByRole('button', { name: 'Open folder' }));
      expect(store.openDestination).toHaveBeenCalledTimes(1);
    });
  });
});
