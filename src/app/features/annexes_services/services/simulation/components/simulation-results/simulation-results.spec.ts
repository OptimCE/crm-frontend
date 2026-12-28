import { HttpErrorResponse } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { map, Observable, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ApiResponse } from '../../../../../../core/dtos/api.response';
import { EvaluatedKeyDTO, KeyConformityDTO } from '../../../../../../shared/dtos/key.dtos';
import {
  SimulationConsumerResultDTO,
  SimulationDetailDTO,
  SimulationIterationResultDTO,
  SimulationKeyResultDTO,
  SimulationStatus,
  SimulationTimeseriesDTO,
} from '../../../../../../shared/dtos/simulation.dtos';
import {
  KeyConformityService,
  NO_CONFORMITY,
} from '../../../../../../shared/services/key-conformity.service';
import { SimulationService } from '../../../../../../shared/services/simulation.service';
import { ErrorMessageHandler } from '../../../../../../shared/services-ui/error.message.handler';
import { SimulationResults } from './simulation-results';

// ── Helpers ──────────────────────────────────────────────────────────

/** French thousands separator (narrow no-break space) and percent-sign space. */
const NNBSP = String.fromCharCode(0x202f);
const NBSP = String.fromCharCode(0xa0);

function buildConsumer(
  overrides: Partial<SimulationConsumerResultDTO> = {},
): SimulationConsumerResultDTO {
  return {
    name: 'consumer-1',
    energy_allocated_percentage: 50,
    consumption_total: 100,
    energy_allocated_total: 60,
    energy_allocated_consumed_total: 40,
    residual_volume_total: 60,
    surplus_total: 20,
    ...overrides,
  };
}

function buildIterationResult(
  overrides: Partial<SimulationIterationResultDTO> = {},
): SimulationIterationResultDTO {
  return {
    number: 1,
    energy_allocated_percentage: 100,
    consumption_total: 100,
    energy_allocated_total: 60,
    energy_allocated_consumed_total: 40,
    residual_volume_total: 60,
    surplus_total: 20,
    sharing_rate_total: 0.5,
    self_sufficiency_rate_total: 0.4,
    consumers: [buildConsumer()],
    ...overrides,
  };
}

function buildKeyResult(overrides: Partial<SimulationKeyResultDTO> = {}): SimulationKeyResultDTO {
  return {
    name: 'key-1',
    description: 'a key',
    consumption_total: 100,
    energy_allocated_total: 60,
    energy_allocated_consumed_total: 40,
    residual_volume_total: 60,
    surplus_total: 20,
    self_sufficiency_rate_total: 0.4,
    sharing_rate_total: 0.5,
    iterations: [buildIterationResult()],
    ...overrides,
  };
}

function buildDetail(overrides: Partial<SimulationDetailDTO> = {}): SimulationDetailDTO {
  return {
    id: 1,
    name: 'run-1',
    status: SimulationStatus.SUCCESS,
    id_key: 10,
    key_name: 'key-10',
    error_message: null,
    has_timeseries: true,
    key_result: buildKeyResult(),
    ...overrides,
  };
}

/** The backend's answer, given at once, for every key it is shown. */
function conformityService(conformity: KeyConformityDTO | null = null): {
  provide: typeof KeyConformityService;
  useValue: { live: ReturnType<typeof vi.fn>; seen: (EvaluatedKeyDTO | null)[] };
} {
  const seen: (EvaluatedKeyDTO | null)[] = [];
  const live = vi.fn((drafts: Observable<EvaluatedKeyDTO | null>) =>
    drafts.pipe(
      map((draft) => {
        seen.push(draft);
        return draft ? { conformity, pending: false, unavailable: false } : NO_CONFORMITY;
      }),
    ),
  );
  return { provide: KeyConformityService, useValue: { live, seen } };
}

function timeseries(): SimulationTimeseriesDTO {
  return { iterations: [] };
}

// ── Test Suite ───────────────────────────────────────────────────────

