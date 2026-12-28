import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { MultiSelect } from 'primeng/multiselect';
import { Select } from 'primeng/select';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ApiResponsePaginated, Pagination } from '../../../core/dtos/api.response';
import { MeterService } from '../../services/meter.service';
import { ColumnMappingDTO, ConsumptionSeries } from '../../utils/canonical-consumption';
import { ConsumptionColumnMapping, ConsumptionMappingMode } from './consumption-column-mapping';

const EAN_A = '541448000000000001';
const EAN_B = '541448000000000002';
const EAN_P = '541448000000000003';

function consumption(label: string, totalKwh = 100): ConsumptionSeries {
  return { id: `consumption:${label}`, kind: 'consumption', label, totalKwh };
}
function injection(label: string, totalKwh = 100): ConsumptionSeries {
  return { id: `injection:${label}`, kind: 'injection', label, totalKwh };
}
function column(label: string, totalKwh = 100): ConsumptionSeries {
  return { id: `series:${label}`, kind: 'series', label, totalKwh };
}

@Component({
  selector: 'app-mapping-host',
  imports: [ConsumptionColumnMapping],
  template: `
    <app-consumption-column-mapping
      [mode]="mode()"
      [series]="series()"
      [participants]="participants()"
      (mappingChange)="mapping = $event"
    />
  `,
})
class MappingHost {
  readonly mode = signal<ConsumptionMappingMode>('simulation');
  readonly series = signal<ConsumptionSeries[]>([]);
  readonly participants = signal<string[] | null>(null);
  mapping: ColumnMappingDTO | null | undefined;
}

