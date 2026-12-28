import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { vi } from 'vitest';
import { DialogService, DynamicDialogRef } from 'primeng/dynamicdialog';
import { BehaviorSubject, NEVER, Observable, of, Subject } from 'rxjs';

import { KeyCreationStepByStep } from './key-creation-step-by-step';
import { BackArrow } from '../../../../../layout/back-arrow/back-arrow';
import { EventBusService } from '../../../../../core/services/event_bus/eventbus.service';
import { SnackbarNotification } from '../../../../../shared/services-ui/snackbar.notifcation.service';
import { ERROR_TYPE } from '../../../../../core/dtos/notification';
import {
  ConformityStatus,
  EvaluatedKeyDTO,
  KeyRulesDTO,
} from '../../../../../shared/dtos/key.dtos';
import {
  KeyConformityService,
  LiveConformity,
  NO_CONFORMITY,
} from '../../../../../shared/services/key-conformity.service';

const CWAPE_RULES: KeyRulesDTO = {
  regulator: 'BE-WAL-CWAPE',
  evaluated: true,
  max_iterations: 3,
  key_types: ['EGALITARIAN', 'SPECIFIC', 'PRORATA'],
  reference: null,
};

@Component({ selector: 'app-back-arrow', standalone: true, template: '' })
class BackArrowStub {
  readonly url = input.required<string>();
  readonly text = input.required<string>();
}

