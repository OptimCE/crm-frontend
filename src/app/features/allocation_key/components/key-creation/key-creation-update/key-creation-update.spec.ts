import { HttpErrorResponse } from '@angular/common/http';
import { Component, input, NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Observable, of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { DialogService, DynamicDialogRef } from 'primeng/dynamicdialog';

import { KeyCreationUpdate } from './key-creation-update';
import { BackArrow } from '../../../../../layout/back-arrow/back-arrow';
import { AgGridAngular } from 'ag-grid-angular';
import { KeyService } from '../../../../../shared/services/key.service';
import { SnackbarNotification } from '../../../../../shared/services-ui/snackbar.notifcation.service';
import { ErrorMessageHandler } from '../../../../../shared/services-ui/error.message.handler';
import { VALIDATION_TYPE } from '../../../../../core/dtos/notification';
import { ApiResponse } from '../../../../../core/dtos/api.response';
import {
  ConformityStatus,
  EvaluatedKeyDTO,
  KeyConformityDTO,
  KeyDTO,
  KeyRulesDTO,
} from '../../../../../shared/dtos/key.dtos';
import {
  KeyConformityService,
  LiveConformity,
  NO_CONFORMITY,
} from '../../../../../shared/services/key-conformity.service';
import { ColDef, GridApi, GridReadyEvent, NewValueParams } from 'ag-grid-community';
import { KeyTableRow } from '../../../../../shared/types/key.types';

// ── Stubs ──────────────────────────────────────────────────────────

@Component({ selector: 'app-back-arrow', standalone: true, template: '' })
class BackArrowStub {
  readonly url = input.required<string>();
  readonly text = input.required<string>();
}

@Component({ selector: 'app-ag-grid-angular', standalone: true, template: '' })
class AgGridStub {}

// ── Translations map ───────────────────────────────────────────────

const TRANSLATIONS: Record<string, string> = {
  'KEY.TABLE.COLUMNS.ITERATION_NUMBER_LABEL': 'Iteration',
  'KEY.TABLE.COLUMNS.ITERATION_TOOLTIP': 'Iteration tooltip',
  'KEY.TABLE.DELETE_ITERATION_BUTTON_LABEL': 'Delete iteration',
  'KEY.TABLE.COLUMNS.VA_PERCENTAGE_LABEL': 'VA %',
  'KEY.TABLE.COLUMNS.VA_PERCENTAGE_TOOLTIP': 'VA tooltip',
  'KEY.TABLE.COLUMNS.CONSUMER_LABEL': 'Consumer',
  'KEY.TABLE.COLUMNS.CONSUMER_NAME_LABEL': 'Name',
  'KEY.TABLE.COLUMNS.CONSUMER_VAP_LABEL': 'VAP %',
  'KEY.TABLE.COLUMNS.CONSUMER_VAP_TOOLTIP': 'VAP tooltip',
  'KEY.TABLE.DELETE_CONSUMER_BUTTON_LABEL': 'Delete consumer',
  VAP_HEADER: 'VAP header',
  'KEY.CREATE.ERROR.NO_ITERATION': 'No iteration',
  'KEY.CREATE.ERROR.NO_CONSUMERS': 'No consumers',
  'KEY.CREATE.ERROR.INVALID': 'Invalid key',
  'KEY.CREATE.ERROR.CONSUMER_NAME_REQUIRED': 'Consumer name required',
  'KEY.CREATE.ERROR.NO_CHANGE': 'No change',
  CREATE_ALLOCATION_KEY_NO_CHANGE: 'No change',
  'KEY.CREATE.PRORATA_LABEL': 'Prorata',
  'KEY.SUCCESS.KEY_ADDED': 'Key added',
  'KEY.SUCCESS.KEY_UPDATED': 'Key updated',
};

// ── Helpers ────────────────────────────────────────────────────────

function buildKey(overrides: Partial<KeyDTO> = {}): KeyDTO {
  return {
    id: 1,
    name: 'Test Key',
    description: 'Test Description',
    iterations: [
      {
        id: 1,
        number: 1,
        energy_allocated_percentage: 1,
        consumers: [{ id: 1, name: 'Consumer A', energy_allocated_percentage: 1 }],
      },
    ],
    ...overrides,
  };
}

function buildEmptyKey(): KeyDTO {
  return { id: -1, name: '', description: '', iterations: [] };
}

const CWAPE_RULES: KeyRulesDTO = {
  regulator: 'BE-WAL-CWAPE',
  evaluated: true,
  max_iterations: 3,
  key_types: ['EGALITARIAN', 'SPECIFIC', 'PRORATA'],
  reference: null,
};

function conformity(
  status: ConformityStatus,
  overrides: Partial<KeyConformityDTO> = {},
): KeyConformityDTO {
  return { status, regulator: 'BE-WAL-CWAPE', reasons: [], iterations: [], ...overrides };
}

// ── Test Suite ─────────────────────────────────────────────────────

describe('KeyCreationUpdate', () => {
  let component: KeyCreationUpdate;
  let fixture: ComponentFixture<KeyCreationUpdate>;

  let keyServiceSpy: {
    getKey: ReturnType<typeof vi.fn>;
    addKey: ReturnType<typeof vi.fn>;
    updateKey: ReturnType<typeof vi.fn>;
  };
  let routerSpy: { navigate: ReturnType<typeof vi.fn> };
  let translateService: TranslateService;
  let snackbarSpy: { openSnackBar: ReturnType<typeof vi.fn> };
  let errorHandlerSpy: { handleError: ReturnType<typeof vi.fn> };
  let queryParamSubject: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let gridApiMock: { refreshCells: ReturnType<typeof vi.fn> };
  let dialogServiceSpy: { open: ReturnType<typeof vi.fn> };
  let dialogCloseSubject: Subject<string[] | null>;
  /** What the backend says of the key on screen. */
  let live: BehaviorSubject<LiveConformity>;
  /** Every key handed over for evaluation. */
  let drafts: (EvaluatedKeyDTO | null)[];
  let rules: KeyRulesDTO | null;

  /** Sets history.state portably (works in both browser and node envs). */
  function setHistoryState(state: Record<string, unknown>): void {
    if (typeof history !== 'undefined' && typeof history.replaceState === 'function') {
      history.replaceState(state, '');
    } else {
      (globalThis as Record<string, unknown>)['history'] = { state, replaceState: vi.fn() };
    }
  }

  /** Sets up the gridApi mock on the component so refreshGrid() works. */
  function setupGridApi(): void {
    component.onGridReady({ api: gridApiMock } as unknown as GridReadyEvent);
  }

  /** Creates fixture, component instance and runs ngOnInit (default: no route id).
   *  If preInitFn is provided, it runs before ngOnInit (useful for setting gridApi early). */
  async function createComponent(preInitFn?: () => void): Promise<void> {
    fixture = TestBed.createComponent(KeyCreationUpdate);
    component = fixture.componentInstance;
    if (preInitFn) {
      preInitFn();
    }
    component.ngOnInit();
    await fixture.whenStable();
  }

  beforeEach(async () => {
    // Reset statics
    KeyCreationUpdate.displayedNumbers.clear();
    KeyCreationUpdate.lastNumberCellStyleNumber = 0;

    queryParamSubject = new BehaviorSubject(convertToParamMap({}));
    live = new BehaviorSubject(NO_CONFORMITY);
    drafts = [];
    rules = CWAPE_RULES;
    keyServiceSpy = {
      // `queryParamSubject` is shared by every component this file creates, and components are
      // never destroyed, so any push of `?id=` reaches earlier instances too. Without a default
      // observable here, those instances call `.subscribe()` on undefined and the uncaught error
      // leaks into whichever spec file is running (they share one process).
      getKey: vi.fn().mockReturnValue(of(new ApiResponse<KeyDTO>(buildKey()))),
      addKey: vi.fn(),
      updateKey: vi.fn(),
    };
    routerSpy = { navigate: vi.fn().mockResolvedValue(true) };
    snackbarSpy = { openSnackBar: vi.fn() };
    errorHandlerSpy = { handleError: vi.fn() };
    gridApiMock = { refreshCells: vi.fn() };
    dialogCloseSubject = new Subject<string[] | null>();
    dialogServiceSpy = {
      open: vi.fn().mockReturnValue({
        onClose: dialogCloseSubject.asObservable(),
        destroy: vi.fn(),
      } as unknown as DynamicDialogRef),
    };

    // Ensure history.state is never null (test environment default)
    if (typeof history !== 'undefined') {
      history.replaceState({}, '');
    } else {
      // Node environment: provide a minimal history mock
      (globalThis as Record<string, unknown>)['history'] = { state: {}, replaceState: vi.fn() };
    }

    await TestBed.configureTestingModule({
      imports: [KeyCreationUpdate, TranslateModule.forRoot()],
      providers: [
        { provide: KeyService, useValue: keyServiceSpy },
        {
          provide: KeyConformityService,
          useValue: {
            live: (typed: Observable<EvaluatedKeyDTO | null>): Observable<LiveConformity> => {
              typed.subscribe((draft) => drafts.push(draft));
              return live;
            },
            rules: (): Observable<KeyRulesDTO | null> => of(rules),
          },
        },
        { provide: Router, useValue: routerSpy },
        { provide: SnackbarNotification, useValue: snackbarSpy },
        { provide: ErrorMessageHandler, useValue: errorHandlerSpy },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParamSubject.asObservable() } },
      ],
    })
      .overrideComponent(KeyCreationUpdate, {
        remove: { imports: [BackArrow, AgGridAngular] },
        add: {
          imports: [BackArrowStub, AgGridStub],
          schemas: [NO_ERRORS_SCHEMA],
          // The component provides the real DialogService; override it so no dialog is created.
          providers: [{ provide: DialogService, useValue: dialogServiceSpy }],
        },
      })
      .compileComponents();

    translateService = TestBed.inject(TranslateService);
    vi.spyOn(translateService, 'instant').mockImplementation((key: string | string[]) => {
      if (Array.isArray(key))
        return key.reduce((acc, k) => ({ ...acc, [k]: TRANSLATIONS[k] ?? k }), {});
      return TRANSLATIONS[key] ?? key;
    });
  });

  // ── 1. Initialization ────────────────────────────────────────────

  describe('ngOnInit', () => {
    describe('fallback path (no id, no state)', () => {
      beforeEach(async () => {
        await createComponent();
        setupGridApi();
      });

      it('should create the component', () => {
        expect(component).toBeTruthy();
      });

      it('should have loaded column definitions and error messages', () => {
        // loadColumnDefinitions and loadErrorMessages both call translate.get in ngOnInit
        expect(component.colDefs().length).toBeGreaterThan(0);
      });

      // The delete columns' headers get cut off, and their cells are icon-only buttons.
      it.each(['delete1', 'delete'])(
        'should repeat the %s column header as its tooltip',
        (field) => {
          const column = component
            .colDefs()
            .find((def): def is ColDef<KeyTableRow> => 'field' in def && def.field === field);
          expect(column?.headerTooltip).toBeTruthy();
          expect(column?.headerTooltip).toBe(column?.headerName);
        },
      );

      // BUG: the help columns also set headerTooltip, and TooltipModule is registered here, so
      // hovering their header showed the help text twice: AG Grid's tooltip on top of
      // HeaderWithHelper's title. Unlike the plain delete headers, they need no AG Grid tooltip.
      it("should leave the help columns' text to HeaderWithHelper alone", () => {
        const helpColumns = component
          .colDefs()
          .flatMap((def) => ('children' in def ? def.children : [def]))
          .filter((col): col is ColDef<KeyTableRow> => !('children' in col))
          .filter((col) => col.headerComponent === 'headerHelperRenderer');
        expect(
          helpColumns.map((col) => [
            col.field,
            (col.headerComponentParams as { tooltip: string }).tooltip,
          ]),
        ).toEqual([
          ['number', 'KEY.TABLE.COLUMNS.ITERATION_TOOLTIP'],
          ['va_percentage', 'KEY.TABLE.COLUMNS.VA_PERCENTAGE_TOOLTIP'],
          ['vp_percentage', 'KEY.TABLE.COLUMNS.CONSUMER_VAP_TOOLTIP'],
        ]);
        expect(
          helpColumns
            .filter((col) => 'headerTooltip' in col || 'headerTooltipValueGetter' in col)
            .map((col) => col.field),
        ).toEqual([]);
      });

      it('should reset keyInput to null', () => {
        expect(component.keyInput).toBeNull();
      });

      it('should create formGroup with name, description, and key_data controls', () => {
        expect(component.formGroup.get('name')).toBeTruthy();
        expect(component.formGroup.get('description')).toBeTruthy();
        expect(component.formGroup.get('key_data')).toBeTruthy();
      });

      it('should create an empty key with no iterations', () => {
        expect(component.key).toEqual({
          id: -1,
          name: '',
          description: '',
          iterations: [],
        });
      });

      it('should set isLoaded to true', () => {
        expect(component.isLoaded()).toBe(true);
      });
    });

    describe('with route id param', () => {
      it('should fetch key from service and initialize', async () => {
        const key = buildKey();
        keyServiceSpy.getKey.mockReturnValue(of(new ApiResponse(key)));
        queryParamSubject.next(convertToParamMap({ id: '1' }));

        await createComponent();

        expect(keyServiceSpy.getKey).toHaveBeenCalledWith(1);
        expect(component.key.name).toBe('Test Key');
        expect(component.keyInput).toBeTruthy();
        expect(component.isLoaded()).toBe(true);
        expect(component.formGroup.get('name')?.value).toBe('Test Key');
        expect(component.formGroup.get('description')?.value).toBe('Test Description');
      });

      it('should deep clone keyInput so mutations do not affect it', async () => {
        const key = buildKey();
        keyServiceSpy.getKey.mockReturnValue(of(new ApiResponse(key)));
        queryParamSubject.next(convertToParamMap({ id: '1' }));

        await createComponent();

        component.key.name = 'MODIFIED';
        expect(component.keyInput?.name).toBe('Test Key');
      });

      it('should call errorHandler when API returns null response', async () => {
        keyServiceSpy.getKey.mockReturnValue(of(null));
        queryParamSubject.next(convertToParamMap({ id: '1' }));

        await createComponent();

        expect(errorHandlerSpy.handleError).toHaveBeenCalled();
      });

      // HttpClient fails with an HttpErrorResponse; the backend's message is in its body.
      it("shows the server's message when the key cannot be loaded", async () => {
        const apiError = new HttpErrorResponse({
          status: 404,
          error: { data: 'This allocation key does not exist', error_code: 31001 },
        });
        keyServiceSpy.getKey.mockReturnValue(throwError(() => apiError));
        queryParamSubject.next(convertToParamMap({ id: '1' }));

        await createComponent();

        expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(
          'This allocation key does not exist',
        );
      });

      it('should call errorHandler with null on non-ApiResponse error', async () => {
        keyServiceSpy.getKey.mockReturnValue(throwError(() => new Error('generic')));
        queryParamSubject.next(convertToParamMap({ id: '1' }));

        await createComponent();

        expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(null);
      });
    });

    describe('with history.state.keyData', () => {
      it('should initialize with transferred key data', async () => {
        const key = buildKey();
        setHistoryState({ keyData: key });

        await createComponent();

        expect(component.key.name).toBe('Test Key');
        expect(component.keyInput).toBeTruthy();
        expect(component.isLoaded()).toBe(true);

        setHistoryState({});
      });
    });

    describe('with history.state.consumers', () => {
      it('should create key with pre-populated consumer names', async () => {
        setHistoryState({ consumers: ['EAN1', 'EAN2', 'EAN3'] });

        await createComponent(() => {
          // gridApi must be set before ngOnInit because the consumers path calls refreshGrid()
          component.gridApi = gridApiMock as unknown as GridApi;
        });

        expect(component.key.iterations.length).toBe(1);
        expect(component.key.iterations[0].consumers.length).toBe(3);
        expect(component.key.iterations[0].consumers[0].name).toBe('EAN1');
        expect(component.key.iterations[0].consumers[1].name).toBe('EAN2');
        expect(component.key.iterations[0].consumers[2].name).toBe('EAN3');
        expect(component.isLoaded()).toBe(true);

        setHistoryState({});
      });

      it('should ignore EANs that are blank or repeated', async () => {
        setHistoryState({ consumers: ['EAN1', ' ', 'EAN1', 'EAN2'] });

        await createComponent(() => {
          component.gridApi = gridApiMock as unknown as GridApi;
        });

        expect(component.key.iterations[0].consumers.map((c) => c.name)).toEqual(['EAN1', 'EAN2']);

        setHistoryState({});
      });
    });
  });

  // ── 1b. Importing from a sharing operation ───────────────────────

  describe('importFromSharingOperation', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('is offered while creating a key', () => {
      expect(component.isCreationMode()).toBe(true);
    });

    it('is not offered while editing an existing key', async () => {
      keyServiceSpy.getKey.mockReturnValue(of(new ApiResponse<KeyDTO>(buildKey())));
      queryParamSubject.next(convertToParamMap({ id: '1' }));
      await fixture.whenStable();

      expect(component.isCreationMode()).toBe(false);
    });

    it('creates the first iteration and appends the imported EANs at 0 %', () => {
      component.importFromSharingOperation();
      dialogCloseSubject.next(['EAN-A', 'EAN-B']);

      expect(component.key.iterations.length).toBe(1);
      expect(component.key.iterations[0].consumers.map((c) => c.name)).toEqual(['EAN-A', 'EAN-B']);
      component.key.iterations[0].consumers.forEach((c) =>
        expect(c.energy_allocated_percentage).toBe(0),
      );
      expect(snackbarSpy.openSnackBar).toHaveBeenCalled();
    });

    it('appends to the participants already in the key, skipping the ones present', () => {
      component.importFromSharingOperation();
      dialogCloseSubject.next(['EAN-A', 'EAN-B']);

      component.importFromSharingOperation();
      dialogCloseSubject.next(['EAN-B', 'EAN-C']);

      expect(component.key.iterations[0].consumers.map((c) => c.name)).toEqual([
        'EAN-A',
        'EAN-B',
        'EAN-C',
      ]);
    });

    it('adds each participant to every iteration', () => {
      component.importFromSharingOperation();
      dialogCloseSubject.next(['EAN-A']);
      component.newIteration();

      component.importFromSharingOperation();
      dialogCloseSubject.next(['EAN-B']);

      expect(component.key.iterations.length).toBe(2);
      component.key.iterations.forEach((iteration) =>
        expect(iteration.consumers.map((c) => c.name)).toContain('EAN-B'),
      );
    });

    it('does nothing when the dialog is cancelled', () => {
      component.importFromSharingOperation();
      dialogCloseSubject.next(null);

      expect(component.key.iterations.length).toBe(0);
      expect(snackbarSpy.openSnackBar).not.toHaveBeenCalled();
    });
  });

  // ── 2. initializeWithData ────────────────────────────────────────

  describe('initializeWithData', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should set key, form values, rowData, and isLoaded', () => {
      const key = buildKey();
      component.initializeWithData(key);

      expect(component.key).toBe(key);
      expect(component.formGroup.get('name')?.value).toBe('Test Key');
      expect(component.formGroup.get('description')?.value).toBe('Test Description');
      expect(component.isLoaded()).toBe(true);
      expect(component.rowData().length).toBeGreaterThan(0);
    });
  });

  // ── 3. formatData ────────────────────────────────────────────────

  describe('formatData', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should return empty array when key has no iterations', () => {
      component.key = buildEmptyKey();
      expect(component.formatData()).toEqual([]);
    });

    it('should return one row per consumer', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.5,
            consumers: [
              { id: 1, name: 'A', energy_allocated_percentage: 0.6 },
              { id: 2, name: 'B', energy_allocated_percentage: 0.4 },
            ],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.5,
            consumers: [{ id: 3, name: 'A', energy_allocated_percentage: 1 }],
          },
        ],
      });

      const rows = component.formatData();
      expect(rows.length).toBe(3);
    });

    it('should format va_percentage as (energy*100)+%', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.5,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 1 }],
          },
        ],
      });

      const rows = component.formatData();
      expect(rows[0].va_percentage).toBe('50%');
    });

    it('should format vp_percentage as (energy*100)+% for normal consumers', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 1,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 0.75 }],
          },
        ],
      });

      const rows = component.formatData();
      expect(rows[0].vp_percentage).toBe('75%');
    });

    it('should show percentages without floating-point noise', () => {
      // 0.07 * 100 is 7.000000000000001 and 0.29 * 100 is 28.999999999999996.
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.07,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 0.29 }],
          },
        ],
      });

      const rows = component.formatData();
      expect(rows[0].va_percentage).toBe('7%');
      expect(rows[0].vp_percentage).toBe('29%');
    });

    it('should format vp_percentage as prorata label when energy is -1', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 1,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: -1 }],
          },
        ],
      });

      const rows = component.formatData();
      expect(rows[0].vp_percentage).toBe('Prorata');
    });

    it('should set number field from iteration.number', () => {
      component.key = buildKey();
      const rows = component.formatData();
      expect(rows[0].number).toBe(1);
    });
  });

  // ── 4. newConsumer ───────────────────────────────────────────────

  describe('newConsumer', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should add a consumer with percentage 0 to every iteration', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.5,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 0.5 }],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.5,
            consumers: [{ id: 2, name: 'A', energy_allocated_percentage: 0.5 }],
          },
        ],
      });

      component.newConsumer();

      expect(component.key.iterations[0].consumers.length).toBe(2);
      expect(component.key.iterations[1].consumers.length).toBe(2);
      expect(component.key.iterations[0].consumers[1].energy_allocated_percentage).toBe(0);
    });

    it('should add a consumer with percentage -1 when iteration is prorata', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 1,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: -1 }],
          },
        ],
      });

      component.newConsumer();

      expect(component.key.iterations[0].consumers[1].energy_allocated_percentage).toBe(-1);
    });

    it('gives each iteration a participant of its own, so that a share typed in one stays there', () => {
      component.key = buildKey({
        iterations: [1, 2].map((number) => ({
          id: number,
          number,
          energy_allocated_percentage: number === 1 ? 1 : 0,
          consumers: [{ id: number, name: 'A', energy_allocated_percentage: 1 }],
        })),
      });
      component.newConsumer();
      component.key.iterations[0].consumers[1].energy_allocated_percentage = 0.4;
      expect(component.key.iterations[1].consumers[1].energy_allocated_percentage).toBe(0);
    });

    it('should call refreshGrid', () => {
      component.key = buildKey();
      component.newConsumer();
      expect(gridApiMock.refreshCells).toHaveBeenCalled();
    });
  });

  // ── 5. newIterationCheck ─────────────────────────────────────────

  describe('newIterationCheck', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should return [1, [default consumer]] when no iterations', () => {
      component.key = buildEmptyKey();
      const [number, consumers] = component.newIterationCheck();
      expect(number).toBe(1);
      expect(consumers).toBeDefined();
      expect(consumers?.length).toBe(1);
      expect(consumers?.[0].energy_allocated_percentage).toBe(0);
    });

    it('should return [lastNumber+1, consumers] when iterations exist', () => {
      component.key = buildKey();
      const [number] = component.newIterationCheck();
      expect(number).toBe(2);
    });

    it('should return [-1, undefined] when already at 3 iterations', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.34,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.33,
            consumers: [{ id: 2, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 3,
            number: 3,
            energy_allocated_percentage: 0.33,
            consumers: [{ id: 3, name: 'A', energy_allocated_percentage: 1 }],
          },
        ],
      });
      const [number, consumers] = component.newIterationCheck();
      expect(number).toBe(-1);
      expect(consumers).toBeUndefined();
    });

    it('has no limit of its own when the regulator sets none', async () => {
      rules = { ...CWAPE_RULES, evaluated: false, max_iterations: null };
      await createComponent();
      component.key = buildKey({
        iterations: [1, 2, 3].map((number) => ({
          id: number,
          number,
          energy_allocated_percentage: number === 1 ? 1 : 0,
          consumers: [{ id: number, name: 'A', energy_allocated_percentage: 1 }],
        })),
      });
      expect(component.newIterationCheck()[0]).toBe(4);
    });
  });

  // ── 6. newIteration ──────────────────────────────────────────────

  describe('newIteration', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should add first iteration with one empty consumer and energy=1', () => {
      component.key = buildEmptyKey();
      component.newIteration();

      expect(component.key.iterations.length).toBe(1);
      expect(component.key.iterations[0].energy_allocated_percentage).toBe(1);
      expect(component.key.iterations[0].consumers.length).toBe(1);
      expect(component.key.iterations[0].consumers[0].name).toBe('');
    });

    it('should copy consumer names from previous iteration', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 1,
            consumers: [
              { id: 1, name: 'Consumer A', energy_allocated_percentage: 0.5 },
              { id: 2, name: 'Consumer B', energy_allocated_percentage: 0.5 },
            ],
          },
        ],
      });

      component.newIteration();

      expect(component.key.iterations.length).toBe(2);
      expect(component.key.iterations[1].consumers[0].name).toBe('Consumer A');
      expect(component.key.iterations[1].consumers[1].name).toBe('Consumer B');
    });

    it('starts from the shares of the last fixed iteration, a fixed specific key keeping them', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 1,
            consumers: [
              { id: 1, name: 'A', energy_allocated_percentage: 0.7 },
              { id: 2, name: 'B', energy_allocated_percentage: 0.3 },
            ],
          },
        ],
      });

      component.newIterationProrata();
      component.newIteration();

      expect(
        component.key.iterations[2].consumers.map((c) => c.energy_allocated_percentage),
      ).toEqual([0.7, 0.3]);
    });

    it('hands out 100 % of what is still in reserve, whatever the previous iterations do', () => {
      component.key = buildKey();
      component.newIteration();
      expect(component.key.iterations.map((it) => it.energy_allocated_percentage)).toEqual([1, 0]);
      expect(component.rowData().map((row) => row.va_percentage)).toEqual(['100%', '100%']);

      component.key = buildKey();
      component.key.iterations[0].energy_allocated_percentage = 0.6;
      component.newIteration();
      expect(component.key.iterations.map((it) => it.energy_allocated_percentage)).toEqual([
        0.6, 0.4,
      ]);
      expect(component.rowData().map((row) => row.va_percentage)).toEqual(['60%', '100%']);
    });

    it('should do nothing when already at 3 iterations', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.34,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.33,
            consumers: [{ id: 2, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 3,
            number: 3,
            energy_allocated_percentage: 0.33,
            consumers: [{ id: 3, name: 'A', energy_allocated_percentage: 1 }],
          },
        ],
      });

      component.newIteration();

      expect(component.key.iterations.length).toBe(3);
    });
  });

  // ── 7. newIterationProrata ───────────────────────────────────────

  describe('newIterationProrata', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should add iteration with all consumer percentages set to -1', () => {
      component.key = buildEmptyKey();
      component.newIterationProrata();

      expect(component.key.iterations.length).toBe(1);
      component.key.iterations[0].consumers.forEach((c) => {
        expect(c.energy_allocated_percentage).toBe(-1);
      });
    });

    it('should copy consumer names from previous iteration', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 1,
            consumers: [
              { id: 1, name: 'X', energy_allocated_percentage: 0.5 },
              { id: 2, name: 'Y', energy_allocated_percentage: 0.5 },
            ],
          },
        ],
      });

      component.newIterationProrata();

      expect(component.key.iterations[1].consumers[0].name).toBe('X');
      expect(component.key.iterations[1].consumers[1].name).toBe('Y');
      expect(component.key.iterations[1].consumers[0].energy_allocated_percentage).toBe(-1);
      expect(component.key.iterations[1].consumers[1].energy_allocated_percentage).toBe(-1);
    });

    it('should set energy_allocated_percentage to 1 on the iteration itself', () => {
      component.key = buildEmptyKey();
      component.newIterationProrata();
      expect(component.key.iterations[0].energy_allocated_percentage).toBe(1);
    });

    it('should do nothing when already at 3 iterations', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.34,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.33,
            consumers: [{ id: 2, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 3,
            number: 3,
            energy_allocated_percentage: 0.33,
            consumers: [{ id: 3, name: 'A', energy_allocated_percentage: 1 }],
          },
        ],
      });

      component.newIterationProrata();

      expect(component.key.iterations.length).toBe(3);
    });
  });

  // ── 8. deleteIteration ───────────────────────────────────────────

  describe('deleteIteration', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should remove the iteration matching params.rowData.number', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.5,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.5,
            consumers: [{ id: 2, name: 'A', energy_allocated_percentage: 1 }],
          },
        ],
      });

      component.deleteIteration({
        event: new MouseEvent('click'),
        rowData: { number: 1, name: 'A', vp_percentage: '100%' },
      });

      expect(component.key.iterations.length).toBe(1);
    });

    it('should renumber subsequent iterations after deletion', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.34,
            consumers: [{ id: 1, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.33,
            consumers: [{ id: 2, name: 'A', energy_allocated_percentage: 1 }],
          },
          {
            id: 3,
            number: 3,
            energy_allocated_percentage: 0.33,
            consumers: [{ id: 3, name: 'A', energy_allocated_percentage: 1 }],
          },
        ],
      });

      component.deleteIteration({
        event: new MouseEvent('click'),
        rowData: { number: 1, name: 'A', vp_percentage: '100%' },
      });

      expect(component.key.iterations.length).toBe(2);
      expect(component.key.iterations[0].number).toBe(1);
      expect(component.key.iterations[1].number).toBe(2);
    });

    it('keeps the injection percentage shown for the iterations that stay', () => {
      component.key = buildKey({
        iterations: [0.5, 0.25, 0.25].map((share, index) => ({
          id: index + 1,
          number: index + 1,
          energy_allocated_percentage: share,
          consumers: [{ id: index + 1, name: 'A', energy_allocated_percentage: 1 }],
        })),
      });
      expect(component.formatData().map((row) => row.va_percentage)).toEqual([
        '50%',
        '50%',
        '100%',
      ]);

      component.deleteIteration({
        event: new MouseEvent('click'),
        rowData: { number: 1, name: 'A', vp_percentage: '100%' },
      });

      expect(component.rowData().map((row) => row.va_percentage)).toEqual(['50%', '100%']);
      expect(component.key.iterations.map((it) => it.energy_allocated_percentage)).toEqual([
        0.5, 0.5,
      ]);
    });

    it('should handle deleting the only iteration', () => {
      component.key = buildKey();

      component.deleteIteration({
        event: new MouseEvent('click'),
        rowData: { number: 1, name: 'A', vp_percentage: '100%' },
      });

      expect(component.key.iterations.length).toBe(0);
    });

    it('should call refreshGrid', () => {
      component.key = buildKey();
      component.deleteIteration({
        event: new MouseEvent('click'),
        rowData: { number: 1, name: 'A', vp_percentage: '100%' },
      });
      expect(gridApiMock.refreshCells).toHaveBeenCalled();
    });
  });

  // ── 9. deleteConsumer ────────────────────────────────────────────

  describe('deleteConsumer', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should remove consumer by name from all iterations', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.5,
            consumers: [
              { id: 1, name: 'A', energy_allocated_percentage: 0.5 },
              { id: 2, name: 'B', energy_allocated_percentage: 0.5 },
            ],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.5,
            consumers: [
              { id: 3, name: 'A', energy_allocated_percentage: 0.5 },
              { id: 4, name: 'B', energy_allocated_percentage: 0.5 },
            ],
          },
        ],
      });

      component.deleteConsumer({
        event: new MouseEvent('click'),
        rowData: { number: 1, name: 'A', vp_percentage: '50%' },
      });

      expect(component.key.iterations[0].consumers.length).toBe(1);
      expect(component.key.iterations[0].consumers[0].name).toBe('B');
      expect(component.key.iterations[1].consumers.length).toBe(1);
      expect(component.key.iterations[1].consumers[0].name).toBe('B');
    });

    it('should clear all iterations if last consumer is deleted', () => {
      component.key = buildKey();

      component.deleteConsumer({
        event: new MouseEvent('click'),
        rowData: { number: 1, name: 'Consumer A', vp_percentage: '100%' },
      });

      expect(component.key.iterations.length).toBe(0);
    });

    it('should call refreshGrid', () => {
      component.key = buildKey();
      component.deleteConsumer({
        event: new MouseEvent('click'),
        rowData: { number: 1, name: 'Consumer A', vp_percentage: '100%' },
      });
      expect(gridApiMock.refreshCells).toHaveBeenCalled();
    });
  });

  // ── 10. keyValidator ─────────────────────────────────────────────

  describe('keyValidator', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    /** Triggers the key_data custom validator and returns its errors. */
    function revalidate(): Record<string, unknown> | null {
      component.formGroup.get('key_data')?.updateValueAndValidity();
      return component.formGroup.get('key_data')?.errors ?? null;
    }

    it('should return NoIteration when iterations is empty', () => {
      component.key = buildEmptyKey();
      const errors = revalidate();
      expect(errors?.['NoIteration']).toBe(true);
    });

    it('should return NoConsumers when first iteration has no consumers', () => {
      component.key = buildKey({
        iterations: [{ id: 1, number: 1, energy_allocated_percentage: 1, consumers: [] }],
      });
      const errors = revalidate();
      expect(errors?.['NoConsumers']).toBe(true);
    });

    it('should return InvalidKey when the backend says the key is invalid', () => {
      component.key = buildKey();
      live.next({ conformity: conformity('INVALID'), pending: false, unavailable: false });
      expect(revalidate()?.['InvalidKey']).toBe(true);
    });

    it.each<[string, LiveConformity]>([
      [
        'is not standard',
        { conformity: conformity('NON_STANDARD'), pending: false, unavailable: false },
      ],
      [
        'is not evaluated',
        { conformity: conformity('NOT_EVALUATED'), pending: false, unavailable: false },
      ],
      [
        'has changed since it was invalid',
        { conformity: conformity('INVALID'), pending: true, unavailable: false },
      ],
      ['could not be evaluated', { conformity: null, pending: false, unavailable: true }],
    ])('lets a key be saved when it %s', (_case, answer) => {
      component.key = buildKey();
      live.next(answer);
      expect(revalidate()).toBeNull();
    });

    it('should return ConsumerName when any consumer has empty name', () => {
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 1,
            consumers: [{ id: 1, name: '', energy_allocated_percentage: 1 }],
          },
        ],
      });
      const errors = revalidate();
      expect(errors?.['ConsumerName']).toBe(true);
    });

    it('should not return NoChange when keyInput is null (create mode)', () => {
      component.key = buildKey();
      component.keyInput = null;
      const errors = revalidate();
      expect(errors?.['NoChange']).toBeFalsy();
    });

    it('should return empty errors for a fully valid key', () => {
      component.key = buildKey();
      component.keyInput = null;
      const errors = revalidate();
      expect(errors).toEqual(null);
    });
  });

  // ── 11. onSubmit ─────────────────────────────────────────────────

  describe('onSubmit', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should set isSubmitted to true', () => {
      component.key = buildKey();
      component.onSubmit();
      expect(component.isSubmitted()).toBe(true);
    });

    it('should return early if form is invalid', () => {
      component.key = buildEmptyKey();
      component.formGroup.get('name')?.setValue('');
      component.onSubmit();
      expect(keyServiceSpy.addKey).not.toHaveBeenCalled();
      expect(keyServiceSpy.updateKey).not.toHaveBeenCalled();
    });

    it('should call addKey when keyInput is falsy (create mode)', () => {
      component.key = buildKey();
      component.keyInput = null;
      component.formGroup.get('name')?.setValue('New Key');
      component.formGroup.get('description')?.setValue('New Desc');
      keyServiceSpy.addKey.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmit();

      expect(keyServiceSpy.addKey).toHaveBeenCalled();
      expect(component.key.name).toBe('New Key');
      expect(component.key.description).toBe('New Desc');
    });

    it('stores what the typed injection percentages mean, and shows them back as typed', () => {
      component.key = buildKey({
        id: -1,
        iterations: [1, 2, 3].map((number) => ({
          id: -1,
          number,
          energy_allocated_percentage: number === 1 ? 1 : 0,
          consumers: [{ id: -1, name: 'A', energy_allocated_percentage: 1 }],
        })),
      });
      component.keyInput = null;
      component.rowData.set(component.formatData());
      ['60', '50'].forEach((typed, index) => {
        const data: KeyTableRow = { ...component.rowData()[index], va_percentage: typed };
        component.onCellValueChanged({
          colDef: { field: 'va_percentage' },
          data,
          node: { rowIndex: index },
        } as unknown as NewValueParams<KeyTableRow, string>);
      });
      component.formGroup.get('name')?.setValue('New Key');
      component.formGroup.get('description')?.setValue('New Desc');
      keyServiceSpy.addKey.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmit();

      expect(component.formGroup.get('key_data')?.errors).toBeNull();
      const saved = keyServiceSpy.addKey.mock.calls[0][0] as KeyDTO;
      // Of the whole injection: 60 %, half of the 40 % left, then the rest.
      saved.iterations.forEach((iteration, index) =>
        expect(iteration.energy_allocated_percentage).toBeCloseTo([0.6, 0.2, 0.2][index]),
      );
      expect(component.rowData().map((row) => row.va_percentage)).toEqual(['60%', '50%', '100%']);
    });

    it('never sends the status back: the backend computes it', () => {
      const key = buildKey({ conformity: conformity('STANDARD') });
      component.key = key;
      component.keyInput = structuredClone(key);
      component.formGroup.get('name')?.setValue('Updated Name');
      component.formGroup.get('description')?.setValue('Test Description');
      keyServiceSpy.updateKey.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmit();

      expect(keyServiceSpy.updateKey.mock.calls[0][0]).not.toHaveProperty('conformity');
    });

    it('shows every reason the backend refuses the key for, until the next change', () => {
      const refused = conformity('INVALID', {
        reasons: [{ code: 'MIXED_ITERATION', severity: 'INVALID', iteration: 1 }],
      });
      component.key = buildKey();
      component.keyInput = null;
      component.formGroup.get('name')?.setValue('New Key');
      component.formGroup.get('description')?.setValue('New Desc');
      keyServiceSpy.addKey.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 422,
              error: { data: 'Clé invalide', error_code: 45009, details: refused },
            }),
        ),
      );

      component.onSubmit();

      expect(component.conformity()).toEqual(refused);
      expect(routerSpy.navigate).not.toHaveBeenCalled();
      component.newConsumer();
      expect(component.conformity()).toBeNull();
    });

    it('should call updateKey when keyInput is truthy (update mode)', () => {
      const key = buildKey();
      component.key = key;
      component.keyInput = structuredClone(key);
      // Change the name so NoChange validator doesn't fire
      component.formGroup.get('name')?.setValue('Updated Name');
      component.formGroup.get('description')?.setValue('Test Description');
      keyServiceSpy.updateKey.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmit();

      expect(keyServiceSpy.updateKey).toHaveBeenCalled();
    });

    it('should show success snackbar and navigate on successful add', () => {
      component.key = buildKey();
      component.keyInput = null;
      component.formGroup.get('name')?.setValue('New Key');
      component.formGroup.get('description')?.setValue('New Desc');
      keyServiceSpy.addKey.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmit();

      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith('Key added', VALIDATION_TYPE);
      expect(routerSpy.navigate).toHaveBeenCalledWith(['/keys']);
    });

    it('should show success snackbar and navigate on successful update', () => {
      const key = buildKey();
      component.key = key;
      component.keyInput = structuredClone(key);
      component.formGroup.get('name')?.setValue('Updated');
      component.formGroup.get('description')?.setValue('Test Description');
      keyServiceSpy.updateKey.mockReturnValue(of(new ApiResponse('ok')));

      component.onSubmit();

      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith('Key updated', VALIDATION_TYPE);
      expect(routerSpy.navigate).toHaveBeenCalledWith(['/keys']);
    });

    describe('returnUrl', () => {
      /** Re-runs ngOnInit with the given query params so `returnUrl` is picked up. */
      async function withQueryParams(params: Record<string, string>): Promise<void> {
        queryParamSubject.next(convertToParamMap(params));
        await fixture.whenStable();
      }

      function submitNewKey(name = 'New Key'): void {
        component.key = buildKey();
        component.keyInput = null;
        component.formGroup.get('name')?.setValue(name);
        component.formGroup.get('description')?.setValue('New Desc');
        keyServiceSpy.addKey.mockReturnValue(of(new ApiResponse('ok')));
        component.onSubmit();
      }

      it('returns to the caller with the new key name after a create', async () => {
        await withQueryParams({ returnUrl: '/sharing_operations/4' });

        submitNewKey('Key from March');

        expect(routerSpy.navigate).toHaveBeenCalledWith(['/sharing_operations/4'], {
          queryParams: { add_key: 1, key_name: 'Key from March' },
        });
      });

      it('still goes to the keys list after an update', async () => {
        keyServiceSpy.getKey.mockReturnValue(of(new ApiResponse<KeyDTO>(buildKey())));
        await withQueryParams({ id: '1', returnUrl: '/sharing_operations/4' });

        const key = buildKey();
        component.key = key;
        component.keyInput = structuredClone(key);
        component.formGroup.get('name')?.setValue('Updated');
        component.formGroup.get('description')?.setValue('Test Description');
        keyServiceSpy.updateKey.mockReturnValue(of(new ApiResponse('ok')));

        component.onSubmit();

        expect(routerSpy.navigate).toHaveBeenCalledWith(['/keys']);
      });

      it.each([
        ['https://evil.example/steal', 'an absolute URL'],
        ['//evil.example/steal', 'a protocol-relative URL'],
        ['keys/add', 'a relative path'],
      ])('ignores %s (%s) and falls back to the keys list', async (returnUrl) => {
        await withQueryParams({ returnUrl });

        submitNewKey();

        expect(routerSpy.navigate).toHaveBeenCalledWith(['/keys']);
      });
    });

    it('should call errorHandler when add returns null', () => {
      component.key = buildKey();
      component.keyInput = null;
      component.formGroup.get('name')?.setValue('New Key');
      component.formGroup.get('description')?.setValue('New Desc');
      keyServiceSpy.addKey.mockReturnValue(of(null));

      component.onSubmit();

      expect(errorHandlerSpy.handleError).toHaveBeenCalled();
    });

    it("shows the server's message when the key cannot be added", () => {
      component.key = buildKey();
      component.keyInput = null;
      component.formGroup.get('name')?.setValue('New Key');
      component.formGroup.get('description')?.setValue('New Desc');
      const apiError = new HttpErrorResponse({
        status: 409,
        error: { data: 'A key with this name already exists', error_code: 31002 },
      });
      keyServiceSpy.addKey.mockReturnValue(throwError(() => apiError));

      component.onSubmit();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(
        'A key with this name already exists',
      );
    });

    it('should call errorHandler with null on add non-ApiResponse error', () => {
      component.key = buildKey();
      component.keyInput = null;
      component.formGroup.get('name')?.setValue('New Key');
      component.formGroup.get('description')?.setValue('New Desc');
      keyServiceSpy.addKey.mockReturnValue(throwError(() => new Error('generic')));

      component.onSubmit();

      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(null);
    });

    it("shows the server's message when the key cannot be updated", () => {
      const key = buildKey();
      component.key = key;
      component.keyInput = structuredClone(key);
      component.formGroup.get('name')?.setValue('Updated Name');
      component.formGroup.get('description')?.setValue('Test Description');
      const apiError = new HttpErrorResponse({
        status: 409,
        error: {
          data: 'This key is used by a sharing operation and can no longer be changed',
          error_code: 31004,
        },
      });
      keyServiceSpy.updateKey.mockReturnValue(throwError(() => apiError));

      component.onSubmit();

      expect(keyServiceSpy.updateKey).toHaveBeenCalled();
      expect(errorHandlerSpy.handleError).toHaveBeenCalledWith(
        'This key is used by a sharing operation and can no longer be changed',
      );
    });
  });

  // ── 12. onCellValueChanged ───────────────────────────────────────

  describe('onCellValueChanged', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
      component.key = buildKey({
        iterations: [
          {
            id: 1,
            number: 1,
            energy_allocated_percentage: 0.5,
            consumers: [
              { id: 1, name: 'A', energy_allocated_percentage: 0.5 },
              { id: 2, name: 'B', energy_allocated_percentage: 0.5 },
            ],
          },
          {
            id: 2,
            number: 2,
            energy_allocated_percentage: 0.5,
            consumers: [
              { id: 3, name: 'A', energy_allocated_percentage: 0.5 },
              { id: 4, name: 'B', energy_allocated_percentage: 0.5 },
            ],
          },
        ],
      });
      component.rowData.set(component.formatData());
    });

    it('should return early if data is undefined', () => {
      const event = { colDef: { field: 'name' }, data: undefined } as unknown as NewValueParams<
        KeyTableRow,
        string
      >;
      component.onCellValueChanged(event);
      // No error thrown
    });

    it('should return early if colId is undefined', () => {
      const event = { colDef: {}, data: { number: 1, name: 'A' } } as unknown as NewValueParams<
        KeyTableRow,
        string
      >;
      component.onCellValueChanged(event);
      // No error thrown
    });

    it('should parse va_percentage, divide by 100, and update iteration energy', () => {
      const data: KeyTableRow = { number: 1, name: 'A', vp_percentage: '50%', va_percentage: '60' };
      const event = {
        colDef: { field: 'va_percentage' },
        data,
        node: { rowIndex: 0 },
      } as unknown as NewValueParams<KeyTableRow, string>;

      component.onCellValueChanged(event);

      expect(component.key.iterations[0].energy_allocated_percentage).toBeCloseTo(0.6);
    });

    it.each(['60%', '60 %', '60,0'])('should read %s as 60 %%', (typed) => {
      const data: KeyTableRow = {
        number: 1,
        name: 'A',
        vp_percentage: '50%',
        va_percentage: typed,
      };
      component.onCellValueChanged({
        colDef: { field: 'va_percentage' },
        data,
        node: { rowIndex: 0 },
      } as unknown as NewValueParams<KeyTableRow, string>);

      expect(component.key.iterations[0].energy_allocated_percentage).toBeCloseTo(0.6);
      expect(component.rowData()[0].va_percentage).toBe('60%');
    });

    it('should show the percentage of the key again when what was typed is not one', () => {
      const data: KeyTableRow = {
        number: 1,
        name: 'A',
        vp_percentage: 'abc',
        va_percentage: 'abc',
      };
      for (const field of ['va_percentage', 'vp_percentage']) {
        component.onCellValueChanged({
          colDef: { field },
          data,
          node: { rowIndex: 0 },
        } as unknown as NewValueParams<KeyTableRow, string>);
      }

      expect(component.rowData()[0].va_percentage).toBe('50%');
      expect(data.vp_percentage).toBe('50%');
      expect(component.key.iterations[0].consumers[0].energy_allocated_percentage).toBe(0.5);
    });

    it('should keep a negative share, for the status to say what is wrong with it', () => {
      const data: KeyTableRow = {
        number: 1,
        name: 'A',
        vp_percentage: '-20',
        va_percentage: '50%',
      };
      component.onCellValueChanged({
        colDef: { field: 'vp_percentage' },
        data,
        node: { rowIndex: 0 },
      } as unknown as NewValueParams<KeyTableRow, string>);

      expect(component.key.iterations[0].consumers[0].energy_allocated_percentage).toBeCloseTo(
        -0.2,
      );
      expect(drafts.at(-1)?.iterations[0].consumers[0].energy_allocated_percentage).toBeCloseTo(
        -0.2,
      );
    });

    it('should never read -100 % as a prorata share, which is stored -1', () => {
      const data: KeyTableRow = { number: 1, name: 'A', vp_percentage: '-100', va_percentage: '' };
      component.onCellValueChanged({
        colDef: { field: 'vp_percentage' },
        data,
        node: { rowIndex: 0 },
      } as unknown as NewValueParams<KeyTableRow, string>);
      expect(component.key.iterations[0].consumers[0].energy_allocated_percentage).toBe(0.5);

      data.vp_percentage = 'prorata';
      component.onCellValueChanged({
        colDef: { field: 'vp_percentage' },
        data,
        node: { rowIndex: 0 },
      } as unknown as NewValueParams<KeyTableRow, string>);
      expect(component.key.iterations[0].consumers[0].energy_allocated_percentage).toBe(-1);
    });

    it('should leave iteration energy unchanged when va_percentage is non-numeric', () => {
      const data: KeyTableRow = {
        number: 1,
        name: 'A',
        vp_percentage: '50%',
        va_percentage: 'abc',
      };
      const event = {
        colDef: { field: 'va_percentage' },
        data,
        node: { rowIndex: 0 },
      } as unknown as NewValueParams<KeyTableRow, string>;

      component.onCellValueChanged(event);

      expect(component.key.iterations[0].energy_allocated_percentage).toBeCloseTo(0.5);
    });

    it('should propagate va_percentage to all rows of the same iteration', () => {
      const data: KeyTableRow = { number: 1, name: 'B', vp_percentage: '50%', va_percentage: '70' };
      const event = {
        colDef: { field: 'va_percentage' },
        data,
        node: { rowIndex: 1 },
      } as unknown as NewValueParams<KeyTableRow, string>;

      component.onCellValueChanged(event);

      const iterationOneRows = component.rowData().filter((r) => r.number === 1);
      const iterationTwoRows = component.rowData().filter((r) => r.number === 2);
      expect(iterationOneRows.length).toBeGreaterThan(1);
      for (const row of iterationOneRows) {
        expect(row.va_percentage).toBe('70%');
      }
      for (const row of iterationTwoRows) {
        // All that the first one leaves, as before.
        expect(row.va_percentage).toBe('100%');
      }
    });

    it('should parse vp_percentage and update consumer energy', () => {
      const data: KeyTableRow = { number: 1, name: 'A', vp_percentage: '80', va_percentage: '50%' };
      const event = {
        colDef: { field: 'vp_percentage' },
        data,
        node: { rowIndex: 0 },
      } as unknown as NewValueParams<KeyTableRow, string>;

      component.onCellValueChanged(event);

      expect(component.key.iterations[0].consumers[0].energy_allocated_percentage).toBeCloseTo(0.8);
    });

    it('should update consumer name across all iterations at same index', () => {
      const data: KeyTableRow = {
        number: 1,
        name: 'NewName',
        vp_percentage: '50%',
        va_percentage: '50%',
      };
      const event = {
        colDef: { field: 'name' },
        data,
        node: { rowIndex: 0 },
      } as unknown as NewValueParams<KeyTableRow, string>;

      component.onCellValueChanged(event);

      expect(component.key.iterations[0].consumers[0].name).toBe('NewName');
      expect(component.key.iterations[1].consumers[0].name).toBe('NewName');
    });
  });

  // ── 12 bis. Conformity ───────────────────────────────────────────

  describe('conformity', () => {
    it('has the key evaluated when it loads and at every change', async () => {
      setHistoryState({ keyData: buildKey() });
      await createComponent();
      setupGridApi();
      expect(drafts.at(-1)?.iterations).toEqual(buildKey().iterations);

      component.newConsumer();
      expect(drafts.at(-1)?.iterations[0].consumers).toHaveLength(2);

      component.key = buildEmptyKey();
      component.refreshGrid();
      expect(drafts.at(-1)).toBeNull();
    });

    it('hides the injection column unless the key holds some injection back', async () => {
      const injectionColumn = (): ColDef | undefined =>
        component.colDefs().find((def) => 'field' in def && def.field === 'va_percentage');

      setHistoryState({ keyData: buildKey() });
      await createComponent();
      expect(injectionColumn()?.hide).toBe(true);
      component.toggleAdvanced();
      expect(injectionColumn()?.hide).toBe(false);

      const partial = buildKey();
      partial.iterations[0].energy_allocated_percentage = 0.5;
      setHistoryState({ keyData: partial });
      await createComponent();
      expect(injectionColumn()?.hide).toBe(false);
    });

    it('leaves nothing to type once an iteration hands out everything', async () => {
      await createComponent();
      const editable = (number: number): boolean => {
        const column = component
          .colDefs()
          .find((def) => 'field' in def && def.field === 'va_percentage') as ColDef<KeyTableRow>;
        return (column.editable as (params: { data: Partial<KeyTableRow> }) => boolean)({
          data: { number },
        });
      };
      component.key = buildKey({
        iterations: [0.6, 0.4, 0].map((share, index) => ({
          id: index + 1,
          number: index + 1,
          energy_allocated_percentage: share,
          consumers: [{ id: index + 1, name: 'A', energy_allocated_percentage: 1 }],
        })),
      });
      expect([1, 2, 3].map(editable)).toEqual([true, true, false]);
    });
  });

  // ── 13. onGridReady ──────────────────────────────────────────────

  describe('onGridReady', () => {
    beforeEach(async () => {
      await createComponent();
    });

    it('should store event.api as gridApi', () => {
      const api = { refreshCells: vi.fn() } as unknown as GridApi;
      component.onGridReady({ api } as unknown as GridReadyEvent);
      expect(component.gridApi).toBe(api);
    });

    it('should clear displayedNumbers static set', () => {
      KeyCreationUpdate.displayedNumbers.add(1);
      KeyCreationUpdate.displayedNumbers.add(2);

      component.onGridReady({ api: gridApiMock } as unknown as GridReadyEvent);

      expect(KeyCreationUpdate.displayedNumbers.size).toBe(0);
    });

    it('should re-set rowData when keyInput is set', () => {
      component.key = buildKey();
      component.keyInput = buildKey();
      const spy = vi.spyOn(component.rowData, 'set');

      component.onGridReady({ api: gridApiMock } as unknown as GridReadyEvent);

      expect(spy).toHaveBeenCalled();
    });
  });

  // ── 14. cellStyleNumber ──────────────────────────────────────────

  describe('cellStyleNumber', () => {
    beforeEach(async () => {
      await createComponent();
      setupGridApi();
    });

    it('should return first color gradient for iteration number 1', () => {
      const params = { node: { data: { number: 1 } } } as unknown as Parameters<
        typeof component.cellStyleNumber
      >[0];
      const result = component.cellStyleNumber(params);
      expect(result.backgroundColor).toBe('#e8f5e9');
    });

    it('should return second color gradient for iteration number 2', () => {
      const params = { node: { data: { number: 2 } } } as unknown as Parameters<
        typeof component.cellStyleNumber
      >[0];
      const result = component.cellStyleNumber(params);
      expect(result.backgroundColor).toBe('#c8e6c9');
    });

    it('should return third color gradient for iteration number 3', () => {
      const params = { node: { data: { number: 3 } } } as unknown as Parameters<
        typeof component.cellStyleNumber
      >[0];
      const result = component.cellStyleNumber(params);
      expect(result.backgroundColor).toBe('#a5d6a7');
    });

    it('should update static lastNumberCellStyleNumber', () => {
      const params = { node: { data: { number: 2 } } } as unknown as Parameters<
        typeof component.cellStyleNumber
      >[0];
      component.cellStyleNumber(params);
      expect(KeyCreationUpdate.lastNumberCellStyleNumber).toBe(2);
    });
  });

  // ── 15. Grid inputs ──────────────────────────────────────────────

  describe('grid inputs', () => {
    // ag-grid-angular re-applies every input that receives a new object. `[context]="getContext()"`
    // built one on each pass, so every change detection re-applied the grid's context.
    it('hands the grid the same values on every change detection pass', async () => {
      fixture = TestBed.createComponent(KeyCreationUpdate);
      component = fixture.componentInstance;
      fixture.detectChanges(); // runs ngOnInit: with no id and no state, the page loads at once
      await fixture.whenStable();
      // The app runs zone.js, so every event, timer or response re-checks the whole page. This
      // TestBed is zoneless, and there `fixture.detectChanges()` skips views that are not dirty,
      // so it would never re-read the bindings. The view's own detectChanges() checks them all.
      fixture.changeDetectorRef.detectChanges();

      const grid = fixture.debugElement.query(By.css('[data-testid="key-update__grid--data"]'));
      // The grid is stubbed out, so its tag is an unknown element: `properties` lists every binding.
      const firstPass: Record<string, unknown> = { ...grid.properties };
      expect(Object.keys(firstPass)).toEqual(
        expect.arrayContaining(['rowData', 'columnDefs', 'defaultColDef', 'components']),
      );

      fixture.changeDetectorRef.detectChanges();

      const secondPass: Record<string, unknown> = grid.properties;
      for (const [name, value] of Object.entries(firstPass)) {
        expect(secondPass[name], name).toBe(value);
      }
    });

    // `debug: true` makes AG Grid console.log its internals, in the production build too.
    it('leaves AG Grid debug logging off', async () => {
      await createComponent();
      expect(component.gridOptions.debug).toBeFalsy();
    });
  });
});
