import '@testing-library/jest-dom/vitest';
import { signal } from '@angular/core';
import { render, screen, within } from '@testing-library/angular';
import { PreviewState } from '../../core/models';
import { CompressionStore } from '../../state/compression.store';
import { PreviewComponent } from './preview.component';

const IDLE: PreviewState = {
  status: 'idle',
  originalUrl: null,
  compressedUrl: null,
  originalSize: 0,
  compressedSize: 0,
  savedPercent: 0,
  noGain: false,
  fallback: null,
  error: null,
};

const READY: PreviewState = {
  ...IDLE,
  status: 'ready',
  originalUrl: 'blob:original',
  compressedUrl: 'blob:compressed',
  originalSize: 1024 * 1024,
  compressedSize: 400 * 1024,
  savedPercent: 60,
};

async function setup(state: PreviewState) {
  const preview = signal<PreviewState>(state);
  const view = await render(PreviewComponent, {
    providers: [{ provide: CompressionStore, useValue: { preview } }],
  });
  return { preview, ...view };
}

describe('PreviewComponent', () => {
  it('shows the idle message and no images', async () => {
    await setup(IDLE);
    expect(screen.getByTestId('preview-status')).toHaveTextContent('Select an image to preview');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows the loading message without images', async () => {
    await setup({ ...IDLE, status: 'loading', originalSize: 1000 });
    expect(screen.getByTestId('preview-status')).toHaveTextContent('Generating preview...');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('exposes the status message as a status live region', async () => {
    await setup(IDLE);
    expect(screen.getByTestId('preview-status')).toHaveAttribute('role', 'status');
  });

  it('renders both figures with images, urls and alt texts when ready', async () => {
    await setup(READY);
    const original = screen.getByRole('figure', { name: 'Original' });
    const compressed = screen.getByRole('figure', { name: 'Compressed' });
    const originalImg = within(original).getByRole('img', { name: 'Original image' });
    const compressedImg = within(compressed).getByRole('img', { name: 'Compressed image' });
    expect(originalImg).toHaveAttribute('src', 'blob:original');
    expect(compressedImg).toHaveAttribute('src', 'blob:compressed');
  });

  it('shows human readable sizes and the saved percentage', async () => {
    await setup(READY);
    expect(screen.getByTestId('original-size')).toHaveTextContent('1.0 MB');
    expect(screen.getByTestId('compressed-size')).toHaveTextContent('400.0 KB');
    expect(screen.getByTestId('saved-percent')).toHaveTextContent('60% saved');
  });

  it('separates the compressed size and the saved percentage with a space', async () => {
    await setup(READY);
    const caption = screen.getByRole('figure', { name: 'Compressed' }).querySelector('figcaption');
    expect(caption?.textContent).toMatch(/400\.0 KB\s+60% saved/);
  });

  it('shows a negative percentage when the result is larger', async () => {
    await setup({ ...READY, compressedSize: 1536 * 1024, savedPercent: -50, noGain: true });
    expect(screen.getByTestId('saved-percent')).toHaveTextContent('-50%');
  });

  it('shows the original size while loading', async () => {
    await setup({ ...IDLE, status: 'loading', originalSize: 2048 });
    expect(screen.getByTestId('original-size')).toHaveTextContent('2.0 KB');
  });

  it('renders the error as an alert and no images', async () => {
    await setup({ ...IDLE, status: 'error', error: 'Cannot decode image' });
    const alert = screen.getByTestId('preview-error');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('Cannot decode image');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('does not render the error, notice or warning in the ready state by default', async () => {
    await setup(READY);
    expect(screen.queryByTestId('preview-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('no-gain-notice')).not.toBeInTheDocument();
    expect(screen.queryByTestId('fallback-warning')).not.toBeInTheDocument();
  });

  it('renders the no-gain notice when the result is not smaller', async () => {
    await setup({ ...READY, noGain: true, compressedSize: READY.originalSize, savedPercent: 0 });
    expect(screen.getByTestId('no-gain-notice')).toHaveTextContent(/original/i);
  });

  it('renders the fallback warning as an alert', async () => {
    await setup({ ...READY, fallback: { requested: 'image/webp', actual: 'image/png' } });
    const warning = screen.getByTestId('fallback-warning');
    expect(warning).toHaveAttribute('role', 'alert');
    expect(warning).toHaveTextContent('Requested image/webp but the encoder produced image/png');
  });

  it('reacts to preview state changes', async () => {
    const { preview, fixture } = await setup(IDLE);
    preview.set(READY);
    fixture.detectChanges();
    expect(screen.getByRole('img', { name: 'Compressed image' })).toBeInTheDocument();
    preview.set(IDLE);
    fixture.detectChanges();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