describe('KeyCreationStepByStep', () => {
  let component: KeyCreationStepByStep;
  let fixture: ComponentFixture<KeyCreationStepByStep>;
  let eventBusSpy: { emit: ReturnType<typeof vi.fn> };
  let routerSpy: { navigate: ReturnType<typeof vi.fn> };
  let translateSpy: Record<string, unknown>;
  /** What the backend says of the key being described. */
  let live: BehaviorSubject<LiveConformity>;
  /** Every key handed over for evaluation. */
  let drafts: (EvaluatedKeyDTO | null)[];
  let rules: KeyRulesDTO | null;
  let snackbarSpy: { openSnackBar: ReturnType<typeof vi.fn> };
  let dialogServiceSpy: { open: ReturnType<typeof vi.fn> };
  let queryParams: Record<string, string>;

  beforeEach(async () => {
    eventBusSpy = { emit: vi.fn() };
    routerSpy = { navigate: vi.fn().mockResolvedValue(true) };
    translateSpy = {
      instant: vi.fn((key: string) => key),
      onLangChange: NEVER,
      getCurrentLang: (): string => 'fr',
    };
    live = new BehaviorSubject(NO_CONFORMITY);
    drafts = [];
    rules = CWAPE_RULES;
    snackbarSpy = { openSnackBar: vi.fn() };
    dialogServiceSpy = { open: vi.fn() };
    queryParams = {};

    await TestBed.configureTestingModule({
      imports: [KeyCreationStepByStep],
      providers: [
        { provide: EventBusService, useValue: eventBusSpy },
        { provide: Router, useValue: routerSpy },
        { provide: TranslateService, useValue: translateSpy },
        { provide: SnackbarNotification, useValue: snackbarSpy },
        { provide: DialogService, useValue: dialogServiceSpy },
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
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: {
                get: (key: string): string | null => queryParams[key] ?? null,
              },
            },
          },
        },
      ],
    })
      .overrideComponent(KeyCreationStepByStep, {
        // The component provides DialogService itself, which would shadow the module-level spy.
        remove: { imports: [BackArrow], providers: [DialogService] },
        add: {
          imports: [BackArrowStub],
          providers: [{ provide: DialogService, useValue: dialogServiceSpy }],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(KeyCreationStepByStep);
    component = fixture.componentInstance;
    component.ngOnInit();
  });

  // ── Helpers ──────────────────────────────────────────────────────────

  /** Drive the component through step 1 with the given consumer count. */
  function completeFirstStep(count: number): void {
    component.formFirstStep.patchValue({ nb_consumers: count });
    component.submitFirstForm();
  }

  /** Drive the component through step 2 with auto-generated names. */
  function completeSecondStep(count: number): void {
    completeFirstStep(count);
    for (let i = 0; i < count; i++) {
      component.formSecondStep.patchValue({ [`consumer_name_${i}`]: `Consumer ${i}` });
    }
    component.submitSecondForm();
  }

  /** Fill iteration forms with given (type, percentage) pairs and submit. */
  function fillIterations(pairs: [number, number][]): void {
    // Ensure we have the right number of iteration forms
    while (component.formIterations().length < pairs.length) {
      component.addIteration();
    }
    pairs.forEach(([type, pct], i) => {
      component.formIterations()[i].patchValue({ type: String(type), inj_percentage: pct });
    });
  }

  function answer(status: ConformityStatus, pending = false): void {
    live.next({
      conformity: { status, regulator: 'BE-WAL-CWAPE', reasons: [], iterations: [] },
      pending,
      unavailable: false,
    });
  }

  /** The stored injection of each iteration. */
  function injection(): number[] {
    return component.iterations.map((iteration) => iteration.energy_allocated_percentage);
  }

  // ── 1. Initialization ───────────────────────────────────────────────

  describe('ngOnInit', () => {
    it('should create the component', () => {
      expect(component).toBeTruthy();
    });

    it('should initialise formFirstStep with nb_consumers control', () => {
      const ctrl = component.formFirstStep.get('nb_consumers');
      expect(ctrl).toBeTruthy();
      if (!ctrl) throw new Error('Expected nb_consumers control to exist');
      // required + min(1) validators
      ctrl.setValue('');
      expect(ctrl.valid).toBe(false);
      ctrl.setValue(0);
      expect(ctrl.valid).toBe(false);
      ctrl.setValue(1);
      expect(ctrl.valid).toBe(true);
    });

    it('should initialise lastForm with key_name and key_description controls', () => {
      expect(component.lastForm.get('key_name')).toBeTruthy();
      expect(component.lastForm.get('key_description')).toBeTruthy();
      // both required
      expect(component.lastForm.valid).toBe(false);
      component.lastForm.patchValue({ key_name: 'K', key_description: 'D' });
      expect(component.lastForm.valid).toBe(true);
    });
  });

  // ── 2. submitFirstForm ──────────────────────────────────────────────

  describe('submitFirstForm', () => {
    it('should do nothing when form is invalid', () => {
      component.submitFirstForm();
      expect(component.secondStep()).toBe(false);
      expect(component.nbConsumers).toBe(-1);
    });

    it('should set nbConsumers and create formSecondStep on first valid submit', () => {
      completeFirstStep(3);
      expect(component.nbConsumers).toBe(3);
      expect(component.secondStep()).toBe(true);
      expect(Object.keys(component.formSecondStep.controls).length).toBe(3);
    });

    it('should add controls when consumer count increases', () => {
      completeFirstStep(2);
      expect(Object.keys(component.formSecondStep.controls).length).toBe(2);

      component.formFirstStep.patchValue({ nb_consumers: 4 });
      component.submitFirstForm();
      expect(component.nbConsumers).toBe(4);
      expect(Object.keys(component.formSecondStep.controls).length).toBe(4);
    });

    it('should remove controls when consumer count decreases', () => {
      completeFirstStep(4);
      expect(Object.keys(component.formSecondStep.controls).length).toBe(4);

      component.formFirstStep.patchValue({ nb_consumers: 2 });
      component.submitFirstForm();
      expect(component.nbConsumers).toBe(2);
      expect(Object.keys(component.formSecondStep.controls).length).toBe(2);
    });

    it('should splice consumers and recompute iterations when count decreases with existing iterations', () => {
      completeSecondStep(3);

      // Fill and submit iteration to populate component.iterations
      fillIterations([[2, 100]]);
      component.submitIteration();

      expect(component.iterations.length).toBeGreaterThan(0);
      const iterBefore = component.iterations.length;

      // Now decrease consumers
      component.formFirstStep.patchValue({ nb_consumers: 2 });
      component.submitFirstForm();

      expect(component.nbConsumers).toBe(2);
      // iterations should still exist but be recomputed
      expect(component.iterations.length).toBe(iterBefore);
      component.iterations.forEach((iter) => {
        expect(iter.consumers.length).toBe(2);
      });
    });
  });

  // ── 3. controls getter ──────────────────────────────────────────────

  describe('controls getter', () => {
    it('should return the keys of formSecondStep controls', () => {
      completeFirstStep(3);
      expect(component.controls).toEqual(['consumer_name_0', 'consumer_name_1', 'consumer_name_2']);
    });
  });

  // ── 4. submitSecondForm ─────────────────────────────────────────────

  describe('submitSecondForm', () => {
    it('should show snackbar error and return early if first step is invalid', () => {
      component.formFirstStep.patchValue({ nb_consumers: '' });
      component.submitSecondForm();
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'KEY.ERRORS.FIRST_STEP_ERROR',
        ERROR_TYPE,
      );
    });

    it('should create consumers array from form values', () => {
      completeSecondStep(2);
      expect(component.consumers.length).toBe(2);
      expect(component.consumers[0].name).toBe('Consumer 0');
      expect(component.consumers[1].name).toBe('Consumer 1');
    });

    it('should create first iteration form group if none exist', () => {
      completeSecondStep(2);
      expect(component.formIterations().length).toBe(1);
    });

    it('should not add extra iteration forms on subsequent calls', () => {
      completeSecondStep(2);
      expect(component.formIterations().length).toBe(1);

      // Call again (e.g. user edits names)
      component.submitSecondForm();
      expect(component.formIterations().length).toBe(1);
    });
  });

  // ── 5. computeIteration ─────────────────────────────────────────────

  describe('computeIteration', () => {
    beforeEach(() => {
      completeSecondStep(3);
    });

    it('should set consumer percentages to -1 for prorata (type 1)', () => {
      const iter = component.computeIteration(1, 0.5, 1);
      iter.consumers.forEach((c) => {
        expect(c.energy_allocated_percentage).toBe(-1);
      });
    });

    it('should divide equally for egalitarian (type 2)', () => {
      const iter = component.computeIteration(2, 0.6, 1);
      iter.consumers.forEach((c) => {
        expect(c.energy_allocated_percentage).toBeCloseTo(1 / 3);
      });
    });

    it('should read the typed percentages for a fixed specific key (type 3), a blank one being 0 %', () => {
      const iter = component.computeIteration(3, 1, 1, [60, null, 40]);
      expect(iter.consumers.map((c) => c.energy_allocated_percentage)).toEqual([0.6, 0, 0.4]);
      expect(iter.energy_allocated_percentage).toBe(1);
    });

    it('should deep copy consumers (no shared references)', () => {
      const iter = component.computeIteration(2, 0.5, 1);
      iter.consumers[0].name = 'MODIFIED';
      expect(component.consumers[0].name).not.toBe('MODIFIED');
    });

    it('should set the iteration number correctly', () => {
      const iter = component.computeIteration(1, 0.5, 3);
      expect(iter.number).toBe(3);
    });
  });

  // ── 6. addIteration ─────────────────────────────────────────────────

  describe('addIteration', () => {
    beforeEach(() => {
      completeSecondStep(2);
    });

    it('should add a new iteration form group, at 100 % of the injection', () => {
      expect(component.formIterations().length).toBe(1);
      component.addIteration();
      expect(component.formIterations().length).toBe(2);
      expect(component.formIterations()[1].getRawValue()).toMatchObject({ inj_percentage: 100 });
    });

    it("should stop at the regulator's maximum", () => {
      component.addIteration();
      component.addIteration();
      expect(component.canAddIteration()).toBe(false);
      component.addIteration();
      expect(component.formIterations().length).toBe(3);
    });
  });

  describe('rules of the regulator', () => {
    it('should offer only the key types it allows, and no limit when it sets none', () => {
      expect(component.typeOptions().map(({ type }) => type)).toEqual([
        'PRORATA',
        'EGALITARIAN',
        'SPECIFIC',
      ]);

      rules = { ...CWAPE_RULES, max_iterations: null, key_types: ['PRORATA'] };
      component = TestBed.createComponent(KeyCreationStepByStep).componentInstance;
      component.ngOnInit();
      completeSecondStep(2);
      for (let i = 0; i < 4; i++) component.addIteration();
      expect(component.formIterations().length).toBe(5);
      expect(component.typeOptions().map(({ type }) => type)).toEqual(['PRORATA']);
    });
  });

  // ── 7. The key described by the iterations ──────────────────────────

  describe('iterations', () => {
    beforeEach(() => {
      completeSecondStep(2);
    });

    it('should have the key evaluated as soon as each iteration has a type', () => {
      expect(drafts.at(-1)).toBeNull();
      fillIterations([[2, 100]]);
      expect(drafts.at(-1)?.iterations).toMatchObject([
        { number: 1, energy_allocated_percentage: 1 },
      ]);

      component.addIteration();
      expect(drafts.at(-1)).toBeNull();
      component.formIterations()[1].patchValue({ type: '1' });
      expect(drafts.at(-1)?.iterations).toHaveLength(2);
    });

    it('should store equal then pro rata, both at 100 %, as 1 and 0', () => {
      fillIterations([
        [2, 100],
        [1, 100],
      ]);
      expect(injection()).toEqual([1, 0]);
    });

    it('should store the shares of what is still in reserve as fractions of the whole', () => {
      fillIterations([
        [1, 60],
        [1, 50],
        [1, 100],
      ]);
      injection().forEach((share, index) => expect(share).toBeCloseTo([0.6, 0.2, 0.2][index]));
    });

    it('should leave nothing to choose once an iteration hands out everything', () => {
      component.addIteration();
      const [first, second] = component.formIterations();
      expect(component.isSettled(first)).toBe(false);
      expect(component.isSettled(second)).toBe(true);

      first.patchValue({ inj_percentage: 60 });
      expect(component.isSettled(second)).toBe(false);
      second.patchValue({ inj_percentage: 50 });

      first.patchValue({ inj_percentage: 100 });
      expect(component.isSettled(second)).toBe(true);
      expect(second.getRawValue()).toMatchObject({ inj_percentage: 100 });
    });

    it('should start a second fixed specific iteration from the percentages of the first', () => {
      fillIterations([[3, 100]]);
      component.sharesOf(component.formIterations()[0]).setValue([70, 30]);
      component.addIteration();
      component.formIterations()[1].patchValue({ type: '3' });
      component.onTypeChange(1);

      expect(
        component.iterations.map((it) => it.consumers.map((c) => c.energy_allocated_percentage)),
      ).toEqual([
        [0.7, 0.3],
        [0.7, 0.3],
      ]);
    });

    it('should drop the percentages typed for participants that are replaced', () => {
      fillIterations([[3, 100]]);
      component.sharesOf(component.formIterations()[0]).setValue([70, 30]);
      dialogServiceSpy.open.mockReturnValue({
        onClose: of(['541448000000000001', '541448000000000002']),
      });
      component.importFromSharingOperation();
      component.submitSecondForm();
      expect(component.sharesOf(component.formIterations()[0]).value).toEqual([null, null]);
    });
  });

  // ── 8. submitIteration ──────────────────────────────────────────────

  describe('submitIteration', () => {
    it('should show snackbar error if first step is invalid', () => {
      component.formFirstStep.patchValue({ nb_consumers: '' });
      component.submitIteration();
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'KEY.ERRORS.FIRST_STEP_ERROR',
        ERROR_TYPE,
      );
    });

    it('should show snackbar error if second step is invalid', () => {
      completeFirstStep(2);
      // second step form controls are empty → invalid
      component.submitIteration();
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'KEY.ERRORS.SECOND_STEP_ERROR',
        ERROR_TYPE,
      );
    });

    it('should not go on while an iteration has no type', () => {
      completeSecondStep(2);
      component.submitIteration();
      expect(component.displayEnd()).toBe(false);
    });

    it('should never add an iteration by itself', () => {
      completeSecondStep(2);
      fillIterations([[1, 30]]);
      component.submitIteration();
      expect(component.formIterations().length).toBe(1);
    });

    it.each<[ConformityStatus, boolean]>([
      ['STANDARD', true],
      ['NON_STANDARD', true],
      ['NOT_EVALUATED', true],
      ['INVALID', false],
    ])('should let a key that is %s go on: %s', (status, goesOn) => {
      completeSecondStep(2);
      fillIterations([[1, 100]]);
      answer(status);
      component.submitIteration();
      expect(component.displayEnd()).toBe(goesOn);
    });

    it('should not hold a key back while its status is on its way, or unavailable', () => {
      completeSecondStep(2);
      fillIterations([[1, 100]]);
      answer('INVALID', true);
      component.submitIteration();
      expect(component.displayEnd()).toBe(true);

      live.next({ conformity: null, pending: false, unavailable: true });
      component.submitIteration();
      expect(component.displayEnd()).toBe(true);
    });

    it.each([101, -1, null])('should refuse %s as an injection percentage', (percentage) => {
      completeSecondStep(2);
      fillIterations([[1, 100]]);
      component.formIterations()[0].patchValue({ inj_percentage: percentage });
      component.submitIteration();
      expect(component.displayEnd()).toBe(false);
    });

    it('should leave the end step when an edit makes the key invalid', () => {
      completeSecondStep(2);
      fillIterations([[3, 100]]);
      component.submitIteration();
      expect(component.displayEnd()).toBe(true);

      component.sharesOf(component.formIterations()[0]).setValue([70, 40]);
      answer('INVALID');
      component.submitIteration();
      // The Validate button advances to step 3 whenever displayEnd() is true.
      expect(component.displayEnd()).toBe(false);
    });
  });

  // ── 9. deleteIteration ──────────────────────────────────────────────

  describe('deleteIteration', () => {
    beforeEach(() => {
      completeSecondStep(2);
      fillIterations([
        [1, 60],
        [2, 50],
      ]);
    });

    it('should remove iteration at given index, the other keeping its percentage', () => {
      component.deleteIteration(0);
      expect(component.formIterations().length).toBe(1);
      expect(injection()).toEqual([0.5]);
      expect(component.iterations[0].number).toBe(1);
      expect(drafts.at(-1)?.iterations).toHaveLength(1);
    });

    it('should not remove if only 1 iteration remains', () => {
      component.deleteIteration(0);
      component.deleteIteration(0);
      expect(component.formIterations().length).toBe(1);
    });
  });

  // ── 10. submitKey ───────────────────────────────────────────────────

  describe('submitKey', () => {
    it('should show snackbar error if first step is invalid', () => {
      component.formFirstStep.patchValue({ nb_consumers: '' });
      component.submitKey();
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'KEY.ERRORS.FIRST_STEP_ERROR',
        ERROR_TYPE,
      );
      expect(eventBusSpy.emit).not.toHaveBeenCalled();
    });

    it('should show snackbar error if second step is invalid', () => {
      completeFirstStep(2);
      component.submitKey();
      expect(snackbarSpy.openSnackBar).toHaveBeenCalledWith(
        'KEY.ERRORS.SECOND_STEP_ERROR',
        ERROR_TYPE,
      );
      expect(eventBusSpy.emit).not.toHaveBeenCalled();
    });

    it('should return early if iteration forms are invalid', () => {
      completeSecondStep(2);
      // iteration form still empty
      component.submitKey();
      expect(eventBusSpy.emit).not.toHaveBeenCalled();
    });

    it('should emit keyStepByStep event and navigate when all forms valid', () => {
      completeSecondStep(2);
      fillIterations([[2, 100]]);
      component.submitIteration(); // populates iterations, sets displayEnd

      component.lastForm.patchValue({ key_name: 'Test Key', key_description: 'Desc' });
      component.submitKey();

      expect(eventBusSpy.emit).toHaveBeenCalledWith(
        'keyStepByStep',
        expect.objectContaining({
          name: 'Test Key',
          description: 'Desc',
        }),
      );
      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ['/keys/add'],

        expect.objectContaining({
          state: expect.objectContaining({ keyData: expect.any(Object) as unknown }) as unknown,
        }),
      );
    });

    it('should not emit or navigate if lastForm is invalid', () => {
      completeSecondStep(2);
      fillIterations([[2, 100]]);
      component.submitIteration();
      // lastForm still empty
      component.submitKey();
      expect(eventBusSpy.emit).not.toHaveBeenCalled();
      expect(routerSpy.navigate).not.toHaveBeenCalled();
    });

    it('should forward the returnUrl so the caller still gets its round-trip back', () => {
      queryParams = { returnUrl: '/sharing_operations/7' };
      component.ngOnInit();

      completeSecondStep(2);
      fillIterations([[2, 100]]);
      component.submitIteration();
      component.lastForm.patchValue({ key_name: 'Test Key', key_description: 'Desc' });
      component.submitKey();

      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ['/keys/add'],
        expect.objectContaining({
          queryParams: { returnUrl: '/sharing_operations/7' },
        }),
      );
    });

    it('should send no returnUrl when there is none to forward', () => {
      completeSecondStep(2);
      fillIterations([[2, 100]]);
      component.submitIteration();
      component.lastForm.patchValue({ key_name: 'Test Key', key_description: 'Desc' });
      component.submitKey();

      expect(routerSpy.navigate).toHaveBeenCalledWith(
        ['/keys/add'],
        expect.objectContaining({ queryParams: {} }),
      );
    });
  });

  // -- Participants source ----------------------------------------------

  describe('participant source', () => {
    let dialogClose: Subject<string[] | null>;

    beforeEach(() => {
      dialogClose = new Subject();
      dialogServiceSpy.open.mockReturnValue({
        onClose: dialogClose.asObservable(),
        destroy: vi.fn(),
      } as unknown as DynamicDialogRef);
    });

    it('should default to the manual count', () => {
      expect(component.participantSource()).toBe('manual');
      expect(component.participantNames()).toEqual([]);
    });

    it('should let the import dialog choose its own operation by default', () => {
      component.importFromSharingOperation();
      const config = dialogServiceSpy.open.mock.calls.at(-1)?.[1] as { data: unknown };
      expect(config.data).toEqual({});
    });

    it('should scope the dialog to the operation the wizard was opened from', () => {
      queryParams = { idSharing: '42' };
      component.ngOnInit();

      component.importFromSharingOperation();
      const config = dialogServiceSpy.open.mock.calls.at(-1)?.[1] as {
        data: { idSharing: number };
      };
      expect(config.data.idSharing).toBe(42);
    });

    it('should set the count and pre-fill the names from the imported EANs', () => {
      component.onParticipantSourceChange('operation');
      component.importFromSharingOperation();
      dialogClose.next(['EAN1', 'EAN2', 'EAN3']);

      expect(component.participantNames()).toEqual(['EAN1', 'EAN2', 'EAN3']);
      expect(component.formFirstStep.get('nb_consumers')?.value).toBe(3);
      expect(component.formSecondStep.get('consumer_name_0')?.value).toBe('EAN1');
      expect(component.formSecondStep.get('consumer_name_2')?.value).toBe('EAN3');
      expect(snackbarSpy.openSnackBar).toHaveBeenCalled();
    });

    it('should drop duplicate and blank EANs before counting them', () => {
      component.onParticipantSourceChange('operation');
      component.importFromSharingOperation();
      dialogClose.next(['EAN1', ' EAN1 ', '  ', 'EAN2']);

      expect(component.participantNames()).toEqual(['EAN1', 'EAN2']);
      expect(component.formFirstStep.get('nb_consumers')?.value).toBe(2);
    });

    it('should ignore a cancelled import', () => {
      component.onParticipantSourceChange('operation');
      component.importFromSharingOperation();
      dialogClose.next(null);
      expect(component.participantNames()).toEqual([]);
    });

    it('should clear the imported names when switching back to a manual count', () => {
      component.onParticipantSourceChange('operation');
      component.importFromSharingOperation();
      dialogClose.next(['EAN1', 'EAN2']);

      component.onParticipantSourceChange('manual');
      expect(component.participantNames()).toEqual([]);
      // `null`, not `''` - the latter renders as a `0` in p-inputNumber.
      expect(component.formFirstStep.get('nb_consumers')?.value).toBeNull();
    });

    it('should pre-fill from router state when arriving from a sharing operation', () => {
      history.pushState({ consumers: ['EAN9', 'EAN8'] }, '');
      try {
        component.ngOnInit();
        expect(component.participantSource()).toBe('operation');
        expect(component.participantNames()).toEqual(['EAN9', 'EAN8']);
        expect(component.formSecondStep.get('consumer_name_0')?.value).toBe('EAN9');
        // The caller already picked the meters - do not toast at them for it.
        expect(snackbarSpy.openSnackBar).not.toHaveBeenCalled();
      } finally {
        history.replaceState({}, '');
      }
    });

    it('should carry the imported names through to the built key', () => {
      component.onParticipantSourceChange('operation');
      component.importFromSharingOperation();
      dialogClose.next(['EAN1', 'EAN2']);

      component.submitSecondForm();
      fillIterations([[2, 100]]);
      component.submitIteration();
      component.lastForm.patchValue({ key_name: 'K', key_description: 'D' });
      component.submitKey();

      const key = eventBusSpy.emit.mock.calls.at(-1)?.[1] as {
        iterations: { consumers: { name: string }[] }[];
      };
      expect(key.iterations[0].consumers.map((consumer) => consumer.name)).toEqual([
        'EAN1',
        'EAN2',
      ]);
    });
  });

  // -- Back navigation ---------------------------------------------------

  describe('backUrl', () => {
    it('should point at the keys list by default', () => {
      expect(component.backUrl()).toBe('/keys');
    });

    it('should point back at whoever sent the user here', () => {
      queryParams = { returnUrl: '/sharing_operations/7' };
      component.ngOnInit();
      expect(component.backUrl()).toBe('/sharing_operations/7');
    });

    it('should refuse an off-site returnUrl', () => {
      queryParams = { returnUrl: '//evil.com' };
      component.ngOnInit();
      expect(component.backUrl()).toBe('/keys');
    });
  });
});
