import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';

import { ConsumptionFormatHelp } from './consumption-format-help';

describe('ConsumptionFormatHelp', () => {
  let fixture: ComponentFixture<ConsumptionFormatHelp>;
  let element: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ConsumptionFormatHelp, TranslateModule.forRoot()],
    }).compileComponents();
    fixture = TestBed.createComponent(ConsumptionFormatHelp);
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
  });

  it('names the accepted files and the unit', () => {
    expect(element.textContent).toContain('RESA');
    expect(element.textContent).toContain('ORES');
    expect(element.textContent).toContain('CONSUMPTION_FILE.FORMAT_HELP.UNIT');
  });

  // Relative, so that they follow <base href>; `public/` is served at the root.
  it.each(['xlsx', 'csv'])('links to the %s template as a download', (extension) => {
    const link = element.querySelector<HTMLAnchorElement>(
      `[data-testid="consumption-format-help__link--${extension}"]`,
    );
    expect(link?.getAttribute('href')).toBe(`templates/optimce-consumption-template.${extension}`);
    expect(link?.hasAttribute('download')).toBe(true);
  });

  it('shows the layout of the template as a table', () => {
    const headers = Array.from(element.querySelectorAll('th')).map((th) => th.textContent?.trim());
    expect(headers[0]).toBe('timestamp');
    expect(headers.slice(1).every((h) => /^(consumption|injection):\d{18}$/.test(h ?? ''))).toBe(
      true,
    );
    expect(element.querySelectorAll('tbody tr')).toHaveLength(3);
  });
});