describe('SimulationResults', () => {
  let component: SimulationResults;
  let fixture: ComponentFixture<SimulationResults>;

  let serviceSpy: { getTimeseries: ReturnType<typeof vi.fn> };
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };

  function setDetail(detail: SimulationDetailDTO): void {
    fixture.componentRef.setInput('detail', detail);
    fixture.detectChanges(); // flush the constructor effect
  }

  async function createWith(detail: SimulationDetailDTO = buildDetail()): Promise<void> {
    fixture = TestBed.createComponent(SimulationResults);
    component = fixture.componentInstance;
    setDetail(detail);
    await fixture.whenStable();
  }

  beforeEach(async () => {
    serviceSpy = { getTimeseries: vi.fn().mockReturnValue(of(new ApiResponse(timeseries()))) };
    errorHandlerSpy = { handleError: vi.fn() };

    await TestBed.configureTestingModule({
      // English, pinned: figures are written in the reader's language, and the
      // loader-less module would otherwise leave that to the app's default.
      imports: [SimulationResults, TranslateModule.forRoot({ lang: 'en' })],
      providers: [
        { provide: SimulationService, useValue: serviceSpy },
        conformityService(),
        { provide: ErrorMessageHandler, useValue: errorHandlerSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(SimulationResults, { set: { template: '' } })
      .compileComponents();
  });

  // ── 1. Creation ────────────────────────────────────────────────────

  describe('creation', () => {
    it('should create the component and expose key_result', async () => {
      await createWith();
      expect(component).toBeTruthy();
      expect(component.keyResult()).toEqual(buildKeyResult());
    });
  });

  // ── 2. Auto-expand first iteration ─────────────────────────────────

  describe('auto-expand first iteration', () => {
    it('should open the first iteration once a detail with results is shown', async () => {
      await createWith(
        buildDetail({
          key_result: buildKeyResult({
            iterations: [buildIterationResult({ number: 1 }), buildIterationResult({ number: 2 })],
          }),
        }),
      );
      expect(component.isIterationExpanded(1)).toBe(true);
      expect(component.isIterationExpanded(2)).toBe(false);
    });

    it('should not re-initialise expansion for the same detail id', async () => {
      await createWith();
      component.toggleIteration(1); // manually collapse the auto-opened iteration
      expect(component.isIterationExpanded(1)).toBe(false);
      setDetail(buildDetail()); // same id → guard prevents re-opening
      expect(component.isIterationExpanded(1)).toBe(false);
    });
  });

  // ── 3. Lazy timeseries loading ─────────────────────────────────────

  describe('timeseries loading', () => {
    it('should fetch the timeseries for a successful run with data', async () => {
      await createWith();
      expect(serviceSpy.getTimeseries).toHaveBeenCalledWith(1);
      expect(component.timeseries()).toEqual(timeseries());
      expect(component.timeseriesLoading()).toBe(false);
      expect(component.timeseriesError()).toBe(false);
    });

    it('should not refetch when the same detail id is re-shown', async () => {
      await createWith();
      expect(serviceSpy.getTimeseries).toHaveBeenCalledTimes(1);
      setDetail(buildDetail()); // same id
      expect(serviceSpy.getTimeseries).toHaveBeenCalledTimes(1);
    });

    it('should not fetch when the run has no timeseries', async () => {
      await createWith(buildDetail({ has_timeseries: false }));
      expect(serviceSpy.getTimeseries).not.toHaveBeenCalled();
    });

    it('should not fetch when the run is not successful', async () => {
      await createWith(buildDetail({ status: SimulationStatus.PENDING }));
      expect(serviceSpy.getTimeseries).not.toHaveBeenCalled();
    });

    it('should flag an error when the response carries no usable data', async () => {
      serviceSpy.getTimeseries.mockReturnValue(of(new ApiResponse('')));
      await createWith();
      expect(component.timeseries()).toBeNull();
      expect(component.timeseriesError()).toBe(true);
    });

    // HttpClient fails with an HttpErrorResponse; the backend's message is in its body.
    it('should handle a request failure and allow a retry', async () => {
      serviceSpy.getTimeseries.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 503,
              error: {
                data: 'The simulation results are temporarily unavailable',
                error_code: 2105,
              },
            }),
        ),
      );
      await createWith();
      expect(component.timeseriesError()).toBe(true);
      expect(component.timeseriesLoading()).toBe(false);
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(
        'The simulation results are temporarily unavailable',
      );

      // loadedForId reset → re-showing the same row refetches.
      serviceSpy.getTimeseries.mockReturnValue(of(new ApiResponse(timeseries())));
      setDetail(buildDetail());
      expect(serviceSpy.getTimeseries).toHaveBeenCalledTimes(2);
      expect(component.timeseriesError()).toBe(false);
    });
  });

  // ── 4. Iteration toggling ──────────────────────────────────────────

  describe('toggleIteration', () => {
    it('should add and remove an iteration from the expanded set', async () => {
      await createWith();
      component.toggleIteration(5);
      expect(component.isIterationExpanded(5)).toBe(true);
      component.toggleIteration(5);
      expect(component.isIterationExpanded(5)).toBe(false);
    });
  });

  // ── 5. Pure formatting helpers ─────────────────────────────────────

  describe('helpers', () => {
    beforeEach(async () => {
      await createWith();
    });

    it('consumerCoverage should return 0 when consumption is not positive', () => {
      expect(component.consumerCoverage(buildConsumer({ consumption_total: 0 }))).toBe(0);
    });

    it('consumerCoverage should return the clamped consumed/consumption ratio', () => {
      expect(
        component.consumerCoverage(
          buildConsumer({ consumption_total: 100, energy_allocated_consumed_total: 40 }),
        ),
      ).toBe(40);
    });

    it('consumerCoverage should clamp above 100', () => {
      expect(
        component.consumerCoverage(
          buildConsumer({ consumption_total: 100, energy_allocated_consumed_total: 250 }),
        ),
      ).toBe(100);
    });

    it('formatEnergy should round to whole units', () => {
      expect(component.formatEnergy(1234.7)).toBe('1,235');
    });

    it('formatPercent should scale a 0–1 rate to a percentage with one decimal', () => {
      expect(component.formatPercent(0.4567)).toBe('45.7%');
    });

    it("should follow the reader's language, not the machine's", () => {
      // BUG: formatEnergy passed `undefined` to toLocaleString - the BROWSER's
      // locale - and formatPercent wrote a decimal point with toFixed. So the
      // figures changed with the machine and never with the language chosen.
      TestBed.inject(TranslateService).use('fr');

      expect(component.formatEnergy(1234.7)).toBe(`1${NNBSP}235`);
      // French puts a (no-break) space before the percent sign.
      expect(component.formatPercent(0.4567)).toBe(`45,7${NBSP}%`);
    });

    it('percentValue should clamp a 0–1 rate to 0–100', () => {
      expect(component.percentValue(0.5)).toBe(50);
      expect(component.percentValue(1.5)).toBe(100);
      expect(component.percentValue(-0.2)).toBe(0);
    });
  });
});

