import { HttpErrorResponse } from '@angular/common/http';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Confirmation, ConfirmationService, MessageService } from 'primeng/api';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';

import {
  ApiResponse,
  ApiResponsePaginated,
  Pagination,
} from '../../../../../../core/dtos/api.response';
import { VALIDATION_TYPE } from '../../../../../../core/dtos/notification';
import {
  AlgorithmMetadata,
  AllocationKeyDetailDTO,
  AllocationKeyPartialDTO,
  CreateGenerationPayload,
  GenerationDetailDTO,
  GenerationPartialDTO,
  GenerationQuery,
  CrmGenerationPreviewDTO,
  GenerationStatus,
  JsonSchemaObject,
} from '../../../../../../shared/dtos/allocation_generation.dtos';
import { SharingOperationPartialDTO } from '../../../../../../shared/dtos/sharing_operation.dtos';
import { KeyConformityDTO } from '../../../../../../shared/dtos/key.dtos';
import { AllocationGenerationService } from '../../../../../../shared/services/allocation_generation.service';
import { KeyConformityService } from '../../../../../../shared/services/key-conformity.service';
import { KeyService } from '../../../../../../shared/services/key.service';
import { ConsumptionFileService } from '../../../../../../shared/services/consumption-file.service';
import { MeterService } from '../../../../../../shared/services/meter.service';
import { SharingOperationService } from '../../../../../../shared/services/sharing_operation.service';
import { ErrorMessageHandler } from '../../../../../../shared/services-ui/error.message.handler';
import { SnackbarNotification } from '../../../../../../shared/services-ui/snackbar.notifcation.service';
import { ConsumptionFileSelection } from '../../../../components/consumption-file-source/consumption-file-source';
import { AllocationGenerationHub } from './allocation-generation-hub';

// ── Helpers ──────────────────────────────────────────────────────────

const SCHEMA: JsonSchemaObject = {
  type: 'object',
  required: ['threshold'],
  properties: {
    threshold: { type: 'number', minimum: 0, maximum: 100, default: 50 },
    label: { type: 'string', 'ui:section': 'advanced' },
    enabled: { type: 'boolean' },
  },
};

function buildAlgorithm(overrides: Partial<AlgorithmMetadata> = {}): AlgorithmMetadata {
  return {
    name: 'algo-1',
    description: 'Algorithm 1',
    version: '1.0',
    queue: 'default',
    input_schema: SCHEMA,
    tags: [],
    timeout_seconds: null,
    ...overrides,
  };
}

function buildGeneration(overrides: Partial<GenerationPartialDTO> = {}): GenerationPartialDTO {
  return {
    id: 1,
    name: 'gen-1',
    status: GenerationStatus.SUCCESS,
    ...overrides,
  };
}

function buildKey(id: number): AllocationKeyPartialDTO {
  return { id, name: `key-${id}`, description: '', surplus_total: 0 };
}

function buildKeyDetail(id: number): AllocationKeyDetailDTO {
  return {
    ...buildKey(id),
    iterations: [
      {
        id: 1,
        number: 1,
        energy_allocated_percentage: 1,
        surplus_total: 0,
        consumers: [{ id: 2, name: 'A', energy_allocated_percentage: -1 }],
      },
    ],
  };
}

function buildOperation(
  overrides: Partial<SharingOperationPartialDTO> = {},
): SharingOperationPartialDTO {
  return { id: 7, name: 'Public Solar Sharing', type: 1, municipalities: [], ...overrides };
}

