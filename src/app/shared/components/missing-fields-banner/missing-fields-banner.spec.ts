import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { vi } from 'vitest';

import { MissingFieldsBanner } from './missing-fields-banner';

describe('MissingFieldsBanner', () => {
  let fixture: ComponentFixture<MissingFieldsBanner>;

  const el = (testId: string): HTMLElement | null =>
    (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${testId}"]`);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MissingFieldsBanner],
      providers: [provideTranslateService()],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('fr', {
      COMMON: { MISSING_FIELDS: { LIST: 'Il manque : {{ fields }}.', COMPLETE: 'Compléter' } },
    });
    translate.use('fr');
    fixture = TestBed.createComponent(MissingFieldsBanner);
  });

  it('shows nothing when nothing is missing', () => {
    fixture.componentRef.setInput('fields', []);
    fixture.detectChanges();

    expect(el('missing-fields-banner__message')).toBeNull();
  });

  it('lists the labels it is given, in their order', () => {
    fixture.componentRef.setInput('fields', ['IBAN', 'Adresse de domicile']);
    fixture.detectChanges();

    expect(el('missing-fields-banner__fields')?.textContent?.trim()).toBe(
      'Il manque : IBAN, Adresse de domicile.',
    );
  });

  it('asks to complete the record', () => {
    fixture.componentRef.setInput('fields', ['IBAN']);
    fixture.detectChanges();
    const complete = vi.fn();
    fixture.componentInstance.complete.subscribe(complete);

    el('missing-fields-banner__btn--complete')?.querySelector('button')?.click();

    expect(complete).toHaveBeenCalledTimes(1);
  });
});