// ── Rendered: what the run says of its file ──────────────────────────

describe('SimulationResults file outcome (rendered)', () => {
  async function render(detail: SimulationDetailDTO): Promise<HTMLElement> {
    await TestBed.configureTestingModule({
      imports: [SimulationResults, TranslateModule.forRoot()],
      providers: [
        { provide: SimulationService, useValue: { getTimeseries: vi.fn() } },
        conformityService(),
        { provide: ErrorMessageHandler, useValue: { handleError: vi.fn() } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SimulationResults);
    fixture.componentRef.setInput('detail', detail);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const failed = { status: SimulationStatus.FAILED, key_result: null, has_timeseries: false };
  const column_mapping = { consumers: { Anne: 'consumption:1' }, injection: ['injection:2'] };

  it('should translate a file error and show the columns that were chosen', async () => {
    const element = await render(
      buildDetail({
        ...failed,
        error_message: 'parse_failed: no data',
        error_code: 'FILE_EMPTY',
        column_mapping,
      }),
    );
    const error = element.querySelector('[data-testid="simulation-results__failed"]')?.textContent;
    expect(error).toContain('CONSUMPTION_FILE.RUN_ERRORS.FILE_EMPTY');
    expect(error).not.toContain('parse_failed');
    expect(element.querySelector('[data-testid="run-file-mapping"]')).not.toBeNull();
  });

  // A run made before the column mapping, or on the CRM's data.
  it("should keep the service's own text without a code, and show no mapping", async () => {
    const element = await render(buildDetail({ ...failed, error_message: 'solver: infeasible' }));
    expect(element.textContent).toContain('solver: infeasible');
    expect(element.querySelector('[data-testid="run-file-mapping"]')).toBeNull();
  });

  it('should show the columns under the results of a successful run', async () => {
    const element = await render(buildDetail({ has_timeseries: false, column_mapping }));
    expect(element.querySelector('[data-testid="simulation-results__metrics"]')).not.toBeNull();
    expect(element.querySelector('[data-testid="run-file-mapping"]')).not.toBeNull();
  });
});

describe('SimulationResults conformity (rendered)', () => {
  const NON_STANDARD: KeyConformityDTO = {
    status: 'NON_STANDARD',
    regulator: 'BE-WAL-CWAPE',
    reasons: [
      {
        code: 'INJECTION_NOT_FULL',
        severity: 'NON_STANDARD',
        iteration: 1,
        params: { share: 0.6 },
      },
    ],
    iterations: [],
  };
  const service = conformityService(NON_STANDARD);

  async function render(detail: SimulationDetailDTO): Promise<HTMLElement> {
    service.useValue.seen.length = 0;
    await TestBed.configureTestingModule({
      imports: [SimulationResults, TranslateModule.forRoot({ lang: 'en' })],
      providers: [
        { provide: SimulationService, useValue: { getTimeseries: vi.fn() } },
        { provide: ErrorMessageHandler, useValue: { handleError: vi.fn() } },
        service,
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SimulationResults);
    fixture.componentRef.setInput('detail', detail);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  /** 60 % of the injection, then the rest: stored as fractions of the whole. */
  const twoIterations = buildKeyResult({
    iterations: [
      buildIterationResult({ number: 1, energy_allocated_percentage: 0.6 }),
      buildIterationResult({ number: 2, energy_allocated_percentage: 0.4 }),
    ],
  });

  it('should evaluate the key as it was simulated and show its status and reasons', async () => {
    const element = await render(buildDetail({ has_timeseries: false, key_result: twoIterations }));
    expect(service.useValue.seen.at(-1)?.iterations).toEqual(twoIterations.iterations);
    const panel = element.querySelector('[data-testid="key-conformity"]');
    expect(panel?.getAttribute('data-status')).toBe('NON_STANDARD');
    expect(panel?.querySelectorAll('li').length).toBe(1);
  });

  it('should show the injection percentages as the other screens do', async () => {
    const element = await render(buildDetail({ has_timeseries: false, key_result: twoIterations }));
    const shown = [1, 2].map((number) =>
      element
        .querySelector(
          `[data-testid="simulation-results__iteration-toggle--${number}"] .kpi__value`,
        )
        ?.textContent?.trim(),
    );
    expect(shown).toEqual(['60.0%', '100.0%']);
  });

  it('should say when the figures come from the former calculation, and only then', async () => {
    const outdated = '[data-testid="simulation-results__outdated"]';
    const former = await render(buildDetail({ has_timeseries: false, outdated_calculation: true }));
    expect(former.querySelector(outdated)).not.toBeNull();
    TestBed.resetTestingModule();
    const current = await render(buildDetail({ has_timeseries: false }));
    expect(current.querySelector(outdated)).toBeNull();
  });
});
