import '@testing-library/jest-dom/vitest';
import { signal } from '@angular/core';
import { render, screen } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { DRAG_DROP, DragDropHandlers, DragDropSource } from '../../core/drag-drop.service';
import { RejectedFile } from '../../core/models';
import { CompressionStore } from '../../state/compression.store';
import { DropzoneComponent } from './dropzone.component';

class FakeDragDrop implements DragDropSource {
  handlers: DragDropHandlers | null = null;
  readonly unlisten = vi.fn();
  listen = vi.fn((handlers: DragDropHandlers) => {
    this.handlers = handlers;
    return Promise.resolve(this.unlisten);
  });
}

async function setup() {
  const rejected = signal<RejectedFile[]>([]);
  const store = {
    rejected,
    addImages: vi.fn(() => Promise.resolve()),
    addPaths: vi.fn(() => Promise.resolve()),
  };
  const dragDrop = new FakeDragDrop();
  const view = await render(DropzoneComponent, {
    providers: [
      { provide: CompressionStore, useValue: store },
      { provide: DRAG_DROP, useValue: dragDrop },
    ],
  });
  return { store, dragDrop, rejected, ...view };
}

describe('DropzoneComponent', () => {
  it('calls store.addImages when "Add images" is clicked', async () => {
    const { store } = await setup();
    await userEvent.click(screen.getByRole('button', { name: 'Add images' }));
    expect(store.addImages).toHaveBeenCalledTimes(1);
  });

  it('is operable with the keyboard (Enter and Space)', async () => {
    const { store } = await setup();
    const button = screen.getByRole('button', { name: 'Add images' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(store.addImages).toHaveBeenCalledTimes(2);
  });

  it('starts listening to drag-and-drop events on init', async () => {
    const { dragDrop } = await setup();
    expect(dragDrop.listen).toHaveBeenCalledTimes(1);
    expect(dragDrop.handlers).not.toBeNull();
  });

  it('forwards dropped paths to store.addPaths', async () => {
    const { dragDrop, store } = await setup();
    dragDrop.handlers?.drop(['/a/one.jpg', '/a/two.png']);
    expect(store.addPaths).toHaveBeenCalledWith(['/a/one.jpg', '/a/two.png']);
  });

  it('toggles the dragging state on hover true/false', async () => {
    const { dragDrop, fixture } = await setup();
    const component = fixture.componentInstance;
    expect(component.dragging()).toBe(false);
    dragDrop.handlers?.hover(true);
    expect(component.dragging()).toBe(true);
    dragDrop.handlers?.hover(false);
    expect(component.dragging()).toBe(false);
  });

  it('does not render the rejected message when nothing was rejected', async () => {
    await setup();
    expect(screen.queryByTestId('rejected-message')).not.toBeInTheDocument();
  });

  it('renders rejected files as an alert with "<name>: <reason>"', async () => {
    const { rejected, fixture } = await setup();
    rejected.set([
      { name: 'notes.txt', reason: 'Unsupported file type' },
      { name: 'doc.pdf', reason: 'Unsupported file type' },
    ]);
    fixture.detectChanges();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('data-testid', 'rejected-message');
    expect(alert).toHaveTextContent('notes.txt: Unsupported file type');
    expect(alert).toHaveTextContent('doc.pdf: Unsupported file type');
  });

  it('calls the unlisten function when destroyed', async () => {
    const { dragDrop, fixture } = await setup();
    await fixture.whenStable();
    expect(dragDrop.unlisten).not.toHaveBeenCalled();
    fixture.destroy();
    expect(dragDrop.unlisten).toHaveBeenCalledTimes(1);
  });

  it('calls unlisten even when destroyed before listen resolves', async () => {
    const unlisten = vi.fn();
    let resolveListen!: (fn: () => void) => void;
    const dragDrop: DragDropSource = {
      listen: () => new Promise<() => void>((res) => (resolveListen = res)),
    };
    const { fixture } = await render(DropzoneComponent, {
      providers: [
        {
          provide: CompressionStore,
          useValue: { rejected: signal([]), addImages: vi.fn(), addPaths: vi.fn() },
        },
        { provide: DRAG_DROP, useValue: dragDrop },
      ],
    });
    fixture.destroy();
    resolveListen(unlisten);
    await Promise.resolve();
    await Promise.resolve();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });
});
