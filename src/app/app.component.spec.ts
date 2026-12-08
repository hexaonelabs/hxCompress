import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/angular';
import { DRAG_DROP } from './core/drag-drop.service';
import { AppComponent } from './app.component';

const providers = [
  {
    provide: DRAG_DROP,
    useValue: { listen: () => Promise.resolve(() => undefined) },
  },
];

describe('AppComponent layout', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:fake');
    URL.revokeObjectURL = vi.fn();
  });

  it('renders the app heading', async () => {
    await render(AppComponent, { providers });
    expect(screen.getByRole('heading', { level: 1, name: 'hxCompress' })).toBeInTheDocument();
  });

  it('places the dropzone and the file list in the files area', async () => {
    await render(AppComponent, { providers });
    const area = screen.getByTestId('area-files');
    expect(within(area).getByTestId('dropzone')).toBeInTheDocument();
    expect(within(area).getByRole('list', { name: 'Images' })).toBeInTheDocument();
  });

  it('places the preview in the preview area', async () => {
    await render(AppComponent, { providers });
    const area = screen.getByTestId('area-preview');
    expect(within(area).getByRole('region', { name: 'Preview' })).toBeInTheDocument();
  });

  it('places the settings panel in the settings area', async () => {
    await render(AppComponent, { providers });
    const area = screen.getByTestId('area-settings');
    expect(within(area).getByRole('region', { name: 'Settings' })).toBeInTheDocument();
    expect(within(area).getByRole('button', { name: 'Compress' })).toBeInTheDocument();
  });
});
