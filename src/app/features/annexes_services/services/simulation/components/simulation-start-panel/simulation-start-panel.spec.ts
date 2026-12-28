import { HttpErrorResponse } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { Select } from 'primeng/select';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import {
  ApiResponse,
  ApiResponsePaginated,
  Pagination,
} from '../../../../../../core/dtos/api.response';
import { VALIDATION_TYPE } from '../../../../../../core/dtos/notification';
import {
  ConformityStatus,
  KeyConformityDTO,
  KeyDTO,
  KeyPartialDTO,
} from '../../../../../../shared/dtos/key.dtos';
import {
  CreateSimulationPayload,
  CreateSimulationResponse,
  CrmSimulationPreviewDTO,
  SimulationStatus,
} from '../../../../../../shared/dtos/simulation.dtos';
import { SharingOperationPartialDTO } from '../../../../../../shared/dtos/sharing_operation.dtos';
import { ConsumptionFileService } from '../../../../../../shared/services/consumption-file.service';
import { KeyService } from '../../../../../../shared/services/key.service';
import { MeterService } from '../../../../../../shared/services/meter.service';
import { SharingOperationService } from '../../../../../../shared/services/sharing_operation.service';
import { SimulationService } from '../../../../../../shared/services/simulation.service';
import { ErrorMessageHandler } from '../../../../../../shared/services-ui/error.message.handler';
import { SnackbarNotification } from '../../../../../../shared/services-ui/snackbar.notifcation.service';
import { ConsumptionFileSelection } from '../../../../components/consumption-file-source/consumption-file-source';
import { SimulationStartPanel } from './simulation-start-panel';

// ── Helpers ──────────────────────────────────────────────────────────

function buildKey(overrides: Partial<KeyPartialDTO> = {}): KeyPartialDTO {
  return { id: 1, name: 'key-1', description: 'first key', ...overrides };
}

function conformity(status: ConformityStatus): KeyConformityDTO {
  return { status, regulator: 'BE-WAL-CWAPE', reasons: [], iterations: [] };
}

function keysResponse(keys: KeyPartialDTO[]): ApiResponsePaginated<KeyPartialDTO[]> {
  return new ApiResponsePaginated(keys, new Pagination(1, 200, keys.length, 1));
}

function startResponse(): ApiResponse<CreateSimulationResponse> {
  return new ApiResponse({ id: 99, status: SimulationStatus.PENDING });
}

function buildOperation(
  overrides: Partial<SharingOperationPartialDTO> = {},
): SharingOperationPartialDTO {
  return { id: 7, name: 'Public Solar Sharing', type: 1, municipalities: [], ...overrides };
}

function operationsResponse(
  operations: SharingOperationPartialDTO[],
): ApiResponsePaginated<SharingOperationPartialDTO[]> {
  return new ApiResponsePaginated(operations, new Pagination(1, 200, operations.length, 1));
}

function previewResponse(
  overrides: Partial<CrmSimulationPreviewDTO> = {},
): ApiResponse<CrmSimulationPreviewDTO> {
  return new ApiResponse({
    can_simulate: true,
    matched_participants: ['541448000000000001'],
    unmatched_participants: [],
    meter_count: 2,
    reading_count: 2880,
    first_timestamp: '2025-02-01T00:00:00Z',
    last_timestamp: '2025-02-28T23:45:00Z',
    total_consumption_kwh: 1234.5,
    total_injection_kwh: 987.6,
    incomplete_meters: [],
    blockers: [],
    ...overrides,
  });
}

/** A key whose iterations name the same participants, as every key does. */
function keyResponse(id: number, names: string[]): ApiResponse<KeyDTO> {
  const consumers = names.map((name, i) => ({ id: i, name, energy_allocated_percentage: 0.5 }));
  return new ApiResponse({
    ...buildKey({ id }),
    iterations: [1, 2].map((number) => ({
      id: number,
      number,
      energy_allocated_percentage: 0.5,
      consumers,
    })),
  });
}

/** What the file source emits once the file is read and its columns matched. */
function buildSelection(): ConsumptionFileSelection {
  return {
    file: new File(['#optimce-consumption-v1;format=resa'], 'mars.csv', { type: 'text/csv' }),
    mapping: {
      consumers: { '541448000000000001': 'consumption:541448000000000001' },
      injection: ['injection:541448000000000003'],
    },
  };
}

