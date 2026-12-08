import '@testing-library/jest-dom/vitest';
import { signal } from '@angular/core';
import { render, screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { formatBytes } from '../../core/format.util';
import { ImageItem } from '../../core/models';
import { CompressionStore } from '../../state/compression.store';
import { FileListComponent } from './file-list.component';

function item(patch: Partial<ImageItem> = {}): ImageItem {
  return {
    id: 'img-1',
    path: '/p/photo.jpg',
    name: 'photo.jpg',
    size: 2048,
    mimeType: 'image/jpeg',
    status: 'pending',
    ...patch,
  };
}

async function setup(items: ImageItem[], selected: string | null = null) {
  const store = {
    items: signal(items),
    selectedId: signal<string | null>(selected),
    select: vi.fn(),
    remove: vi.fn(),
  };
  const view = await render(FileListComponent, {
    providers: [{ provide: CompressionStore, useValue: store }],
  });
  return { store, ...view };
}

describe('FileListComponent', () => {
  it('shows the empty state when the queue is empty', async () => {
    await setup([]);
    expect(screen.getByTestId('empty-state')).toHaveTextContent('No images yet');
    expect(screen.queryAllByTestId('file-item')).toHaveLength(0);
  });

  it('hides the empty state when there are items', async () => {
    await setup([item()]);
    expect(screen.queryByTestId('empty-state')).not.toBeInTheDocument();
  });

  it('renders one list item per file with name and formatted size', async () => {
    await setup([
      item(),
      item({ id: 'img-2', name: 'big.png', size: 3 * 1024 * 1024, mimeType: 'image/png' }),
    ]);
    const rows = screen.getAllByTestId('file-item');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByRole('button', { name: 'photo.jpg' })).toBeInTheDocument();
    expect(within(rows[0]).getByTestId('file-size')).toHaveTextContent(formatBytes(2048));
    expect(within(rows[1]).getByTestId('file-size')).toHaveTextContent('3.0 MB');
  });

  it('shows the output size once written', async () => {
    await setup([item({ status: 'done', outputName: 'photo.jpg', outputSize: 1024 })]);
    expect(screen.getByTestId('file-size')).toHaveTextContent(formatBytes(2048));
    expect(screen.getByTestId('file-size')).toHaveTextContent(formatBytes(1024));
  });

  it.each([
    [item({ status: 'pending' }), 'Pending'],
    [item({ status: 'compressing' }), 'Compressing'],
    [item({ status: 'done', outputSize: 100 }), 'Done'],
    [item({ status: 'skipped', outputSize: 2048 }), 'Skipped (no gain)'],
    [item({ status: 'error', error: 'Cannot decode' }), 'Error: Cannot decode'],
  ])('renders the status text for %#', async (it_, text) => {
    await setup([it_]);
    expect(screen.getByTestId('file-status')).toHaveTextContent(text);
  });

  it('selects an item on click', async () => {
    const { store } = await setup([item(), item({ id: 'img-2', name: 'b.png' })]);
    await userEvent.click(screen.getByRole('button', { name: 'b.png' }));
    expect(store.select).toHaveBeenCalledWith('img-2');
  });

  it('reflects the selection with aria-pressed', async () => {
    await setup([item(), item({ id: 'img-2', name: 'b.png' })], 'img-2');
    expect(screen.getByRole('button', { name: 'photo.jpg' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: 'b.png' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('updates aria-pressed when the selection changes', async () => {
    const { store, fixture } = await setup([item()], null);
    const button = screen.getByRole('button', { name: 'photo.jpg' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    store.selectedId.set('img-1');
    fixture.detectChanges();
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });

  it('removes an item through the "Remove <name>" button', async () => {
    const { store } = await setup([item(), item({ id: 'img-2', name: 'b.png' })]);
    await userEvent.click(screen.getByRole('button', { name: 'Remove b.png' }));
    expect(store.remove).toHaveBeenCalledWith('img-2');
    expect(store.select).not.toHaveBeenCalled();
  });

  it('disables the remove button while that item compresses only', async () => {
    await setup([
      item({ status: 'compressing' }),
      item({ id: 'img-2', name: 'b.png', status: 'pending' }),
    ]);
    expect(screen.getByRole('button', { name: 'Remove photo.jpg' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove b.png' })).toBeEnabled();
  });

  it('does not remove a compressing item when clicked', async () => {
    const { store } = await setup([item({ status: 'compressing' })]);
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo.jpg' }));
    expect(store.remove).not.toHaveBeenCalled();
  });

  it('is keyboard operable with Enter and Space', async () => {
    const { store } = await setup([item()]);
    const select = screen.getByRole('button', { name: 'photo.jpg' });
    select.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(store.select).toHaveBeenCalledTimes(2);

    const remove = screen.getByRole('button', { name: 'Remove photo.jpg' });
    remove.focus();
    await userEvent.keyboard('{Enter}');
    expect(store.remove).toHaveBeenCalledWith('img-1');
  });

  it('does not mark the selected item with a colored border (design rule)', async () => {
    await setup([item()], 'img-1');
    const row = screen.getByTestId('file-item');
    const button = screen.getByRole('button', { name: 'photo.jpg' });
    for (const el of [row, button]) {
      expect(el.style.borderColor).toBe('');
      expect(el.style.border).toBe('');
      expect(el.style.boxShadow).toBe('');
      expect(el.className).not.toMatch(/border|ring|outline-(?!none)/);
    }
  });
});
