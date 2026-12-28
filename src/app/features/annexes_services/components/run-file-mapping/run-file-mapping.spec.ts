import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';

import { RunFileMapping } from './run-file-mapping';

describe('RunFileMapping', () => {
  it('lists each participant with its column, and the production', async () => {
    await TestBed.configureTestingModule({
      imports: [RunFileMapping, TranslateModule.forRoot()],
    }).compileComponents();
    const fixture = TestBed.createComponent(RunFileMapping);
    fixture.componentRef.setInput('mapping', {
      consumers: { Anne: 'consumption:541448000000000001', Bernard: 'series:Conso2' },
      injection: ['injection:541448000000000003', 'series:Toiture'],
    });
    await fixture.whenStable();

    const element = fixture.nativeElement as HTMLElement;
    const rows = Array.from(
      element.querySelectorAll('[data-testid="run-file-mapping__consumer"]'),
    ).map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim()));
    expect(rows).toEqual([
      ['Anne', '541448000000000001'],
      ['Bernard', 'Conso2'],
    ]);
    expect(
      element.querySelector('[data-testid="run-file-mapping__injection"] strong')?.textContent,
    ).toBe('541448000000000003, Toiture');
  });
});