// ── Test Suite ───────────────────────────────────────────────────────

describe('SimulationStartPanel', () => {
  let component: SimulationStartPanel;
  let fixture: ComponentFixture<SimulationStartPanel>;

  let simulationServiceSpy: {
    startSimulation: ReturnType<typeof vi.fn>;
    startSimulationFromCrm: ReturnType<typeof vi.fn>;
    previewCrmData: ReturnType<typeof vi.fn>;
  };
  let sharingOperationServiceSpy: { getSharingOperationList: ReturnType<typeof vi.fn> };
  let keyServiceSpy: {
    getKeysList: ReturnType<typeof vi.fn>;
    getKey: ReturnType<typeof vi.fn>;
  };
  let snackbarSpy: { openSnackBar: ReturnType<typeof vi.fn> };
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };

  async function createComponent(initialize = true): Promise<void> {
    fixture = TestBed.createComponent(SimulationStartPanel);
    component = fixture.componentInstance;
    if (initialize) {
      component.ngOnInit();
    }
    await fixture.whenStable();
  }

  /** Fill every required field, the file source included. */
  function fillValidForm(): ConsumptionFileSelection {
    const selection = buildSelection();
    component.hasFiles.set(true);
    component.onFileSelection(selection);
    component.form.patchValue({ idKey: 5, simulationName: 'My simulation' });
    return selection;
  }

  beforeEach(async () => {
    simulationServiceSpy = {
      startSimulation: vi.fn().mockReturnValue(of(startResponse())),
      startSimulationFromCrm: vi.fn().mockReturnValue(of(startResponse())),
      previewCrmData: vi.fn().mockReturnValue(of(previewResponse())),
    };
    sharingOperationServiceSpy = {
      getSharingOperationList: vi.fn().mockReturnValue(of(operationsResponse([buildOperation()]))),
    };
    keyServiceSpy = {
      getKeysList: vi.fn().mockReturnValue(of(keysResponse([buildKey()]))),
      getKey: vi.fn((id: number) => of(keyResponse(id, ['541448000000000001', 'Anne']))),
    };
    snackbarSpy = { openSnackBar: vi.fn() };
    errorHandlerSpy = { handleError: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [SimulationStartPanel, TranslateModule.forRoot()],
      providers: [
        { provide: SimulationService, useValue: simulationServiceSpy },
        { provide: KeyService, useValue: keyServiceSpy },
        { provide: SharingOperationService, useValue: sharingOperationServiceSpy },
        { provide: SnackbarNotification, useValue: snackbarSpy },
        { provide: ErrorMessageHandler, useValue: errorHandlerSpy },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(SimulationStartPanel, { set: { template: '' } })
      .compileComponents();
  });

  // ── 1. Creation & default state ────────────────────────────────────

  describe('creation', () => {
    it('should create with default signal values', async () => {
      // Zoneless change detection flushes the first CD (and thus ngOnInit) during
      // whenStable(); a never-completing keys request keeps the signals at defaults.
      keyServiceSpy.getKeysList.mockReturnValue(new Subject());
      await createComponent(false);
      expect(component).toBeTruthy();
      expect(component.keys()).toEqual([]);
      expect(component.keysLoading()).toBe(true);
      expect(component.keysError()).toBe(false);
      expect(component.hasFiles()).toBe(false);
      expect(component.participants()).toBeNull();
      expect(component.submitting()).toBe(false);
    });
  });

  // ── 2. loadKeys (ngOnInit) ─────────────────────────────────────────

  describe('loadKeys', () => {
    it('should populate keys and clear loading on success', async () => {
      keyServiceSpy.getKeysList.mockReturnValue(
        of(keysResponse([buildKey({ id: 1 }), buildKey({ id: 2 })])),
      );
      await createComponent();
      expect(keyServiceSpy.getKeysList).toHaveBeenCalledWith({
        page: 1,
        limit: 200,
        sort_name: 'ASC',
      });
      expect(component.keys().length).toBe(2);
      expect(component.keysLoading()).toBe(false);
      expect(component.keysError()).toBe(false);
    });

    it('should fall back to an empty list when the payload is not an array', async () => {
      keyServiceSpy.getKeysList.mockReturnValue(
        of(new ApiResponsePaginated('error', new Pagination())),
      );
      await createComponent();
      expect(component.keys()).toEqual([]);
      expect(component.keysLoading()).toBe(false);
    });

    // HttpClient fails with an HttpErrorResponse; the backend's message is in its body.
    it('should flag an error and stay not-loading on failure', async () => {
      keyServiceSpy.getKeysList.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 403,
              error: { data: 'You are not a manager of this community', error_code: 50003 },
            }),
        ),
      );
      await createComponent();
      expect(component.keysError()).toBe(true);
      expect(component.keysLoading()).toBe(false);
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(
        'You are not a manager of this community',
      );
    });

    it('should keep loading while the request is pending', async () => {
      keyServiceSpy.getKeysList.mockReturnValue(new Subject());
      await createComponent();
      expect(component.keysLoading()).toBe(true);
    });
  });

  // ── 3. keyOptions computed ─────────────────────────────────────────

  describe('keyOptions', () => {
    it('should map keys to picker options', async () => {
      keyServiceSpy.getKeysList.mockReturnValue(
        of(keysResponse([buildKey({ id: 3, name: 'Alpha', description: 'desc' })])),
      );
      await createComponent();
      expect(component.keyOptions()).toEqual([
        { label: 'Alpha', value: 3, description: 'desc', conformity: undefined },
      ]);
    });
  });

  // ── 4. File source ─────────────────────────────────────────────────

  describe('file source', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it("should give the file source the selected key's participants, each once", async () => {
      component.form.controls.idKey.setValue(5);
      await fixture.whenStable();
      expect(keyServiceSpy.getKey).toHaveBeenCalledWith(5);
      expect(component.participants()).toEqual(['541448000000000001', 'Anne']);
    });

    it('should drop the previous participants while another key is loading', async () => {
      component.form.controls.idKey.setValue(5);
      await fixture.whenStable();
      keyServiceSpy.getKey.mockReturnValue(new Subject());
      component.form.controls.idKey.setValue(6);
      await fixture.whenStable();
      expect(component.participants()).toBeNull();
    });

    it('should report a key that cannot be loaded and accept another one', async () => {
      keyServiceSpy.getKey.mockReturnValueOnce(throwError(() => new Error('offline')));
      component.form.controls.idKey.setValue(5);
      await fixture.whenStable();
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
      expect(component.participants()).toBeNull();

      component.form.controls.idKey.setValue(6);
      await fixture.whenStable();
      expect(component.participants()).toEqual(['541448000000000001', 'Anne']);
    });

    it('should hold the launch between the first file and the last matched column', () => {
      expect(component.filePending()).toBe(false);
      component.hasFiles.set(true);
      expect(component.filePending()).toBe(true);
      component.onFileSelection(buildSelection());
      expect(component.filePending()).toBe(false);
      expect(component.form.controls.file.valid).toBe(true);

      component.onFileSelection(null);
      expect(component.filePending()).toBe(true);
      expect(component.form.controls.file.valid).toBe(false);
    });
  });

  // ── 5. submit ──────────────────────────────────────────────────────

  describe('submit', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should not call the service when the form is invalid', () => {
      component.submit();
      expect(simulationServiceSpy.startSimulation).not.toHaveBeenCalled();
      expect(component.form.touched).toBe(true);
    });

    it('should not launch an invalid key', async () => {
      keyServiceSpy.getKeysList.mockReturnValue(
        of(keysResponse([buildKey({ id: 5, conformity: conformity('INVALID') })])),
      );
      await createComponent();
      fillValidForm();
      expect(component.keyInvalid()).toBe(true);

      component.submit();

      expect(simulationServiceSpy.startSimulation).not.toHaveBeenCalled();
    });

    it.each(['STANDARD', 'NON_STANDARD', 'NOT_EVALUATED'] as const)(
      'should launch a key whose status is %s',
      async (status) => {
        keyServiceSpy.getKeysList.mockReturnValue(
          of(keysResponse([buildKey({ id: 5, conformity: conformity(status) })])),
        );
        await createComponent();
        fillValidForm();
        component.submit();
        expect(simulationServiceSpy.startSimulation).toHaveBeenCalledTimes(1);
      },
    );

    it('should start the simulation with the form payload on a valid submit', () => {
      const launched = vi.fn();
      component.launched.subscribe(launched);
      const { file, mapping } = fillValidForm();

      component.submit();

      expect(simulationServiceSpy.startSimulation).toHaveBeenCalledTimes(1);
      expect(simulationServiceSpy.startSimulation).toHaveBeenCalledWith({
        file,
        name: 'My simulation',
        idKey: 5,
        columnMapping: mapping,
      });
      expect(component.submitting()).toBe(false);
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'SIMULATION_HUB.SUCCESS.SIMULATION_STARTED',
        VALIDATION_TYPE,
      );
      expect(component.form.controls.file.value).toBeNull();
      expect(component.form.controls.simulationName.value).toBe('');
      // Untouched: the emptied fields must not turn red after a success.
      const { idKey, simulationName, file: fileControl } = component.form.controls;
      expect([idKey, simulationName, fileControl].some(({ touched }) => touched)).toBe(false);
      expect(launched).toHaveBeenCalledTimes(1);
    });

    // The form is cleared silently after a launch: picking the same key again
    // must load its participants all the same.
    it('should match the same key again after a launch', async () => {
      fillValidForm();
      await fixture.whenStable();
      component.submit();
      await fixture.whenStable();
      expect(component.participants()).toBeNull();

      component.form.controls.idKey.setValue(5);
      await fixture.whenStable();
      expect(component.participants()).toEqual(['541448000000000001', 'Anne']);
    });

    it('should surface an error and not emit launched on failure', () => {
      simulationServiceSpy.startSimulation.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: { data: 'The selected key has no consumers', error_code: 2106 },
            }),
        ),
      );
      const launched = vi.fn();
      component.launched.subscribe(launched);
      fillValidForm();

      component.submit();

      expect(component.submitting()).toBe(false);
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith('The selected key has no consumers');
      expect(launched).not.toHaveBeenCalled();
    });
  });

  // ── CRM data source ────────────────────────────────────────────────
  //
  // The source toggle moves required-ness between two sets of controls. The
  // failure mode worth pinning is an invisible required control silently
  // blocking submit, so most of these assert on form validity rather than on
  // what the (blanked) template renders.

  describe('CRM data source', () => {
    /** Switch to the CRM source and fill everything it needs. */
    function selectCrmSource(): void {
      component.onSourceChange('crm');
      component.form.patchValue({
        idKey: 5,
        simulationName: 'My simulation',
        idSharingOperation: 7,
        periodStart: new Date(2025, 1, 1),
        periodEnd: new Date(2025, 1, 28),
      });
    }

    it('should default to the file source', async () => {
      await createComponent();
      expect(component.usingCrmSource()).toBe(false);
      expect(component.form.controls.inputSource.value).toBe('file');
    });

    it('should default the period to the last complete month', async () => {
      await createComponent();
      const start = component.form.controls.periodStart.value;
      const end = component.form.controls.periodEnd.value;
      if (!start || !end) throw new Error('the default period was not applied');
      // Whatever "today" is, the default window must sit entirely in the past
      // and start on the 1st — the current month is partial by definition.
      expect(start.getDate()).toBe(1);
      expect(end.getTime()).toBeLessThan(new Date().getTime());
      expect(start.getTime()).toBeLessThan(end.getTime());
    });

    it('should stop requiring the file once the CRM source is chosen', async () => {
      await createComponent();
      selectCrmSource();
      expect(component.form.controls.file.valid).toBe(true);
      expect(component.form.valid).toBe(true);
    });

    it('should require the operation and period on the CRM source', async () => {
      await createComponent();
      component.onSourceChange('crm');
      component.form.patchValue({
        idKey: 5,
        simulationName: 'My simulation',
        idSharingOperation: null,
        periodStart: null,
        periodEnd: null,
      });
      expect(component.form.valid).toBe(false);
    });

    it('should restore the file requirement when switching back', async () => {
      // The reverse direction matters just as much: a leftover required on
      // periodStart would block the file path with no visible error.
      await createComponent();
      selectCrmSource();
      component.onSourceChange('file');
      expect(component.form.controls.file.valid).toBe(false);
      component.onFileSelection(buildSelection());
      expect(component.form.valid).toBe(true);
    });

    // Only a file is matched with the key's participants.
    it("should not load the key's participants for a CRM run", async () => {
      await createComponent();
      selectCrmSource();
      await fixture.whenStable();
      expect(keyServiceSpy.getKey).not.toHaveBeenCalled();

      component.onSourceChange('file');
      await fixture.whenStable();
      expect(keyServiceSpy.getKey).toHaveBeenCalledWith(5);
    });

    it('should load the sharing operations and auto-select a lone one', async () => {
      await createComponent();
      component.onSourceChange('crm');
      await fixture.whenStable();
      expect(sharingOperationServiceSpy.getSharingOperationList).toHaveBeenCalled();
      expect(component.form.controls.idSharingOperation.value).toBe(7);
    });

    it('should not auto-select when several operations exist', async () => {
      sharingOperationServiceSpy.getSharingOperationList.mockReturnValue(
        of(operationsResponse([buildOperation(), buildOperation({ id: 8, name: 'Wind' })])),
      );
      await createComponent();
      component.onSourceChange('crm');
      await fixture.whenStable();
      expect(component.form.controls.idSharingOperation.value).toBeNull();
    });

    it('should map a clean preview into the view model', async () => {
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();
      const preview = component.crmPreview();
      expect(preview?.ok).toBe(true);
      expect(preview?.matchedParticipants).toEqual(['541448000000000001']);
      expect(component.crmReady()).toBe(true);
    });

    it('should block submission when participants do not match a meter', async () => {
      simulationServiceSpy.previewCrmData.mockReturnValue(
        of(
          previewResponse({
            can_simulate: false,
            matched_participants: [],
            unmatched_participants: ['C0', 'C1'],
            blockers: [{ error_code: 2117, message: 'no match', detail: 'C0, C1' }],
          }),
        ),
      );
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();

      expect(component.crmReady()).toBe(false);
      component.submit();
      expect(simulationServiceSpy.startSimulationFromCrm).not.toHaveBeenCalled();
    });

    it('should send local dates, never UTC-shifted ones', async () => {
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();
      component.submit();

      expect(simulationServiceSpy.startSimulationFromCrm).toHaveBeenCalledWith({
        name: 'My simulation',
        idKey: 5,
        idSharingOperation: 7,
        // 1 February local midnight must not become 31 January.
        periodStart: '2025-02-01',
        periodEnd: '2025-02-28',
      });
      expect(simulationServiceSpy.startSimulation).not.toHaveBeenCalled();
    });

    it('should keep the period after a successful CRM run', async () => {
      // Re-running the same period against another key is the common next step.
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();
      component.submit();

      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'SIMULATION_HUB.SUCCESS.SIMULATION_STARTED',
        VALIDATION_TYPE,
      );
      expect(component.form.controls.periodStart.value).toBeTruthy();
      expect(component.form.controls.idSharingOperation.value).toBe(7);
      expect(component.form.controls.simulationName.value).toBe('');
    });

    it('should surface a failed preview in the panel rather than as a toast', async () => {
      simulationServiceSpy.previewCrmData.mockReturnValue(throwError(() => new Error('offline')));
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();

      expect(component.crmPreviewFailed()).toBe(true);
      expect(component.crmPreview()).toBeNull();
      expect(errorHandlerSpy.handleError).not.toHaveBeenCalled();
    });

    it('should not call the preview before a key is chosen', async () => {
      await createComponent();
      component.onSourceChange('crm');
      component.form.patchValue({
        idKey: null,
        idSharingOperation: 7,
        periodStart: new Date(2025, 1, 1),
        periodEnd: new Date(2025, 1, 28),
      });
      simulationServiceSpy.previewCrmData.mockClear();
      component.onSourceChange('crm');
      await fixture.whenStable();
      expect(simulationServiceSpy.previewCrmData).not.toHaveBeenCalled();
    });
  });
});

