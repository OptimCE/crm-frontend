import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject } from 'rxjs';
import {
  ConsumerDTO,
  EvaluatedKeyDTO,
  IterationDTO,
  KeyDTO,
  KeyType,
} from '../../../../../shared/dtos/key.dtos';
import { FormArray, FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { EventBusService } from '../../../../../core/services/event_bus/eventbus.service';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { InputNumber } from 'primeng/inputnumber';
import { Button } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { RadioButton } from 'primeng/radiobutton';
import { ErrorHandlerComponent } from '../../../../../shared/components/error.handler/error.handler.component';
import { Textarea } from 'primeng/textarea';
import { SnackbarNotification } from '../../../../../shared/services-ui/snackbar.notifcation.service';
import { ERROR_TYPE, VALIDATION_TYPE } from '../../../../../core/dtos/notification';
import { DialogService } from 'primeng/dynamicdialog';
import { Step, StepList, StepPanel, StepPanels, Stepper } from 'primeng/stepper';
import { Card } from 'primeng/card';
import { BackArrow } from '../../../../../layout/back-arrow/back-arrow';
import { ImportSharingOperationMeters } from '../../../../../shared/components/import-sharing-operation-meters/import-sharing-operation-meters';
import { sanitizeReturnUrl } from '../../../../../shared/utils/navigation.utils';
import { formatPercent } from '@angular/common';
import { LocaleService } from '../../../../../core/services/language/locale.service';
import {
  KeyConformityService,
  NO_CONFORMITY,
} from '../../../../../shared/services/key-conformity.service';
import { KeyConformity } from '../../../../../shared/components/key-conformity/key-conformity';
import { regulatorText } from '../../../../../shared/components/key-conformity/key-conformity.format';
import { settledIterations, storedShares } from '../../../../../shared/utils/injection-share.utils';

/** Where the participant list comes from at step 0. */
type ParticipantSource = 'manual' | 'operation';

interface FirstStepValue {
  nb_consumers: number;
}
type SecondStepValue = Record<`consumer_name_${number}`, string>;

interface LastFormValue {
  key_name: string;
  key_description: string;
}
interface IterationFormValue {
  type: string;
  /** Percentage of the injection still in reserve that the iteration hands out. */
  inj_percentage: number | null;
  /** The participants' percentages, for a fixed specific key. Blank is 0 %. */
  shares: (number | null)[];
}

/** The values of the type radio. */
const PRORATA = 1;
const EGALITARIAN = 2;
const SPECIFIC = 3;

interface KeyTypeOption {
  value: string;
  type: KeyType;
  testId: string;
}
const KEY_TYPE_OPTIONS: KeyTypeOption[] = [
  { value: String(PRORATA), type: 'PRORATA', testId: 'prorata' },
  { value: String(EGALITARIAN), type: 'EGALITARIAN', testId: 'egalitarian' },
  { value: String(SPECIFIC), type: 'SPECIFIC', testId: 'specific' },
];
@Component({
  selector: 'app-key-creation-step-by-step',
  standalone: true,
  imports: [
    TranslatePipe,
    InputNumber,
    Button,
    ReactiveFormsModule,
    InputText,
    RadioButton,
    ErrorHandlerComponent,
    Textarea,
    Stepper,
    Step,
    StepList,
    StepPanel,
    StepPanels,
    Card,
    BackArrow,
    KeyConformity,
  ],
  templateUrl: './key-creation-step-by-step.html',
  styleUrl: './key-creation-step-by-step.css',
  providers: [DialogService],
})
export class KeyCreationStepByStep implements OnInit {
  private eventBus = inject(EventBusService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private translate = inject(TranslateService);
  private snackbar = inject(SnackbarNotification);
  private dialogService = inject(DialogService);
  private destroyRef = inject(DestroyRef);
  private conformityService = inject(KeyConformityService);
  private locale = inject(LocaleService).locale;

  /** The key the iterations' step describes; null until every iteration has a type. */
  private readonly drafts = new BehaviorSubject<EvaluatedKeyDTO | null>(null);
  readonly live = toSignal(this.conformityService.live(this.drafts), {
    initialValue: NO_CONFORMITY,
  });
  readonly rules = toSignal(this.conformityService.rules(), { initialValue: null });
  /** The types the community's regulator allows; all of them when it has no rules. */
  readonly typeOptions = computed(() => {
    const allowed = this.rules()?.key_types;
    return KEY_TYPE_OPTIONS.filter(({ type }) => !allowed || allowed.includes(type));
  });
  readonly canAddIteration = computed(() => {
    const max = this.rules()?.max_iterations ?? null;
    return max === null || this.formIterations().length < max;
  });
  /** The injection percentage, 100 % unless someone goes and looks for it. */
  readonly showAdvanced = signal(false);
  readonly injectionNote = computed(() => this.noteOf('INJECTION_NOTE'));
  readonly specificNote = computed(() => this.noteOf('SPECIFIC_NOTE'));
  formFirstStep!: FormGroup;
  readonly secondStep = signal(false);
  nbConsumers = -1;

  /** Manual count, or the meters of a sharing operation. Drives what step 0 shows. */
  readonly participantSource = signal<ParticipantSource>('manual');
  /** EANs pulled from a sharing operation, index-aligned with the `consumer_name_i` controls. */
  readonly participantNames = signal<string[]>([]);
  /**
   * Set when the wizard was opened from a sharing operation's page: the meter dialog then stays
   * scoped to that operation instead of asking which one again.
   */
  private fixedIdSharing: number | null = null;
  /**
   * Where to go once the key is saved. The wizard does not save — it hands the draft to the full
   * creator — so this has to be forwarded there, or the round-trip back to the caller is lost.
   */
  readonly returnUrl = signal<string | null>(null);
  /** Back-arrow target: whoever sent us here, else the keys list. */
  readonly backUrl = computed(() => this.returnUrl() ?? '/keys');

  formSecondStep!: FormGroup;
  consumers: ConsumerDTO[] = [];
  readonly displayEnd = signal(false);
  readonly formIterations = signal<FormGroup[]>([]);
  iterations: IterationDTO[] = [];
  lastIteration = -1;
  numberIterations: number[] = [];
  lastForm!: FormGroup;

  ngOnInit(): void {
    this.formFirstStep = new FormGroup({
      inputSource: new FormControl<ParticipantSource>('manual'),
      // `null`, not `''`: p-inputNumber renders its model through
      // `Intl.NumberFormat.format()`, which turns an empty string into a `0` the
      // user then has to clear. Only null/undefined render as a blank field.
      nb_consumers: new FormControl<number | null>(null, [Validators.required, Validators.min(1)]),
    });
    this.lastForm = new FormGroup({
      key_name: new FormControl('', [Validators.required]),
      key_description: new FormControl('', [Validators.required]),
    });

    const params = this.route.snapshot.queryParamMap;
    this.returnUrl.set(sanitizeReturnUrl(params.get('returnUrl')));
    const idSharing = Number(params.get('idSharing'));
    this.fixedIdSharing = Number.isInteger(idSharing) && idSharing > 0 ? idSharing : null;

    // Arriving from a sharing operation: its meters were already picked, so land on a step 0 that
    // is filled in rather than asking for a count the caller has already answered.
    const state = history.state as { consumers?: string[] } | null;
    const transferred = state?.consumers;
    if (transferred?.length) {
      this.onParticipantSourceChange('operation');
      this.applyImportedParticipants(transferred, false);
    }
  }

  /** Step 0's source radio — switching back to a manual count drops the imported names. */
  onParticipantSourceChange(source: ParticipantSource): void {
    this.participantSource.set(source);
    this.formFirstStep.get('inputSource')?.setValue(source);
    if (source === 'manual' && this.participantNames().length > 0) {
      this.participantNames.set([]);
      this.resetParticipants(0);
    }
  }

  /**
   * Picks the meters of a sharing operation and turns them into the participant list.
   *
   * Reuses the very dialog the full creator opens, so both entry points import the same way: the
   * operation is fixed when the wizard was opened from an operation's page, and chosen in the
   * dialog otherwise.
   */
  importFromSharingOperation(): void {
    const ref = this.dialogService.open(ImportSharingOperationMeters, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      header: this.translate.instant('KEY.IMPORT_FROM_SHARING_OPERATION.HEADER') as string,
      width: '900px',
      breakpoints: { '1024px': '90vw', '640px': '100vw' },
      styleClass: 'responsive-dialog',
      data: this.fixedIdSharing ? { idSharing: this.fixedIdSharing } : {},
    });

    ref?.onClose
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((selectedEANs: string[] | null) => {
        if (!selectedEANs?.length) return;
        this.applyImportedParticipants(selectedEANs, true);
      });
  }

  /**
   * Makes the imported EANs the participants: they set the count *and* pre-fill the names, so
   * `nb_consumers` stays the single source of truth every later step already reads.
   */
  private applyImportedParticipants(eans: string[], notify: boolean): void {
    const names = [...new Set(eans.map((ean) => ean.trim()).filter((ean) => ean !== ''))];
    if (names.length === 0) return;

    this.participantNames.set(names);
    this.resetParticipants(names.length);

    if (notify) {
      this.snackbar.openSnackBar(
        this.translate.instant('KEY.IMPORT_FROM_SHARING_OPERATION.IMPORTED', {
          added: names.length,
        }) as string,
        VALIDATION_TYPE,
      );
    }
  }

  /**
   * Rebuilds step 1 from scratch for a new participant count. `submitFirstForm` only grows or
   * shrinks the existing controls, so the previous names have to be cleared out first or an import
   * would leave stale ones behind.
   */
  private resetParticipants(count: number): void {
    // See `ngOnInit`: blanking the field means `null`, an empty string shows a `0`.
    this.formFirstStep.patchValue({ nb_consumers: count > 0 ? count : null });
    this.secondStep.set(false);
    this.nbConsumers = -1;
    this.consumers = [];
    // Other participants: the percentages typed for the previous ones go with them.
    this.refreshIterations();
    if (count > 0) {
      this.submitFirstForm();
    }
  }

  submitFirstForm(): void {
    if (this.formFirstStep.valid) {
      const firstStepValue = this.formFirstStep.getRawValue() as FirstStepValue;
      if (!this.secondStep()) {
        this.nbConsumers = firstStepValue.nb_consumers;
        this.formSecondStep = new FormGroup({});
        for (let i = 0; i < this.nbConsumers; i++) {
          this.formSecondStep.addControl(
            'consumer_name_' + i,
            new FormControl(this.participantNames()[i] ?? '', [Validators.required]),
          );
        }
        this.secondStep.set(true);
      } else {
        if (this.nbConsumers != firstStepValue.nb_consumers) {
          if (this.nbConsumers < firstStepValue.nb_consumers) {
            // Add missing ones
            for (let i = this.nbConsumers; i < firstStepValue.nb_consumers; i++) {
              this.formSecondStep.addControl(
                'consumer_name_' + i,
                new FormControl(this.participantNames()[i] ?? '', [Validators.required]),
              );
            }
          } else {
            // Remove the excedent
            for (let i = this.nbConsumers; i > firstStepValue.nb_consumers; i--) {
              this.formSecondStep.removeControl('consumer_name_' + (i - 1));
            }
            this.consumers.splice(firstStepValue.nb_consumers);
            this.refreshIterations();
          }
          this.nbConsumers = +firstStepValue.nb_consumers;
        }
      }
    }
  }
  get controls(): string[] {
    return Object.keys(this.formSecondStep.controls);
  }

  submitSecondForm(): void {
    if (!this.formFirstStep.valid) {
      this.formFirstStep.markAllAsTouched(); // Show errors
      this.snackbar.openSnackBar(
        this.translate.instant('KEY.ERRORS.FIRST_STEP_ERROR') as string,
        ERROR_TYPE,
      );
      return;
    }
    this.submitFirstForm();
    this.formSecondStep.markAllAsTouched();
    if (this.formSecondStep.valid) {
      // Creation of consumers
      this.consumers = [];
      const secondStepValue = this.formSecondStep.getRawValue() as SecondStepValue;
      for (let i = 0; i < this.nbConsumers; i++) {
        this.consumers.push({
          id: -1,
          name: secondStepValue[`consumer_name_${i}`],
          energy_allocated_percentage: -1,
        });
      }
      if (this.formIterations().length === 0) {
        this.formIterations.set([this.newIterationForm()]);
        this.numberIterations.push(this.lastIteration++);
      }
      this.refreshIterations();
    }
  }

  private noteOf(name: string): string | null {
    this.locale();
    return regulatorText(this.translate, this.rules()?.regulator, name);
  }

  /** An iteration hands out everything still in reserve unless its advanced option says less. */
  private newIterationForm(): FormGroup {
    const form = new FormGroup({
      type: new FormControl('', [Validators.required]),
      inj_percentage: new FormControl<number | null>(100, [
        Validators.required,
        Validators.min(0),
        Validators.max(100),
      ]),
      shares: new FormArray<FormControl<number | null>>([]),
    });
    form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshIterations());
    return form;
  }

  private iterationValues(): IterationFormValue[] {
    return this.formIterations().map((form) => form.getRawValue() as IterationFormValue);
  }

  sharesOf(form: FormGroup): FormArray<FormControl<number | null>> {
    return form.get('shares') as FormArray<FormControl<number | null>>;
  }

  isSpecific(form: FormGroup): boolean {
    return Number(form.get('type')?.value) === SPECIFIC;
  }

  isSettled(form: FormGroup): boolean {
    return form.get('inj_percentage')?.disabled ?? false;
  }

  sharesTotal(form: FormGroup): string {
    const total = this.sharesOf(form).value.reduce<number>((sum, share) => sum + (share ?? 0), 0);
    return formatPercent(total / 100, this.locale(), '1.0-2');
  }

  /**
   * A second fixed specific iteration starts from the percentages of the first: such a key usually
   * keeps them.
   */
  onTypeChange(index: number): void {
    const form = this.formIterations()[index];
    if (!this.isSpecific(form) || this.sharesOf(form).value.some((share) => share !== null)) return;
    const model = this.formIterations().find((other) => other !== form && this.isSpecific(other));
    if (model) this.sharesOf(form).patchValue(this.sharesOf(model).getRawValue());
  }

  /**
   * Brings the iterations in line with their forms and the participants, and has the key evaluated
   * once each iteration has a type.
   */
  private refreshIterations(): void {
    const forms = this.formIterations();
    for (const form of forms) {
      const shares = this.sharesOf(form);
      while (shares.length < this.consumers.length) {
        shares.push(new FormControl<number | null>(null), { emitEvent: false });
      }
      while (shares.length > this.consumers.length) {
        shares.removeAt(shares.length - 1, { emitEvent: false });
      }
    }
    // Once an iteration hands out everything, the next ones get its whole surplus.
    const injection = this.iterationValues().map((value) => (value.inj_percentage ?? 0) / 100);
    forms.forEach((form, index) => {
      const control = form.get('inj_percentage');
      const reached = [...injection.slice(0, index), 1];
      if (settledIterations(reached)[index]) {
        injection[index] = 1;
        control?.setValue(100, { emitEvent: false });
        control?.disable({ emitEvent: false });
      } else {
        control?.enable({ emitEvent: false });
      }
    });

    const values = this.iterationValues();
    const complete = this.consumers.length > 0 && values.every(({ type }) => type !== '');
    const stored = storedShares(injection);
    this.iterations = complete
      ? values.map(({ type, shares }, index) =>
          this.computeIteration(Number(type), stored[index], index + 1, shares),
        )
      : [];
    this.drafts.next(complete ? { iterations: structuredClone(this.iterations) } : null);
  }

  /**
   * @param injection - Stored fraction: of the whole injection, not of what is in reserve.
   * @param shares - The participants' percentages, read for a fixed specific key only.
   */
  computeIteration(
    type: number,
    injection: number,
    number: number,
    shares: (number | null)[] = [],
  ): IterationDTO {
    const shareOf = (index: number): number => {
      if (type === PRORATA) return -1;
      if (type === SPECIFIC) return (shares[index] ?? 0) / 100;
      return 1 / this.consumers.length;
    };
    return {
      id: -1,
      number,
      energy_allocated_percentage: injection,
      // Objects of its own: a shared one would copy an edit to every iteration.
      consumers: this.consumers.map(({ id, name }, index) => ({
        id,
        name,
        energy_allocated_percentage: shareOf(index),
      })),
    };
  }

  addIteration(): void {
    if (!this.canAddIteration()) return;
    this.formIterations.update((forms) => [...forms, this.newIterationForm()]);
    this.refreshIterations();
  }

  submitIteration(): void {
    if (!this.formFirstStep.valid) {
      this.formFirstStep.markAllAsTouched();
      this.snackbar.openSnackBar(
        this.translate.instant('KEY.ERRORS.FIRST_STEP_ERROR') as string,
        ERROR_TYPE,
      );
      return;
    }
    this.submitFirstForm();

    if (!this.formSecondStep.valid) {
      this.formSecondStep.markAllAsTouched();
      this.snackbar.openSnackBar(
        this.translate.instant('KEY.ERRORS.SECOND_STEP_ERROR') as string,
        ERROR_TYPE,
      );
      return;
    }
    this.submitSecondForm();
    this.formIterations().forEach((form) => form.markAllAsTouched());
    // The backend's last word. While an answer is on its way or none came, the next page asks again.
    const refused = !this.live().pending && this.live().conformity?.status === 'INVALID';
    this.displayEnd.set(
      this.iterations.length > 0 &&
        !refused &&
        this.formIterations().every((form) => !form.invalid),
    );
  }

  deleteIteration(index: number): void {
    if (this.formIterations().length <= 1) return;
    this.formIterations.update((forms) => forms.filter((_, position) => position !== index));
    this.refreshIterations();
  }

  toggleAdvanced(): void {
    this.showAdvanced.update((shown) => !shown);
  }

  submitKey(): void {
    if (!this.formFirstStep.valid) {
      this.formFirstStep.markAllAsTouched();
      this.snackbar.openSnackBar(
        this.translate.instant('KEY.ERRORS.FIRST_STEP_ERROR') as string,
        ERROR_TYPE,
      );
      return;
    }
    this.submitFirstForm();

    if (!this.formSecondStep.valid) {
      this.formSecondStep.markAllAsTouched();
      this.snackbar.openSnackBar(
        this.translate.instant('KEY.ERRORS.SECOND_STEP_ERROR') as string,
        ERROR_TYPE,
      );
      return;
    }
    this.submitSecondForm();
    for (const fIteration of this.formIterations()) {
      if (fIteration.invalid) {
        fIteration.markAllAsTouched();
        return;
      }
    }

    this.submitIteration();
    if (this.displayEnd() && this.lastForm.valid) {
      const lastFormValue = this.lastForm.getRawValue() as LastFormValue;
      const key: KeyDTO = {
        id: -1,
        name: lastFormValue.key_name,
        description: lastFormValue.key_description,
        iterations: this.iterations,
      };
      this.eventBus.emit('keyStepByStep', key);
      const returnUrl = this.returnUrl();
      void this.router.navigate(['/keys/add'], {
        queryParams: returnUrl ? { returnUrl } : {},
        state: { keyData: key },
      });
    }
  }
}
