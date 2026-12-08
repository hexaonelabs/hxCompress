import { TestBed } from '@angular/core/testing';
import { AppComponent } from './app.component';

describe('AppComponent (smoke)', () => {
  it('renders the title', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent).toBe(
      'hxCompress',
    );
  });
});