// ── Rendered key picker ──────────────────────────────────────────────
// The suite above blanks the template. This one renders it, because the
// two-line option is template wiring only: `pTemplate="item"` without
// `PrimeTemplate` in the component imports compiles cleanly and is silently
// ignored, so the list falls back to the bare key name.

describe('SimulationStartPanel key picker (rendered)', () => {
  let restoreMatchMedia: (() => void) | null = null;

  /** jsdom has no `matchMedia`; the select overlay asks it when it opens. */
  function stubMatchMedia(): void {
    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      media: '',
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList);
    restoreMatchMedia = () => {
      window.matchMedia = original;
    };
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SimulationStartPanel, TranslateModule.forRoot()],
      providers: [
        {
          provide: SimulationService,
          useValue: {
            startSimulation: vi.fn(),
            startSimulationFromCrm: vi.fn(),
            previewCrmData: vi.fn(),
          },
        },
        {
          provide: KeyService,
          useValue: {
            getKeysList: vi
              .fn()
              .mockReturnValue(
                of(keysResponse([buildKey({ id: 3, name: 'Alpha', description: 'Solar split' })])),
              ),
          },
        },
        {
          provide: SharingOperationService,
          useValue: {
            getSharingOperationList: vi.fn().mockReturnValue(of(operationsResponse([]))),
          },
        },
        { provide: SnackbarNotification, useValue: { openSnackBar: vi.fn() } },
        { provide: ErrorMessageHandler, useValue: { handleError: vi.fn() } },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    // Destroy the fixture first: the open overlay still calls `matchMedia` on teardown.
    TestBed.resetTestingModule();
    document.body.querySelectorAll('.p-select-overlay').forEach((node) => node.remove());
    restoreMatchMedia?.();
    restoreMatchMedia = null;
  });

  it('should list each key with its description under the name', async () => {
    stubMatchMedia();
    const fixture = TestBed.createComponent(SimulationStartPanel);
    await fixture.whenStable();

    const select = fixture.debugElement.query(By.css('[data-testid="simulation-hub__select--key"]'))
      .componentInstance as Select;
    select.show();
    fixture.detectChanges();

    const option = document.body.querySelector<HTMLElement>(
      '.p-select-overlay .p-select-option[aria-label="Alpha"]',
    );
    expect(option).not.toBeNull();
    const lines = Array.from(option?.querySelectorAll('span') ?? []).map((span) =>
      span.textContent?.trim(),
    );
    expect(lines).toEqual(['Alpha', 'Solar split']);
  });

  it("should show the selected key's status and reasons", async () => {
    stubMatchMedia();
    const key = buildKey({ id: 3, conformity: conformity('NON_STANDARD') });
    vi.spyOn(TestBed.inject(KeyService), 'getKeysList').mockReturnValue(of(keysResponse([key])));
    const fixture = TestBed.createComponent(SimulationStartPanel);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const panel = '[data-testid="simulation-hub__conformity"] [data-status="NON_STANDARD"]';
    expect(element.querySelector(panel)).toBeNull();

    // The file source reads the key too; its own tests cover that.
    fixture.componentInstance.onSourceChange('crm');
    fixture.componentInstance.form.controls.idKey.setValue(3);
    await fixture.whenStable();
    expect(element.querySelector(panel)).not.toBeNull();
  });
});

