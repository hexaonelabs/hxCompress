import { TestBed } from '@angular/core/testing';
import { DragDropHandlers } from './drag-drop.service';
import { TauriDragDropService } from './tauri-drag-drop.service';

const mocks = vi.hoisted(() => ({
  onDragDropEvent: vi.fn(),
  getCurrentWebview: vi.fn(),
}));

vi.mock('@tauri-apps/api/webview', () => ({ getCurrentWebview: mocks.getCurrentWebview }));

interface TauriEvent {
  payload: { type: string; paths?: string[] };
}

describe('TauriDragDropService', () => {
  let service: TauriDragDropService;
  const drop = vi.fn<(paths: string[]) => void>();
  const hover = vi.fn<(active: boolean) => void>();
  let handlers: DragDropHandlers;
  let emit: (event: TauriEvent) => void;
  const unlistenTauri = vi.fn();

  beforeEach(() => {
    mocks.onDragDropEvent.mockReset();
    mocks.getCurrentWebview.mockReset();
    unlistenTauri.mockReset();
    mocks.getCurrentWebview.mockReturnValue({ onDragDropEvent: mocks.onDragDropEvent });
    mocks.onDragDropEvent.mockImplementation((cb: (event: TauriEvent) => void) => {
      emit = cb;
      return Promise.resolve(unlistenTauri);
    });
    drop.mockReset();
    hover.mockReset();
    handlers = { drop, hover };
    service = TestBed.inject(TauriDragDropService);
  });

  it('subscribes to the current webview drag-drop events', async () => {
    await service.listen(handlers);
    expect(mocks.getCurrentWebview).toHaveBeenCalled();
    expect(mocks.onDragDropEvent).toHaveBeenCalledTimes(1);
  });

  it('maps enter to hover(true)', async () => {
    await service.listen(handlers);
    emit({ payload: { type: 'enter', paths: ['/a.jpg'] } });
    expect(hover).toHaveBeenLastCalledWith(true);
    expect(drop).not.toHaveBeenCalled();
  });

  it('maps over to hover(true)', async () => {
    await service.listen(handlers);
    emit({ payload: { type: 'over' } });
    expect(hover).toHaveBeenLastCalledWith(true);
  });

  it('maps leave to hover(false)', async () => {
    await service.listen(handlers);
    emit({ payload: { type: 'leave' } });
    expect(hover).toHaveBeenLastCalledWith(false);
    expect(drop).not.toHaveBeenCalled();
  });

  it('maps drop to hover(false) and drop(paths)', async () => {
    await service.listen(handlers);
    emit({ payload: { type: 'drop', paths: ['/a.jpg', '/b.png'] } });
    expect(hover).toHaveBeenLastCalledWith(false);
    expect(drop).toHaveBeenCalledWith(['/a.jpg', '/b.png']);
  });

  it('resolves with an unlisten function that unsubscribes from Tauri', async () => {
    const unlisten = await service.listen(handlers);
    expect(typeof unlisten).toBe('function');
    unlisten();
    expect(unlistenTauri).toHaveBeenCalledTimes(1);
  });
});