describe('ConsumptionColumnMapping', () => {
  let fixture: ComponentFixture<MappingHost>;
  let host: MappingHost;
  let meters: { getMetersList: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    meters = {
      getMetersList: vi
        .fn()
        .mockReturnValue(
          of(
            new ApiResponsePaginated(
              [{ EAN: EAN_A, holder: { id: 1, name: 'Anne Dupont' } }, { EAN: EAN_B }],
              new Pagination(1, 500, 2, 1),
            ),
          ),
        ),
    };
    await TestBed.configureTestingModule({
      imports: [MappingHost, TranslateModule.forRoot()],
      providers: [{ provide: MeterService, useValue: meters }],
    }).compileComponents();
    fixture = TestBed.createComponent(MappingHost);
    host = fixture.componentInstance;
  });

  function component(): ConsumptionColumnMapping {
    return fixture.debugElement.query(By.directive(ConsumptionColumnMapping))
      .componentInstance as ConsumptionColumnMapping;
  }
  function element(testId: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${testId}"]`);
  }
  function problems(): string {
    return element('consumption-mapping__problems')?.textContent ?? '';
  }

  describe('simulation', () => {
    async function show(participants: string[] | null, series: ConsumptionSeries[]): Promise<void> {
      host.participants.set(participants);
      host.series.set(series);
      await fixture.whenStable();
    }

    it('matches equal names by itself, EAN or label, spaces around them aside', async () => {
      await show(
        [EAN_A, ' Boulangerie '],
        [consumption(EAN_A), column('Boulangerie'), injection(EAN_P)],
      );

      expect(host.mapping).toEqual({
        // The participant keeps the exact name it has in the key.
        consumers: { [EAN_A]: `consumption:${EAN_A}`, ' Boulangerie ': 'series:Boulangerie' },
        injection: [`injection:${EAN_P}`],
      });
      expect(element('consumption-mapping__complete')).not.toBeNull();
    });

    it('never matches a participant with an injection column by itself', async () => {
      await show([EAN_P], [consumption(EAN_A), injection(EAN_P)]);
      expect(component().participantRows()[0].column).toBeNull();
    });

    it('blocks the launch while a participant has no column, and says how many', async () => {
      await show(['Anne', 'Bernard'], [consumption(EAN_A), consumption(EAN_B), injection(EAN_P)]);
      expect(host.mapping).toBeNull();
      expect(component().unmatchedCount()).toBe(2);
      expect(problems()).toContain('CONSUMPTION_FILE.MAPPING.UNMATCHED');

      component().assign('Anne', `consumption:${EAN_A}`);
      component().assign('Bernard', `consumption:${EAN_B}`);
      await fixture.whenStable();

      expect(host.mapping?.consumers).toEqual({
        Anne: `consumption:${EAN_A}`,
        Bernard: `consumption:${EAN_B}`,
      });
    });

    it('takes a column chosen in the select of a participant', async () => {
      await show(['Anne'], [consumption(EAN_A), injection(EAN_P)]);
      const select = fixture.debugElement.query(By.directive(Select)).componentInstance as Select;
      expect(select.ariaLabel).toBe('CONSUMPTION_FILE.MAPPING.COLUMN_OF');

      select.updateModel(`consumption:${EAN_A}`);
      await fixture.whenStable();

      expect(host.mapping?.consumers).toEqual({ Anne: `consumption:${EAN_A}` });
    });

    // Both services refuse it (2122, 2026).
    it('refuses the same column for two participants and names it', async () => {
      await show([EAN_A, 'Anne'], [consumption(EAN_A), injection(EAN_P)]);
      component().assign('Anne', `consumption:${EAN_A}`);
      await fixture.whenStable();

      expect(host.mapping).toBeNull();
      expect(component().repeatedColumns()).toEqual([EAN_A]);
      expect(problems()).toContain('CONSUMPTION_FILE.MAPPING.REPEATED_COLUMN');
    });

    it('refuses a column that is both a consumption and the production', async () => {
      await show(['Toiture'], [column('Toiture'), injection(EAN_P)]);
      component().production.set(['series:Toiture']);
      await fixture.whenStable();
      expect(host.mapping).toBeNull();
      expect(component().repeatedColumns()).toEqual(['Toiture']);
    });

    it('asks for the production when a generic table cannot tell which column it is', async () => {
      await show(['Conso1'], [column('Production'), column('Conso1')]);
      expect(host.mapping).toBeNull();
      expect(problems()).toContain('CONSUMPTION_FILE.MAPPING.NO_PRODUCTION');

      const select = fixture.debugElement.query(By.directive(MultiSelect))
        .componentInstance as MultiSelect;
      select.updateModel(['series:Production']);
      await fixture.whenStable();

      expect(host.mapping).toEqual({
        consumers: { Conso1: 'series:Conso1' },
        injection: ['series:Production'],
      });
    });

    it('says that a production file is missing when no column can be production', async () => {
      await show([EAN_A], [consumption(EAN_A)]);
      expect(host.mapping).toBeNull();
      expect(element('consumption-mapping__no-production-series')).not.toBeNull();
      expect(element('consumption-mapping__select--production')).toBeNull();
    });

    it('lists the columns the run will not read', async () => {
      await show([EAN_A], [consumption(EAN_A), consumption(EAN_B), injection(EAN_P)]);
      expect(
        component()
          .ignoredSeries()
          .map(({ id }) => id),
      ).toEqual([`consumption:${EAN_B}`]);
      expect(element('consumption-mapping__ignored')?.textContent).toContain(EAN_B);
    });

    it('waits for a key, and says when the key has nobody in it', async () => {
      await show(null, [consumption(EAN_A), injection(EAN_P)]);
      expect(element('consumption-mapping__no-key')).not.toBeNull();
      expect(element('consumption-mapping__complete')).toBeNull();

      await show([], [consumption(EAN_A), injection(EAN_P)]);
      expect(element('consumption-mapping__empty-key')).not.toBeNull();
      expect(host.mapping).toBeNull();
    });

    // ORES sends the production apart: the second file must not undo the matching.
    it('keeps the choices made when a file is added', async () => {
      await show(['Anne'], [consumption(EAN_A), consumption(EAN_B)]);
      component().assign('Anne', `consumption:${EAN_B}`);
      await show(['Anne'], [consumption(EAN_A), consumption(EAN_B), injection(EAN_P)]);

      expect(host.mapping).toEqual({
        consumers: { Anne: `consumption:${EAN_B}` },
        injection: [`injection:${EAN_P}`],
      });
    });

    it('keeps a production column left out when a file is added', async () => {
      await show([EAN_A], [consumption(EAN_A), injection(EAN_A), injection(EAN_P)]);
      component().production.set([`injection:${EAN_P}`]);
      await show(
        [EAN_A],
        [consumption(EAN_A), injection(EAN_A), injection(EAN_P), injection(EAN_B)],
      );
      expect(component().production()).toEqual([`injection:${EAN_P}`, `injection:${EAN_B}`]);
    });
  });

  describe('generation', () => {
    async function show(series: ConsumptionSeries[]): Promise<void> {
      host.mode.set('generation');
      host.series.set(series);
      await fixture.whenStable();
    }

    it('names each consumer after its EAN, so that members find their share', async () => {
      await show([consumption(EAN_A), consumption(EAN_B), injection(EAN_P)]);
      expect(host.mapping).toEqual({
        consumers: { [EAN_A]: `consumption:${EAN_A}`, [EAN_B]: `consumption:${EAN_B}` },
        injection: [`injection:${EAN_P}`],
      });
    });

    it('leaves out a meter that drew nothing, as a run on the CRM data does', async () => {
      await show([consumption(EAN_A), consumption(EAN_P, 0), injection(EAN_P)]);
      expect(
        component()
          .generationRows()
          .map(({ included }) => included),
      ).toEqual([true, false]);
      expect(host.mapping?.consumers).toEqual({ [EAN_A]: `consumption:${EAN_A}` });
    });

    it('sends the typed name, trimmed, and only the ticked columns', async () => {
      await show([consumption(EAN_A), consumption(EAN_B), injection(EAN_P)]);
      const name = element('consumption-mapping__name--0') as HTMLInputElement;
      name.value = ' Boulangerie ';
      name.dispatchEvent(new Event('input'));
      component().updateRow(`consumption:${EAN_B}`, { included: false });
      await fixture.whenStable();

      expect(host.mapping?.consumers).toEqual({ Boulangerie: `consumption:${EAN_A}` });
      expect((element('consumption-mapping__name--1') as HTMLInputElement).disabled).toBe(true);
    });

    it('refuses two consumers of the same name, and a blank one', async () => {
      await show([consumption(EAN_A), consumption(EAN_B), injection(EAN_P)]);
      component().updateRow(`consumption:${EAN_A}`, { name: 'Anne' });
      component().updateRow(`consumption:${EAN_B}`, { name: ' Anne' });
      await fixture.whenStable();
      expect(host.mapping).toBeNull();
      expect(component().repeatedNames()).toEqual(['Anne']);

      component().updateRow(`consumption:${EAN_B}`, { name: '  ' });
      await fixture.whenStable();
      expect(host.mapping).toBeNull();
      expect(problems()).toContain('CONSUMPTION_FILE.MAPPING.BLANK_NAME');
    });

    it('needs at least one consumer', async () => {
      await show([consumption(EAN_A), injection(EAN_P)]);
      component().updateRow(`consumption:${EAN_A}`, { included: false });
      await fixture.whenStable();
      expect(host.mapping).toBeNull();
      expect(problems()).toContain('CONSUMPTION_FILE.MAPPING.NO_CONSUMER');
    });

    it('takes a generic column chosen as production out of the consumers', async () => {
      await show([column('Production'), column('Conso1')]);
      component().production.set(['series:Production']);
      await fixture.whenStable();
      expect(
        component()
          .generationRows()
          .map(({ label }) => label),
      ).toEqual(['Conso1']);
      expect(host.mapping).toEqual({
        consumers: { Conso1: 'series:Conso1' },
        injection: ['series:Production'],
      });
    });
  });

  describe('holders', () => {
    it('shows who holds the meter beside its EAN', async () => {
      host.participants.set([EAN_A]);
      host.series.set([consumption(EAN_A, 1234.4), consumption(EAN_B, 10), injection(EAN_P)]);
      await fixture.whenStable();

      expect(meters.getMetersList).toHaveBeenCalledTimes(1);
      expect(element('consumption-mapping__participant--0')?.textContent).toContain('Anne Dupont');
      const [first, second] = component().consumptionOptions();
      expect(first.label).toMatch(new RegExp(`^${EAN_A} — Anne Dupont \\(1\\D?234 kWh\\)$`));
      expect(second.label).toBe(`${EAN_B} (10 kWh)`);
    });

    it('still matches the columns when the meters cannot be loaded', async () => {
      meters.getMetersList.mockReturnValue(throwError(() => new Error('offline')));
      host.participants.set([EAN_A]);
      host.series.set([consumption(EAN_A), injection(EAN_P)]);
      await fixture.whenStable();
      expect(host.mapping?.consumers).toEqual({ [EAN_A]: `consumption:${EAN_A}` });
    });
  });
});