// ── Rendered: from the dropped file to the request ───────────────────

/** The canonical CSV the server answers: two consumers and a producer. */
const CANONICAL = [
  '#optimce-consumption-v1;format=resa;restored_cells=0',
  'timestamp,consumption:541448000000000001,consumption:541448000000000002,injection:541448000000000003',
  '2025-03-01T11:00:00Z,0.125,0.310,1.250',
].join('\n');

describe('SimulationStartPanel file source (rendered)', () => {
  let fixture: ComponentFixture<SimulationStartPanel>;
  let startSimulation: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    startSimulation = vi.fn().mockReturnValue(of(startResponse()));
    await TestBed.configureTestingModule({
      imports: [SimulationStartPanel, TranslateModule.forRoot()],
      providers: [
        {
          provide: SimulationService,
          useValue: {
            startSimulation,
            previewCrmData: vi.fn().mockReturnValue(of(previewResponse())),
          },
        },
        {
          provide: KeyService,
          useValue: {
            getKeysList: vi.fn().mockReturnValue(of(keysResponse([buildKey({ id: 5 })]))),
            getKey: vi.fn((id: number) =>
              of(keyResponse(id, ['541448000000000001', 'Boulangerie'])),
            ),
          },
        },
        {
          provide: SharingOperationService,
          useValue: {
            getSharingOperationList: vi.fn().mockReturnValue(of(operationsResponse([]))),
          },
        },
        {
          provide: ConsumptionFileService,
          useValue: { normalize: vi.fn().mockReturnValue(of(CANONICAL)) },
        },
        {
          provide: MeterService,
          useValue: {
            getMetersList: vi
              .fn()
              .mockReturnValue(of(new ApiResponsePaginated([], new Pagination()))),
          },
        },
        { provide: SnackbarNotification, useValue: { openSnackBar: vi.fn() } },
        { provide: ErrorMessageHandler, useValue: { handleError: vi.fn() } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(SimulationStartPanel);
    await fixture.whenStable();
  });

  function query<T extends HTMLElement>(testId: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(`[data-testid="${testId}"]`);
  }

  async function drop(prefix: string): Promise<void> {
    const input = query<HTMLInputElement>(`${prefix}__input--file`);
    if (!input) throw new Error('no file input');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'mars.xlsx')] });
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  function submitButton(prefix: string): HTMLButtonElement | null {
    return query(`${prefix}__btn--submit`)?.querySelector('button') ?? null;
  }

  it('should launch once every participant has a column, with the CSV as it was read', async () => {
    const component = fixture.componentInstance;
    component.form.patchValue({ idKey: 5, simulationName: 'Mars' });
    await drop('simulation-hub');

    // The EAN is matched by itself; the other name is not in the file.
    expect(query('consumption-mapping__problems')?.textContent).toContain('UNMATCHED');
    expect(submitButton('simulation-hub')?.disabled).toBe(true);

    const selects = fixture.debugElement.query(
      By.css('[data-testid="consumption-mapping__select--participant--1"]'),
    ).componentInstance as Select;
    selects.updateModel('consumption:541448000000000002');
    await fixture.whenStable();
    expect(submitButton('simulation-hub')?.disabled).toBe(false);
    // Answered later, as a request is: the fields are cleared after the submit event.
    const answer = new Subject<ApiResponse<CreateSimulationResponse>>();
    startSimulation.mockReturnValue(answer);
    submitButton('simulation-hub')?.click();
    answer.next(startResponse());
    await fixture.whenStable();

    expect(startSimulation).toHaveBeenCalledTimes(1);
    const payload = startSimulation.mock.calls[0][0] as CreateSimulationPayload;
    expect(payload.file.size).toBe(CANONICAL.length);
    expect(payload).toMatchObject({
      name: 'Mars',
      idKey: 5,
      columnMapping: {
        consumers: {
          '541448000000000001': 'consumption:541448000000000001',
          Boulangerie: 'consumption:541448000000000002',
        },
        injection: ['injection:541448000000000003'],
      },
    });

    // Ready for another run, without complaining that its fields are empty.
    expect(query('simulation-hub__files')).toBeNull();
    expect(query('simulation-hub__file-missing')).toBeNull();
    expect(query('consumption-mapping')).toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('FORM_ERROR');
  });

  it('should ask for a file when the form is submitted without one', async () => {
    fixture.componentInstance.form.patchValue({ idKey: 5, simulationName: 'Mars' });
    submitButton('simulation-hub')?.click();
    await fixture.whenStable();
    expect(startSimulation).not.toHaveBeenCalled();
    expect(query('simulation-hub__file-missing')).not.toBeNull();
  });

  it('should keep the matched file while the manager looks at the other source', async () => {
    const component = fixture.componentInstance;
    component.form.patchValue({ idKey: 5, simulationName: 'Mars' });
    await drop('simulation-hub');
    const select = fixture.debugElement.query(
      By.css('[data-testid="consumption-mapping__select--participant--1"]'),
    ).componentInstance as Select;
    select.updateModel('consumption:541448000000000002');
    await fixture.whenStable();

    component.onSourceChange('crm');
    await fixture.whenStable();
    expect(query('simulation-hub__select--operation')).not.toBeNull();
    expect(query('simulation-hub__dropzone')?.closest('.hidden')).not.toBeNull();

    component.onSourceChange('file');
    await fixture.whenStable();
    expect(query('simulation-hub__select--operation')).toBeNull();
    expect(query('simulation-hub__files')?.textContent).toContain('mars.xlsx');
    expect(component.form.controls.file.value?.mapping.consumers['Boulangerie']).toBe(
      'consumption:541448000000000002',
    );
  });
});