function previewResponse(
  overrides: Partial<CrmGenerationPreviewDTO> = {},
): ApiResponse<CrmGenerationPreviewDTO> {
  return new ApiResponse({
    can_generate: true,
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

function buildDetail(overrides: Partial<GenerationDetailDTO> = {}): GenerationDetailDTO {
  return {
    ...buildGeneration(),
    error_message: null,
    error_code: null,
    error_params: null,
    column_mapping: null,
    ...overrides,
  };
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

const STANDARD: KeyConformityDTO = {
  status: 'STANDARD',
  regulator: 'BE-WAL-CWAPE',
  reasons: [],
  iterations: [],
};

// ── Test Suite ───────────────────────────────────────────────────────

describe('AllocationGenerationHub', () => {
  let component: AllocationGenerationHub;
  let fixture: ComponentFixture<AllocationGenerationHub>;

  let serviceSpy: {
    listAlgorithms: ReturnType<typeof vi.fn>;
    getAlgorithm: ReturnType<typeof vi.fn>;
    listGenerations: ReturnType<typeof vi.fn>;
    getGeneration: ReturnType<typeof vi.fn>;
    getGenerationKeys: ReturnType<typeof vi.fn>;
    getKey: ReturnType<typeof vi.fn>;
    startGeneration: ReturnType<typeof vi.fn>;
    startGenerationFromCrm: ReturnType<typeof vi.fn>;
    previewCrmData: ReturnType<typeof vi.fn>;
    deleteKey: ReturnType<typeof vi.fn>;
    deleteGeneration: ReturnType<typeof vi.fn>;
    invalidate: ReturnType<typeof vi.fn>;
  };
  let keyServiceSpy: { addKey: ReturnType<typeof vi.fn> };
  let keyConformitySpy: { evaluateAll: ReturnType<typeof vi.fn> };
  let sharingOperationServiceSpy: { getSharingOperationList: ReturnType<typeof vi.fn> };
  let snackbarSpy: { openSnackBar: ReturnType<typeof vi.fn> };
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };
  let confirmationSpy: { confirm: ReturnType<typeof vi.fn> };
  let translateSpy: {
    instant: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
    onLangChange: { subscribe: ReturnType<typeof vi.fn> };
    onTranslationChange: { subscribe: ReturnType<typeof vi.fn> };
    onDefaultLangChange: { subscribe: ReturnType<typeof vi.fn> };
  };

  async function createComponent(initialize = true): Promise<void> {
    fixture = TestBed.createComponent(AllocationGenerationHub);
    component = fixture.componentInstance;
    if (initialize) {
      component.ngOnInit();
    }
    await fixture.whenStable();
  }

  beforeEach(async () => {
    serviceSpy = {
      listAlgorithms: vi.fn().mockReturnValue(of(new ApiResponse([buildAlgorithm()]))),
      getAlgorithm: vi.fn().mockReturnValue(of(new ApiResponse(buildAlgorithm()))),
      listGenerations: vi
        .fn()
        .mockReturnValue(
          of(new ApiResponsePaginated([buildGeneration()], new Pagination(1, 20, 1, 1))),
        ),
      getGeneration: vi.fn((id: number) => of(new ApiResponse(buildDetail({ id })))),
      getGenerationKeys: vi
        .fn()
        .mockReturnValue(of(new ApiResponsePaginated([buildKey(10)], new Pagination(1, 50, 1, 1)))),
      getKey: vi.fn().mockReturnValue(of(new ApiResponse(buildKeyDetail(10)))),
      startGeneration: vi
        .fn()
        .mockReturnValue(of(new ApiResponse({ id: 99, status: GenerationStatus.PENDING }))),
      startGenerationFromCrm: vi
        .fn()
        .mockReturnValue(of(new ApiResponse({ id: 100, status: GenerationStatus.PENDING }))),
      previewCrmData: vi.fn().mockReturnValue(of(previewResponse())),
      deleteKey: vi.fn().mockReturnValue(of(new ApiResponse('ok'))),
      deleteGeneration: vi.fn().mockReturnValue(of(new ApiResponse('ok'))),
      invalidate: vi.fn(),
    };
    keyServiceSpy = { addKey: vi.fn().mockReturnValue(of(new ApiResponse('ok'))) };
    keyConformitySpy = { evaluateAll: vi.fn((keys: unknown[]) => of(keys.map(() => STANDARD))) };
    sharingOperationServiceSpy = {
      getSharingOperationList: vi
        .fn()
        .mockReturnValue(
          of(new ApiResponsePaginated([buildOperation()], new Pagination(1, 200, 1, 1))),
        ),
    };
    snackbarSpy = { openSnackBar: vi.fn() };
    errorHandlerSpy = { handleError: vi.fn() };
    confirmationSpy = { confirm: vi.fn() };
    translateSpy = {
      instant: vi.fn((k: string) => k),
      get: vi.fn(() => of({})),
      onLangChange: { subscribe: vi.fn() },
      onTranslationChange: { subscribe: vi.fn() },
      onDefaultLangChange: { subscribe: vi.fn() },
    };

    await TestBed.configureTestingModule({
      imports: [AllocationGenerationHub],
      providers: [
        { provide: AllocationGenerationService, useValue: serviceSpy },
        { provide: KeyService, useValue: keyServiceSpy },
        { provide: KeyConformityService, useValue: keyConformitySpy },
        { provide: SharingOperationService, useValue: sharingOperationServiceSpy },
        { provide: SnackbarNotification, useValue: snackbarSpy },
        { provide: ErrorMessageHandler, useValue: errorHandlerSpy },
        { provide: TranslateService, useValue: translateSpy },
      ],
    })
      .overrideComponent(AllocationGenerationHub, {
        set: {
          template: '',
          providers: [
            { provide: ConfirmationService, useValue: confirmationSpy },
            { provide: MessageService, useValue: { add: vi.fn() } },
          ],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();
  });

  // ── 1. Creation & initialization ───────────────────────────────────

  describe('initialization', () => {
    it('should create the component', async () => {
      await createComponent(false);
      expect(component).toBeTruthy();
    });

    it('should call listAlgorithms and listGenerations on ngOnInit', async () => {
      await createComponent();
      expect(serviceSpy.listAlgorithms).toHaveBeenCalled();
      expect(serviceSpy.listGenerations).toHaveBeenCalled();
    });

    it('should expose default signal values for non-service-driven state', async () => {
      // Use never-completing observables so service-driven signals stay at their constructor defaults.
      serviceSpy.listAlgorithms.mockReturnValue(new Subject());
      serviceSpy.listGenerations.mockReturnValue(new Subject());
      await createComponent(false);
      expect(component.algorithms()).toEqual([]);
      expect(component.algorithmsLoading()).toBe(true);
      expect(component.algorithmsError()).toBe(false);
      expect(component.selectedAlgorithm()).toBeUndefined();
      expect(component.hasFiles()).toBe(false);
      expect(component.startForm.controls.file.value).toBeNull();
      expect(component.submitting()).toBe(false);
      expect(component.generations()).toEqual([]);
      expect(component.expandedGenerationId()).toBeNull();
      expect(component.expandedKeyId()).toBeNull();
    });
  });

  // ── 2. Algorithm loading ───────────────────────────────────────────

  describe('algorithm loading', () => {
    it('should populate algorithms and clear loading on success', async () => {
      const algos = [buildAlgorithm({ name: 'a' }), buildAlgorithm({ name: 'b' })];
      serviceSpy.listAlgorithms.mockReturnValue(of(new ApiResponse(algos)));
      await createComponent();
      expect(component.algorithms()).toEqual(algos);
      expect(component.algorithmsLoading()).toBe(false);
      expect(component.algorithmsError()).toBe(false);
    });

    it('should expose algorithmOptions derived from algorithms', async () => {
      const algos = [
        buildAlgorithm({ name: 'a', description: 'Algo A' }),
        buildAlgorithm({ name: 'b', description: '' }),
      ];
      serviceSpy.listAlgorithms.mockReturnValue(of(new ApiResponse(algos)));
      await createComponent();
      expect(component.algorithmOptions()).toEqual([
        { label: 'Algo A', value: 'a', meta: algos[0] },
        { label: 'b', value: 'b', meta: algos[1] },
      ]);
    });

    it('should set algorithmsError and clear loading on listAlgorithms error', async () => {
      serviceSpy.listAlgorithms.mockReturnValue(throwError(() => new Error('boom')));
      await createComponent();
      expect(component.algorithmsLoading()).toBe(false);
      expect(component.algorithmsError()).toBe(true);
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });
  });

  // ── 3. onAlgorithmSelected ─────────────────────────────────────────

  describe('onAlgorithmSelected', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should clear inputs form and selectedAlgorithm when name is null', () => {
      // First select an algorithm to populate the inputs FormRecord.
      component.onAlgorithmSelected('algo-1');
      expect(Object.keys(component.startForm.controls.inputs.controls).length).toBeGreaterThan(0);
      serviceSpy.getAlgorithm.mockClear();
      component.onAlgorithmSelected(null);
      expect(component.selectedAlgorithm()).toBeUndefined();
      expect(Object.keys(component.startForm.controls.inputs.controls)).toHaveLength(0);
      expect(serviceSpy.getAlgorithm).not.toHaveBeenCalled();
    });

    it('should fetch algorithm metadata and rebuild the inputs form', () => {
      const algo = buildAlgorithm();
      serviceSpy.getAlgorithm.mockReturnValue(of(new ApiResponse(algo)));
      component.onAlgorithmSelected('algo-1');
      expect(serviceSpy.getAlgorithm).toHaveBeenCalledWith('algo-1');
      expect(component.selectedAlgorithm()).toEqual(algo);
      const inputs = component.startForm.controls.inputs;
      expect(Object.keys(inputs.controls).sort()).toEqual(['enabled', 'label', 'threshold']);
      expect(inputs.controls['threshold'].value).toBe(50);
      expect(inputs.controls['enabled'].value).toBe(false);
      expect(inputs.controls['label'].value).toBeNull();
    });

    it('should mark required fields based on schema.required', () => {
      const algo = buildAlgorithm();
      serviceSpy.getAlgorithm.mockReturnValue(of(new ApiResponse(algo)));
      component.onAlgorithmSelected('algo-1');
      const inputs = component.startForm.controls.inputs;
      inputs.controls['threshold'].setValue(null);
      expect(inputs.controls['threshold'].errors?.['required']).toBeTruthy();
      inputs.controls['label'].setValue(null);
      // 'label' is not in required → null is acceptable
      expect(inputs.controls['label'].errors).toBeNull();
    });

    it('should call errorHandler on getAlgorithm error', () => {
      serviceSpy.getAlgorithm.mockReturnValue(throwError(() => new Error('nope')));
      component.onAlgorithmSelected('algo-1');
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });
  });

  // ── 4. File source ─────────────────────────────────────────────────

  describe('file source', () => {
    it('should hold the launch between the first file and the last matched column', async () => {
      await createComponent();
      expect(component.filePending()).toBe(false);
      component.hasFiles.set(true);
      expect(component.filePending()).toBe(true);
      component.onFileSelection(buildSelection());
      expect(component.filePending()).toBe(false);
      expect(component.startForm.controls.file.valid).toBe(true);

      component.onFileSelection(null);
      expect(component.filePending()).toBe(true);
      expect(component.startForm.controls.file.valid).toBe(false);
    });
  });

  // ── 5. submitGeneration ────────────────────────────────────────────

  describe('submitGeneration', () => {
    beforeEach(async () => {
      await createComponent();
      // Wire a selected algorithm so the inputs FormRecord has controls
      serviceSpy.getAlgorithm.mockReturnValue(of(new ApiResponse(buildAlgorithm())));
      component.onAlgorithmSelected('algo-1');
      component.startForm.patchValue({
        algorithmName: 'algo-1',
        generationName: 'My Gen',
      });
    });

    it('should not submit and flag the file control as invalid when no file is picked', () => {
      component.submitGeneration();
      expect(component.startForm.controls.file.invalid).toBe(true);
      expect(component.startForm.controls.file.errors?.['required']).toBeTruthy();
      expect(serviceSpy.startGeneration).not.toHaveBeenCalled();
    });

    it('should not call startGeneration when the form is invalid', () => {
      component.startForm.patchValue({ generationName: '' });
      component.onFileSelection(buildSelection());
      component.submitGeneration();
      expect(serviceSpy.startGeneration).not.toHaveBeenCalled();
      expect(component.submitting()).toBe(false);
    });

    it('should call startGeneration on the happy path and reset form/file', () => {
      component.onFileSelection(buildSelection());
      component.submitGeneration();
      expect(serviceSpy.startGeneration).toHaveBeenCalledTimes(1);
      const payload = serviceSpy.startGeneration.mock.calls[0][0] as CreateGenerationPayload;
      expect(payload.name).toBe('My Gen');
      expect(payload.columnMapping).toEqual(buildSelection().mapping);
      expect(payload.algorithmName).toBe('algo-1');
      expect(payload.file.name).toBe('mars.csv');
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'ALGORITHM_HUB.SUCCESS.GENERATION_STARTED',
        VALIDATION_TYPE,
      );
      expect(component.startForm.controls.file.value).toBeNull();
      expect(component.startForm.controls.file.touched).toBe(false);
      expect(component.submitting()).toBe(false);
    });

    it('should refresh generations after a successful submit', () => {
      component.onFileSelection(buildSelection());
      serviceSpy.listGenerations.mockClear();
      component.submitGeneration();
      expect(serviceSpy.invalidate).toHaveBeenCalled();
      expect(serviceSpy.listGenerations).toHaveBeenCalled();
    });

    it('should call errorHandler and clear submitting on submit error', () => {
      serviceSpy.startGeneration.mockReturnValue(throwError(() => new Error('fail')));
      component.onFileSelection(buildSelection());
      component.submitGeneration();
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
      expect(component.submitting()).toBe(false);
    });

    // HttpClient fails with an HttpErrorResponse; the backend's message is in its body.
    it("shows the server's message when the generation cannot be started", () => {
      serviceSpy.startGeneration.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: { data: 'A column is used twice: 541448000000000001', error_code: 2026 },
            }),
        ),
      );
      component.onFileSelection(buildSelection());
      component.submitGeneration();
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(
        'A column is used twice: 541448000000000001',
      );
      expect(component.submitting()).toBe(false);
    });

    it('should strip empty optional inputs but keep required ones', () => {
      component.startForm.controls.inputs.controls['threshold'].setValue(70);
      component.startForm.controls.inputs.controls['label'].setValue('');
      component.onFileSelection(buildSelection());
      component.submitGeneration();
      const payload = serviceSpy.startGeneration.mock.calls[0][0] as CreateGenerationPayload;
      expect(payload.inputs['threshold']).toBe(70);
      expect(payload.inputs['label']).toBeUndefined();
    });
  });

  // ── 6. Generations list ───────────────────────────────────────────

  describe('generations list', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should populate generations, pagination and lastRefreshedAt on success', () => {
      const list = [buildGeneration({ id: 1 }), buildGeneration({ id: 2 })];
      const pagination = new Pagination(2, 20, 25, 2);
      serviceSpy.listGenerations.mockReturnValue(of(new ApiResponsePaginated(list, pagination)));
      component.loadGenerations(2);
      expect(component.generations()).toEqual(list);
      expect(component.generationsPagination().total_pages).toBe(2);
      expect(component.generationsFilter().page).toBe(2);
      expect(component.lastRefreshedAt()).not.toBeNull();
      expect(component.hasMorePages()).toBe(true);
    });

    it('should clear loading and call errorHandler on error', () => {
      serviceSpy.listGenerations.mockReturnValue(throwError(() => new Error('boom')));
      component.loadGenerations();
      expect(component.generationsLoading()).toBe(false);
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });

    it('refreshGenerations should invalidate cache and re-fetch the current page', () => {
      component.generationsFilter.update((f) => ({ ...f, page: 3 }));
      serviceSpy.listGenerations.mockClear();
      component.refreshGenerations();
      expect(serviceSpy.invalidate).toHaveBeenCalled();
      const callArg = serviceSpy.listGenerations.mock.calls[0][0] as GenerationQuery;
      expect(callArg.page).toBe(3);
    });

    it('goToPage should ignore invalid page numbers', () => {
      component.generationsPagination.set(new Pagination(1, 20, 0, 1));
      serviceSpy.listGenerations.mockClear();
      component.goToPage(0);
      component.goToPage(99);
      expect(serviceSpy.listGenerations).not.toHaveBeenCalled();
    });

    it('goToPage should re-fetch on a valid page', () => {
      component.generationsPagination.set(new Pagination(1, 20, 40, 2));
      serviceSpy.listGenerations.mockClear();
      component.goToPage(2);
      expect(serviceSpy.listGenerations).toHaveBeenCalled();
      expect(component.generationsFilter().page).toBe(2);
    });
  });

  // ── 7. Generation expansion ───────────────────────────────────────

  describe('toggleGeneration', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should expand and fetch keys for a new generation', () => {
      serviceSpy.getGenerationKeys.mockClear();
      component.toggleGeneration(5);
      expect(component.expandedGenerationId()).toBe(5);
      expect(serviceSpy.getGenerationKeys).toHaveBeenCalledWith(
        5,
        expect.objectContaining({ page: 1 }),
      );
      expect(component.keysFor(5)).toEqual([buildKey(10)]);
    });

    it('should collapse the same generation without re-fetching', () => {
      component.toggleGeneration(5);
      serviceSpy.getGenerationKeys.mockClear();
      component.toggleGeneration(5);
      expect(component.expandedGenerationId()).toBeNull();
      expect(serviceSpy.getGenerationKeys).not.toHaveBeenCalled();
    });

    it('should not re-fetch when expanding a generation whose keys are cached', () => {
      component.toggleGeneration(5); // fetches
      serviceSpy.getGenerationKeys.mockClear();
      component.toggleGeneration(7); // different one - fetches
      expect(serviceSpy.getGenerationKeys).toHaveBeenCalledTimes(1);
      serviceSpy.getGenerationKeys.mockClear();
      component.toggleGeneration(5); // toggles 7 off implicitly via switch
      // Now expanding 5 should not re-fetch because it's cached
      expect(serviceSpy.getGenerationKeys).not.toHaveBeenCalled();
    });

    it('should load why the run failed and which columns it read', () => {
      const detail = buildDetail({
        id: 5,
        status: GenerationStatus.FAILED,
        error_code: 'FILE_EMPTY',
      });
      serviceSpy.getGeneration.mockReturnValue(of(new ApiResponse(detail)));
      component.toggleGeneration(5);
      expect(serviceSpy.getGeneration).toHaveBeenCalledWith(5);
      expect(component.generationDetailById().get(5)).toEqual(detail);

      // Final: there is nothing more to learn about it.
      component.toggleGeneration(5);
      component.toggleGeneration(5);
      expect(serviceSpy.getGeneration).toHaveBeenCalledTimes(1);
    });

    // An older service has no such route; the row shows its keys without it.
    it('should stay quiet when the detail cannot be loaded', () => {
      serviceSpy.getGeneration.mockReturnValue(throwError(() => new Error('404')));
      component.toggleGeneration(5);
      expect(component.keysFor(5)).toEqual([buildKey(10)]);
      expect(errorHandlerSpy.handleError).not.toHaveBeenCalled();
    });

    it('should call errorHandler if loadKeysForGeneration fails', () => {
      serviceSpy.getGenerationKeys.mockReturnValue(throwError(() => new Error('x')));
      component.toggleGeneration(9);
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
      expect(component.isKeysLoadingFor(9)).toBe(false);
    });
  });

  // ── 7b. Whether the generated keys are standard ───────────────────

  describe('conformity of the generated keys', () => {
    const shares = (id: number): AllocationKeyPartialDTO => ({
      ...buildKey(id),
      iterations: buildKeyDetail(id).iterations,
    });

    function listed(...keys: AllocationKeyPartialDTO[]): void {
      serviceSpy.getGenerationKeys.mockReturnValue(
        of(new ApiResponsePaginated(keys, new Pagination(1, 50, keys.length, 1))),
      );
    }

    function statuses(): (string | null | undefined)[] {
      const { conformityById } = component.keyExpandStateFor(1);
      return [10, 11].map((id) => {
        const conformity = conformityById.get(id);
        return conformity ? conformity.status : conformity;
      });
    }

    beforeEach(async () => {
      await createComponent();
      listed(shares(10), shares(11));
    });

    it('asks for the status of each key, and shows them as they come', () => {
      const answers = new Subject<KeyConformityDTO[]>();
      keyConformitySpy.evaluateAll.mockReturnValue(answers);
      component.toggleGeneration(1);
      expect(keyConformitySpy.evaluateAll).toHaveBeenCalledWith([
        expect.objectContaining({ iterations: shares(10).iterations }),
        expect.objectContaining({ iterations: shares(11).iterations }),
      ]);
      expect(statuses()).toEqual([undefined, undefined]);
      answers.next([STANDARD]);
      expect(statuses()).toEqual(['STANDARD', undefined]);
      answers.next([STANDARD, { ...STANDARD, status: 'NON_STANDARD' }]);
      expect(statuses()).toEqual(['STANDARD', 'NON_STANDARD']);
    });

    it('says so when the service stops answering, and keeps what it had said', () => {
      const answers = new Subject<KeyConformityDTO[]>();
      keyConformitySpy.evaluateAll.mockReturnValue(answers);
      component.toggleGeneration(1);
      answers.next([STANDARD]);
      answers.error(new Error('down'));
      expect(statuses()).toEqual(['STANDARD', null]);
      expect(errorHandlerSpy.handleError).not.toHaveBeenCalled();
    });

    it('never judges a key it was not given the shares of', () => {
      listed(buildKey(10), shares(11));
      component.toggleGeneration(1);
      expect(keyConformitySpy.evaluateAll.mock.lastCall?.[0]).toHaveLength(1);
      expect(statuses()).toEqual([null, 'STANDARD']);
    });
  });

  // ── 8. Key expansion ──────────────────────────────────────────────

  describe('toggleKey', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should expand a key and fetch its detail', () => {
      component.toggleKey(11);
      expect(component.expandedKeyId()).toBe(11);
      expect(serviceSpy.getKey).toHaveBeenCalledWith(11);
    });

    it('should collapse the same key without re-fetching', () => {
      component.toggleKey(11);
      serviceSpy.getKey.mockClear();
      component.toggleKey(11);
      expect(component.expandedKeyId()).toBeNull();
      expect(serviceSpy.getKey).not.toHaveBeenCalled();
    });

    it('should store the detail by id on success', () => {
      const detail = buildKeyDetail(11);
      serviceSpy.getKey.mockReturnValue(of(new ApiResponse(detail)));
      component.toggleKey(11);
      expect(component.keyExpandStateFor(0).detailById.get(11)).toEqual(detail);
    });

    it('should call errorHandler on detail fetch error', () => {
      serviceSpy.getKey.mockReturnValue(throwError(() => new Error('nope')));
      component.toggleKey(11);
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });
  });

  // ── 9. Save / Delete with confirmation ────────────────────────────

  describe('save / delete', () => {
    beforeEach(async () => {
      await createComponent();
    });

    function fireAccept(): void {
      const calls = confirmationSpy.confirm.mock.calls;
      const args = calls[calls.length - 1][0] as Confirmation;
      const accept = args.accept as () => void;
      accept();
    }

    it('saveKey should confirm, then save the key as any other one', () => {
      component.saveKey(10);
      expect(confirmationSpy.confirm).toHaveBeenCalled();
      expect(keyServiceSpy.addKey).not.toHaveBeenCalled();
      fireAccept();
      const { name, description } = buildKeyDetail(10);
      expect(serviceSpy.getKey).toHaveBeenCalledWith(10);
      // No id and no surplus: the CRM refuses a property it does not know.
      expect(keyServiceSpy.addKey).toHaveBeenCalledWith({
        name,
        description,
        iterations: [
          {
            number: 1,
            energy_allocated_percentage: 1,
            consumers: [{ name: 'A', energy_allocated_percentage: -1 }],
          },
        ],
      });
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'ALGORITHM_HUB.SUCCESS.KEY_SAVED',
        VALIDATION_TYPE,
      );
    });

    it('saveKey should report errors via errorHandler', () => {
      keyServiceSpy.addKey.mockReturnValue(throwError(() => new Error('fail')));
      component.saveKey(33);
      fireAccept();
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });

    it('deleteKey should remove the key from the cached maps on success', () => {
      // pre-load some keys for a generation, including the one to be deleted
      component.toggleGeneration(1);
      serviceSpy.getKey.mockReturnValue(of(new ApiResponse(buildKeyDetail(10))));
      component.toggleKey(10);
      expect(component.keyExpandStateFor(0).detailById.has(10)).toBe(true);

      component.deleteKey(10);
      fireAccept();
      expect(serviceSpy.deleteKey).toHaveBeenCalledWith(10);
      expect(component.keysFor(1)?.find((k) => k.id === 10)).toBeUndefined();
      expect(component.keyExpandStateFor(0).detailById.has(10)).toBe(false);
      expect(component.expandedKeyId()).toBeNull();
    });

    it('deleteKey should report errors via errorHandler', () => {
      serviceSpy.deleteKey.mockReturnValue(throwError(() => new Error('boom')));
      component.deleteKey(10);
      fireAccept();
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });

    it('deleteGeneration should remove the generation and its cached children', () => {
      // seed the generations list with the target
      component.generations.set([buildGeneration({ id: 1 }), buildGeneration({ id: 2 })]);
      component.toggleGeneration(1); // populates keysByGeneration for 1
      component.deleteGeneration(1);
      fireAccept();
      expect(serviceSpy.deleteGeneration).toHaveBeenCalledWith(1);
      expect(component.generations().map((g) => g.id)).toEqual([2]);
      expect(component.keysFor(1)).toBeUndefined();
      expect(component.expandedGenerationId()).toBeNull();
    });

    it('deleteGeneration should report errors via errorHandler', () => {
      serviceSpy.deleteGeneration.mockReturnValue(throwError(() => new Error('fail')));
      component.deleteGeneration(1);
      fireAccept();
      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });
  });

  // ── 10. Template helpers ──────────────────────────────────────────

  describe('template helpers', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('isGenerationExpanded reflects expandedGenerationId', () => {
      component.expandedGenerationId.set(7);
      expect(component.isGenerationExpanded(7)).toBe(true);
      expect(component.isGenerationExpanded(8)).toBe(false);
    });

    it('isKeysLoadingFor reflects keysLoadingId', () => {
      component.toggleGeneration(7); // resolves synchronously thanks to of(), so loading is back to null
      expect(component.isKeysLoadingFor(7)).toBe(false);
    });

    it('keyExpandStateFor exposes the current expansion snapshot', () => {
      component.expandedKeyId.set(42);
      const state = component.keyExpandStateFor(1);
      expect(state.expandedKeyId).toBe(42);
      expect(state.loadingId).toBeNull();
      expect(state.detailById).toBeInstanceOf(Map);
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
      component.startForm.patchValue({
        algorithmName: 'brute_force',
        generationName: 'February run',
        idSharingOperation: 7,
        periodStart: new Date(2025, 1, 1),
        periodEnd: new Date(2025, 1, 28),
      });
    }

    it('should default to the file source', async () => {
      await createComponent();
      expect(component.usingCrmSource()).toBe(false);
      expect(component.startForm.controls.inputSource.value).toBe('file');
    });

    it('should default the period to the last complete month', async () => {
      await createComponent();
      const start = component.startForm.controls.periodStart.value;
      const end = component.startForm.controls.periodEnd.value;
      if (!start || !end) throw new Error('the default period was not applied');
      // Whatever "today" is, the default window must sit entirely in the past
      // and start on the 1st — the current month is partial by definition.
      expect(start.getDate()).toBe(1);
      expect(end.getTime()).toBeLessThan(new Date().getTime());
    });

    it('should stop requiring the file once the CRM source is chosen', async () => {
      await createComponent();
      selectCrmSource();
      expect(component.startForm.controls.file.valid).toBe(true);
      expect(component.startForm.valid).toBe(true);
    });

    it('should require the operation and period on the CRM source', async () => {
      await createComponent();
      component.onSourceChange('crm');
      component.startForm.patchValue({
        algorithmName: 'brute_force',
        generationName: 'February run',
        idSharingOperation: null,
        periodStart: null,
        periodEnd: null,
      });
      expect(component.startForm.valid).toBe(false);
    });

    it('should restore the file requirement when switching back', async () => {
      // The reverse direction matters just as much: a leftover required on
      // periodStart would block the file path with no visible error.
      await createComponent();
      selectCrmSource();
      component.onSourceChange('file');
      expect(component.startForm.controls.file.valid).toBe(false);
      component.onFileSelection(buildSelection());
      expect(component.startForm.valid).toBe(true);
    });

    it('should load the sharing operations and auto-select a lone one', async () => {
      await createComponent();
      component.onSourceChange('crm');
      await fixture.whenStable();
      expect(sharingOperationServiceSpy.getSharingOperationList).toHaveBeenCalled();
      expect(component.startForm.controls.idSharingOperation.value).toBe(7);
    });

    it('should map a clean preview into the view model', async () => {
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();
      expect(component.crmPreview()?.ok).toBe(true);
      expect(component.crmPreview()?.meterCount).toBe(2);
      expect(component.crmReady()).toBe(true);
    });

    it('should expose gaps as warnings while staying submittable', async () => {
      // "Warn but allow": an incomplete meter must not disable the button.
      serviceSpy.previewCrmData.mockReturnValue(
        of(
          previewResponse({
            incomplete_meters: [
              { ean: '541448000000000001', readings: 2000, expected: 2880, missing: 880 },
            ],
          }),
        ),
      );
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();

      expect(component.crmPreview()?.incompleteMeters.length).toBe(1);
      expect(component.crmReady()).toBe(true);
    });

    it('should block submission when the period is rejected', async () => {
      serviceSpy.previewCrmData.mockReturnValue(
        of(
          previewResponse({
            can_generate: false,
            blockers: [{ error_code: 2019, message: 'duplicates', detail: 'imported twice' }],
          }),
        ),
      );
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();

      expect(component.crmReady()).toBe(false);
      component.submitGeneration();
      expect(serviceSpy.startGenerationFromCrm).not.toHaveBeenCalled();
    });

    it('should send local dates, never UTC-shifted ones', async () => {
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();
      component.submitGeneration();

      expect(serviceSpy.startGenerationFromCrm).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'February run',
          algorithmName: 'brute_force',
          idSharingOperation: 7,
          // 1 February local midnight must not become 31 January.
          periodStart: '2025-02-01',
          periodEnd: '2025-02-28',
        }),
      );
      expect(serviceSpy.startGeneration).not.toHaveBeenCalled();
    });

    it('should surface a failed preview in the panel rather than as a toast', async () => {
      serviceSpy.previewCrmData.mockReturnValue(throwError(() => new Error('offline')));
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();

      expect(component.crmPreviewFailed()).toBe(true);
      expect(component.crmPreview()).toBeNull();
      expect(errorHandlerSpy.handleError).not.toHaveBeenCalled();
    });

    it('should clear the preview when switching back to the file source', async () => {
      await createComponent();
      selectCrmSource();
      component.onSourceChange('crm');
      await fixture.whenStable();
      expect(component.crmPreview()).not.toBeNull();

      component.onSourceChange('file');
      expect(component.crmPreview()).toBeNull();
      expect(component.crmPreviewFailed()).toBe(false);
    });
  });
});

// ── Rendered: from the dropped file to the request ───────────────────

/** The canonical CSV the server answers: two consumers and a producer. */
const CANONICAL = [
  '#optimce-consumption-v1;format=resa;restored_cells=0',
  'timestamp,consumption:541448000000000001,consumption:541448000000000002,injection:541448000000000003',
  '2025-03-01T11:00:00Z,0.125,0.310,1.250',
].join('\n');

describe('AllocationGenerationHub file source (rendered)', () => {
  let fixture: ComponentFixture<AllocationGenerationHub>;
  let startGeneration: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    startGeneration = vi
      .fn()
      .mockReturnValue(of(new ApiResponse({ id: 99, status: GenerationStatus.PENDING })));
    await TestBed.configureTestingModule({
      imports: [AllocationGenerationHub, TranslateModule.forRoot()],
      providers: [
        {
          provide: AllocationGenerationService,
          useValue: {
            listAlgorithms: vi.fn().mockReturnValue(of(new ApiResponse([buildAlgorithm()]))),
            getAlgorithm: vi.fn().mockReturnValue(of(new ApiResponse(buildAlgorithm()))),
            listGenerations: vi
              .fn()
              .mockReturnValue(of(new ApiResponsePaginated([], new Pagination(1, 20, 0, 0)))),
            startGeneration,
            invalidate: vi.fn(),
          },
        },
        { provide: SharingOperationService, useValue: { getSharingOperationList: vi.fn() } },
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
    fixture = TestBed.createComponent(AllocationGenerationHub);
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

  it('should launch with the chosen consumers under the names they were given', async () => {
    const component = fixture.componentInstance;
    component.onAlgorithmSelected('algo-1');
    component.startForm.patchValue({ algorithmName: 'algo-1', generationName: 'Mars' });
    await drop('algorithm-hub');
    expect(submitButton('algorithm-hub')?.disabled).toBe(false);

    const name = query<HTMLInputElement>('consumption-mapping__name--1');
    if (!name) throw new Error('no name field');
    name.value = '';
    name.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(submitButton('algorithm-hub')?.disabled).toBe(true);

    name.value = 'Boulangerie';
    name.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    submitButton('algorithm-hub')?.click();
    await fixture.whenStable();

    expect(startGeneration).toHaveBeenCalledTimes(1);
    const payload = startGeneration.mock.calls[0][0] as CreateGenerationPayload;
    expect(payload.file.size).toBe(CANONICAL.length);
    expect(payload.columnMapping).toEqual({
      consumers: {
        '541448000000000001': 'consumption:541448000000000001',
        Boulangerie: 'consumption:541448000000000002',
      },
      injection: ['injection:541448000000000003'],
    });
    expect(query('algorithm-hub__files')).toBeNull();
    expect(query('algorithm-hub__file-missing')).toBeNull();
  });
});
