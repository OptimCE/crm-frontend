import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { formatDate } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormErrorSummaryComponent } from '../../../../shared/components/summary-error.handler/summary-error.handler.component';
import { InputTextModule } from 'primeng/inputtext';
import { RadioButtonModule } from 'primeng/radiobutton';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Button } from 'primeng/button';
import { ErrorHandlerComponent } from '../../../../shared/components/error.handler/error.handler.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Textarea } from 'primeng/textarea';
import { Select } from 'primeng/select';
import { DatePicker } from 'primeng/datepicker';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { Message } from 'primeng/message';
import { Observable } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { ErrorAdded, ErrorSummaryAdded } from '../../../../shared/types/error.types';
import {
  CompleteMeterDataDTO,
  injectionStatusForPatch,
  injectionStatusFromApi,
  MeterMissingField,
  MetersDataDTO,
  MetersDTO,
  PatchMeterDataDTO,
  productionChainForPatch,
  productionChainFromApi,
  UpdateFutureMeterDataDTO,
} from '../../../../shared/dtos/meter.dtos';
import { fromLocalDateString, toLocalDateString } from '../../../../shared/utils/date.utils';
import { ApiResponse } from '../../../../core/dtos/api.response';
import { MembersPartialDTO } from '../../../../shared/dtos/member.dtos';
import { MemberService } from '../../../../shared/services/member.service';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { MeterService } from '../../../../shared/services/meter.service';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import {
  translatedOptions,
  translationChanges,
} from '../../../../shared/utils/translated-options.utils';
import { findGrdOption, grdSelectOptions } from '../../../../shared/constants/grd';
import { LocaleDatePipe } from '../../../../shared/pipes/locale-format/locale-format-pipes';
import {
  newRecordStartRange,
  ProcedureDateNotice,
  StartDateRange,
  recordStartRange,
  startRangeKey,
} from '../../../../shared/utils/meter-timeline.utils';
import {
  MeterDataStatus,
  ClientType,
  InjectionStatus,
  MeterRate,
  ProductionChain,
} from '../../../../shared/types/meter.types';

import {
  COMPLETION_SKIPPED,
  controlsToComplete,
  isBlank,
  isControlEmpty,
  isProducing,
  isToComplete,
  missingFieldLabelKey,
  numberOrUndefined,
  POWER_CONTROLS,
  textOrUndefined,
  updatedValue,
} from '../meter-form';

// Large enough to hold every member of a community, so any of them can be picked.
const MEMBERS_PAGE_LIMIT = 500;

/** How often, and how many times, the first field to complete is offered the focus. */
const FOCUS_RETRY_MS = 50;
const FOCUS_TRIES = 20;

/** What a field holds as an edit compares it: an empty input, `''` and null are all "nothing". */
function comparable(value: unknown): unknown {
  return isBlank(value) ? null : value;
}

/** A number to send in an edit: null for an empty input (which clears), never `''`. */
function numberOrNull(value: unknown): number | null {
  return numberOrUndefined(value) ?? null;
}

/** What a control focuses: itself when it can, else its first focusable part (a PrimeNG select). */
function focusTarget(field: HTMLElement): HTMLElement {
  if (field.matches('input, textarea, button, [tabindex]')) return field;
  return (
    field.querySelector<HTMLElement>('input, textarea, [tabindex]:not([tabindex="-1"])') ?? field
  );
}

export interface MeterDataUpdateDialogData {
  /**
   * The record the form starts from. With `editFuture`, the record to edit; otherwise the one the
   * new record follows.
   */
  meterData?: MetersDataDTO;
  id: string;
  /** The meter's whole timeline: it bounds the start date. */
  meter?: MetersDTO;
  /**
   * Edit `meterData`, which has not started yet, in place (start date included) instead of adding
   * a record after it.
   */
  editFuture?: boolean;
  /** With `editFuture`: what a move corrects in a procedure under way (corrective draft). */
  notices?: ProcedureDateNotice[];
  /**
   * The meter's procedure drives its status (espace administratif): the select
   * is locked on the current status, which every save sends along unchanged
   * (crm-backend refuses a change, 409).
   */
  statusDrivenByProcedure?: boolean;
  /**
   * Complete `meterData` (the meter's record in force, or before it starts its first one) instead of
   * adding a record: these missing fields are pointed at and the first one focused, every other field
   * is locked, and the save fills them in place (`PATCH /meters/data/complete`), with no new period.
   */
  complete?: readonly MeterMissingField[];
  /**
   * Fields to point at in an ordinary update (a dated change), the first one focused: a missing
   * holder is completed that way, never in place.
   */
  pointAt?: readonly MeterMissingField[];
}

interface MeterDataCategory<T = number> {
  id: T;
  name: string;
}

interface MeterDataStatusOption {
  value: MeterDataStatus;
  label: string;
}

/** The form's values. What may be left empty holds `''` or null. */
interface MeterDataFormValue {
  description: string | null;
  samplingPower: number | '' | null;
  totalGeneratingCapacity: number | '' | null;
  amperage: number | '' | null;
  rate: MeterDataCategory<MeterRate>;
  productionChain: MeterDataCategory<ProductionChain> | '' | null;
  clientType: MeterDataCategory<ClientType>;
  member: MembersPartialDTO | '' | null;
  dateStart: string | Date;
  status: MeterDataStatus;
  injectionStatus: MeterDataCategory<InjectionStatus> | '' | null;
  /** A stable operator id, `optionValue` of the GRD select; empty when none is chosen. */
  grd: string | null;
}

@Component({
  selector: 'app-meter-data-update',
  imports: [
    InputTextModule,
    RadioButtonModule,
    ReactiveFormsModule,
    Button,
    ErrorHandlerComponent,
    TranslatePipe,
    FormErrorSummaryComponent,
    Textarea,
    Select,
    DatePicker,
    ConfirmDialog,
    Message,
    LocaleDatePipe,
  ],
  templateUrl: './meter-data-update.html',
  styleUrl: './meter-data-update.css',
  providers: [ConfirmationService],
})
export class MeterDataUpdate implements OnInit {
  private memberService = inject(MemberService);
  private config = inject(DynamicDialogConfig);
  private meterService = inject(MeterService);
  private ref = inject(DynamicDialogRef);
  private translate = inject(TranslateService);
  private errorHandler = inject(ErrorMessageHandler);
  private confirmationService = inject(ConfirmationService);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly errorMemberAdded = signal<ErrorAdded>({});
  readonly errorsSummaryAdded = signal<ErrorSummaryAdded>({});

  readonly meterData?: MetersDataDTO;
  readonly id: string;
  readonly statusDrivenByProcedure: boolean;
  /** The record being edited in place, or null when the form adds one. */
  readonly futureRecord: MetersDataDTO | null;
  /** Completing `meterData` in place: see {@link MeterDataUpdateDialogData.complete}. */
  readonly completing: boolean;
  /** The controls pointed at while they are empty. */
  readonly toComplete: readonly string[];
  private focusTimer?: ReturnType<typeof setTimeout>;
  /** The days the backend accepts as a start date. */
  readonly startRange: StartDateRange;
  /** Names the days a record still to come may move to. */
  readonly startRangeKey: string | null;
  readonly notices: ProcedureDateNotice[];
  /**
   * The records still to come when the form adds one: it can only follow the last of them, so the
   * form says which it is and what to do to change the configuration before it.
   */
  readonly planned: { count: number; date: Date | null } | null;
  metersForm!: FormGroup;
  readonly statusOptions = translatedOptions<MeterDataStatusOption>([
    { value: MeterDataStatus.ACTIVE, label: 'METER.STATUS.ACTIVE_LABEL' },
    { value: MeterDataStatus.INACTIVE, label: 'METER.STATUS.INACTIVE_LABEL' },
    { value: MeterDataStatus.WAITING_GRD, label: 'METER.STATUS.WAITING_GRD_LABEL' },
    { value: MeterDataStatus.WAITING_MANAGER, label: 'METER.STATUS.WAITING_MANAGER_LABEL' },
  ]);
  readonly productionChainCategory = signal<MeterDataCategory<ProductionChain>[]>([
    { id: ProductionChain.PHOTOVOLTAIC, name: '' },
    { id: ProductionChain.WIND, name: '' },
    { id: ProductionChain.HYDRO, name: '' },
    { id: ProductionChain.BIOMASS, name: '' },
    { id: ProductionChain.BIOGAS, name: '' },
    { id: ProductionChain.COGEN_FOSSIL, name: '' },
    { id: ProductionChain.OTHER, name: '' },
    { id: ProductionChain.NONE, name: '' },
  ]);
  readonly rateCategory = signal<MeterDataCategory<MeterRate>[]>([
    { id: MeterRate.SIMPLE, name: '' },
    { id: MeterRate.BI_HOURLY, name: '' },
    { id: MeterRate.EXCLUSIVE_NIGHT, name: '' },
  ]);
  readonly clientCategory = signal<MeterDataCategory<ClientType>[]>([
    { id: ClientType.RESIDENTIAL, name: '' },
    { id: ClientType.PROFESSIONAL, name: '' },
    { id: ClientType.INDUSTRIAL, name: '' },
  ]);
  readonly injectionStatusCategory = signal<MeterDataCategory<InjectionStatus>[]>([
    { id: InjectionStatus.AUTOPROD_OWNER, name: '' },
    { id: InjectionStatus.AUTOPROD_RIGHTS, name: '' },
    { id: InjectionStatus.INJECTION_OWNER, name: '' },
    { id: InjectionStatus.INJECTION_RIGHTS, name: '' },
    { id: InjectionStatus.NONE, name: '' },
  ]);
  private readonly translationChanged = translationChanges();
  // The static list, then Elia under its translated label (a new array: p-select takes a
  // mutable one).
  readonly grdAvailable = computed(() => {
    this.translationChanged();
    return grdSelectOptions(
      null,
      this.translate.instant('METER.INFORMATIONS.GRD_ELIA_OPTION') as string,
    );
  });
  /** The select's value on opening: an untouched select leaves `grd` out of the PATCH. */
  private initialGrd = '';
  readonly membersList = signal<MembersPartialDTO[]>([]);
  constructor() {
    const data = this.config.data as MeterDataUpdateDialogData;
    this.meterData = data.meterData;
    this.id = data.id;
    this.statusDrivenByProcedure = data.statusDrivenByProcedure === true;
    this.futureRecord = data.editFuture === true ? (data.meterData ?? null) : null;
    this.startRange = this.futureRecord
      ? recordStartRange(data.meter, this.futureRecord)
      : newRecordStartRange(data.meter);
    this.startRangeKey = this.futureRecord ? startRangeKey(this.startRange) : null;
    this.notices = data.notices ?? [];
    this.completing = (data.complete?.length ?? 0) > 0 && !!data.meterData;
    this.toComplete = controlsToComplete(data.complete ?? data.pointAt ?? []);
    afterNextRender(() => {
      if (this.toComplete.length > 0) this.focusFirstToComplete(FOCUS_TRIES);
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.focusTimer));
    // A completion adds no record: what is planned after it does not matter here.
    const future = this.futureRecord || this.completing ? [] : (data.meter?.futur_meter_data ?? []);
    const last = future.map((record) => record.start_date).sort();
    this.planned = last.length
      ? { count: last.length, date: fromLocalDateString(last[last.length - 1]) }
      : null;
  }

  /**
   * Puts the focus on the first field to complete. The dialog shows up some frames after it renders,
   * and a hidden field cannot take the focus: so it is offered again until the field has it.
   */
  private focusFirstToComplete(tries: number): void {
    const marked = this.host.nativeElement.querySelector<HTMLElement>('.missing-field');
    const field = marked ? focusTarget(marked) : null;
    field?.focus();
    if (tries === 0 || (field && field === field.ownerDocument.activeElement)) return;
    this.focusTimer = setTimeout(() => this.focusFirstToComplete(tries - 1), FOCUS_RETRY_MS);
  }

  /** Whether a control is pointed at as missing, and still empty. */
  protected missing(name: string): boolean {
    return isToComplete(this.metersForm, this.toComplete, name);
  }

  /** A card radio's click: a locked group keeps its value. */
  protected pick(name: string, value: unknown): void {
    const control = this.metersForm.get(name);
    if (control?.enabled) control.setValue(value);
  }

  ngOnInit(): void {
    // Build the form before subscribing: a cached members list is emitted synchronously,
    // and the holder pre-fill would otherwise be lost (empty holder, then removed on save).
    // Only the core of a record is required (rate, client type, status, start date): the rest may
    // be completed later, from the banner of the meter's page.
    this.metersForm = new FormGroup({
      description: new FormControl('', []),
      samplingPower: new FormControl(''),
      totalGeneratingCapacity: new FormControl(''),
      amperage: new FormControl(''),
      rate: new FormControl('', [Validators.required]),
      productionChain: new FormControl(''),
      clientType: new FormControl('', [Validators.required]),
      member: new FormControl('', [this.validMemberValidator()]),
      dateStart: new FormControl('', [Validators.required]),
      status: new FormControl('', [Validators.required]),
      injectionStatus: new FormControl(''),
      grd: new FormControl(''),
    });
    this.memberService
      .getMembersList({ page: 1, limit: MEMBERS_PAGE_LIMIT })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response && response.data) {
            this.membersList.set(this.withCurrentHolder(response.data as MembersPartialDTO[]));
            if (this.meterData && this.meterData.member) {
              const member = this.meterData.member;
              this.metersForm.patchValue({
                member: this.membersList().find((m) => m.id === member.id),
              });
            }
          } else {
            console.error(response);
          }
        },
        error: (error) => {
          console.error(error);
        },
      });

    this.setupErrorTranslation();
    this.setupTranslationCategory();
    if (this.meterData) {
      // A meter saved with "Aucun" comes back as null, which matches no option.
      const productionChain = productionChainFromApi(this.meterData.production_chain);
      const injectionStatus = injectionStatusFromApi(this.meterData.injection_status);
      this.metersForm.patchValue({
        description: this.meterData.description,
        samplingPower: this.meterData.sampling_power,
        totalGeneratingCapacity: this.meterData.totalGenerating_capacity,
        amperage: this.meterData.amperage,
        productionChain: this.productionChainCategory().find((p) => p.id === productionChain),
        injectionStatus: this.injectionStatusCategory().find((p) => p.id === injectionStatus),
        rate: this.rateCategory().find((p) => p.id === this.meterData?.rate),
        clientType: this.clientCategory().find((p) => p.id === this.meterData?.client_type),
        // An id or a legacy name ("RESA", "ELIA"); one that names no operator (a bare
        // "Fluvius") leaves the select empty, to pick.
        grd: findGrdOption(this.meterData.grd)?.id ?? '',
        status: this.meterData.status,
      });
      // Editing in place: the record's own date, also shown (locked) while completing it.
      const inPlace = this.futureRecord ?? (this.completing ? this.meterData : null);
      if (inPlace) {
        this.metersForm.patchValue({
          dateStart: fromLocalDateString(inPlace.start_date),
        });
      }
      this.initialGrd = (this.metersForm.get('grd')?.value as string | null) ?? '';
      // Reopen it as the coupling below left it. A legacy record with an injection status but no
      // chain stays editable: locking it to "Aucun" would rewrite it on an unrelated save.
      if (productionChain === ProductionChain.NONE && injectionStatus === InjectionStatus.NONE) {
        this.metersForm.get('injectionStatus')?.disable();
      }
      // `getRawValue()` still sends the locked status, unchanged.
      if (this.statusDrivenByProcedure) {
        this.metersForm.get('status')?.disable();
      }
      if (this.completing) {
        this.lockAllButToComplete();
      }
    }
  }

  /**
   * Completing fills empty fields only, in place: every other control is locked. A missing
   * production chain or injection status opens empty rather than on "Aucun", the value the API's
   * null reads as, so that it shows as missing.
   */
  private lockAllButToComplete(): void {
    const record = this.meterData;
    const storedNull: Record<string, boolean> = {
      productionChain: record?.production_chain == null,
      injectionStatus: record?.injection_status == null,
    };
    for (const [name, control] of Object.entries(this.metersForm.controls)) {
      if (!this.toComplete.includes(name)) {
        control.disable({ emitEvent: false });
        continue;
      }
      control.enable({ emitEvent: false });
      // A value the record already holds stays shown: a completion then writes it on the records to
      // come that lack it. "Aucun" read from a null, and a power of 0, are empty.
      if (
        storedNull[name] ||
        (POWER_CONTROLS.includes(name) && isControlEmpty(this.metersForm, name))
      ) {
        control.setValue('', { emitEvent: false });
      }
    }
  }

  /** What a completion would fill, as the form stands. */
  private completion(form: MeterDataFormValue): CompleteMeterDataDTO {
    const asked = (name: string): boolean => this.toComplete.includes(name);
    const grd = textOrUndefined(form.grd);
    const chain = form.productionChain ? form.productionChain.id : undefined;
    const status = form.injectionStatus ? form.injectionStatus.id : undefined;
    const capacity = numberOrUndefined(form.totalGeneratingCapacity);
    return {
      EAN: this.id,
      ...(asked('grd') && grd && { grd, grd_source: 'manual' as const }),
      // "Aucun" fills nothing: it is what the missing value already reads as.
      ...(asked('productionChain') &&
        chain !== undefined &&
        chain !== ProductionChain.NONE && { production_chain: chain }),
      ...(asked('injectionStatus') &&
        status !== undefined &&
        status !== InjectionStatus.NONE && { injection_status: status }),
      ...(asked('totalGeneratingCapacity') &&
        capacity !== undefined &&
        capacity > 0 && { total_generating_capacity: capacity }),
    };
  }

  /** Whether a completion has anything to fill: otherwise its button skips to the next form. */
  protected completionFilled(): boolean {
    return (
      Object.keys(this.completion(this.metersForm.getRawValue() as MeterDataFormValue)).length > 1
    );
  }

  /**
   * The fields the meter's page will report missing on this record once it is saved as it stands,
   * for the reminder above the button. None of them prevents saving.
   */
  protected emptyExpectedLabels(): string[] {
    const form = this.metersForm.getRawValue() as MeterDataFormValue;
    const chain = form.productionChain ? form.productionChain.id : null;
    const status = form.injectionStatus ? form.injectionStatus.id : null;
    const capacity = numberOrUndefined(form.totalGeneratingCapacity) ?? null;
    const empty: MeterMissingField[] = [];
    if (isBlank(form.grd)) empty.push('grd');
    if (!form.member) empty.push('holder');
    if (isProducing({ productionChain: chain, injectionStatus: status, capacity })) {
      if (status === null || status === InjectionStatus.NONE) empty.push('injection_status');
      if (!capacity || capacity <= 0) empty.push('total_generating_capacity');
      if (chain === null || chain === ProductionChain.NONE) empty.push('production_chain');
    }
    return empty.map((field) => this.translate.instant(missingFieldLabelKey(field)) as string);
  }
  setupErrorTranslation(): void {
    this.translate
      .get(['METER.UPDATE_DATA.ERRORS.SELECTED_MEMBER_INCORRECT'])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        this.errorMemberAdded.set({
          invalidMember: () => translation['METER.UPDATE_DATA.ERRORS.SELECTED_MEMBER_INCORRECT'],
        });
        this.errorsSummaryAdded.set({
          invalidMember: (_: unknown, _controlName: string) =>
            translation['METER.UPDATE_DATA.ERRORS.SELECTED_MEMBER_INCORRECT'],
        });
      });
  }

  setupTranslationCategory(): void {
    this.setupProductionChainCategory();
    this.setupRateCategory();
    this.setupClientCategory();
    this.setupInjectionStatusCategory();
  }

  setupProductionChainCategory(): void {
    this.translate
      .get([
        'METER.CATEGORIES.PRODUCTION_CHAIN.PHOTOVOLTAIC',
        'METER.CATEGORIES.PRODUCTION_CHAIN.WIND',
        'METER.CATEGORIES.PRODUCTION_CHAIN.HYDROELECTRIC',
        'METER.CATEGORIES.PRODUCTION_CHAIN.SOLID_BIOMASS',
        'METER.CATEGORIES.PRODUCTION_CHAIN.BIOGAS',
        'METER.CATEGORIES.PRODUCTION_CHAIN.FOSSIL_FIRE_COGENERATION',
        'METER.CATEGORIES.PRODUCTION_CHAIN.OTHER',
        'METER.CATEGORIES.PRODUCTION_CHAIN.NONE',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        const translations = [
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.PHOTOVOLTAIC'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.WIND'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.HYDROELECTRIC'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.SOLID_BIOMASS'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.BIOGAS'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.FOSSIL_FIRE_COGENERATION'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.OTHER'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.NONE'],
        ];
        this.productionChainCategory.update((items) =>
          items.map((item, index) => ({ ...item, name: translations[index] })),
        );
      });
  }

  setupRateCategory(): void {
    this.translate
      .get([
        'METER.CATEGORIES.RATE.SIMPLE',
        'METER.CATEGORIES.RATE.BI_HOURLY',
        'METER.CATEGORIES.RATE.EXCLUSIVE_NIGHT',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        const translations = [
          translation['METER.CATEGORIES.RATE.SIMPLE'],
          translation['METER.CATEGORIES.RATE.BI_HOURLY'],
          translation['METER.CATEGORIES.RATE.EXCLUSIVE_NIGHT'],
        ];
        this.rateCategory.update((items) =>
          items.map((item, index) => ({ ...item, name: translations[index] })),
        );
      });
  }

  setupClientCategory(): void {
    this.translate
      .get([
        'METER.CATEGORIES.CLIENT.RESIDENTIAL',
        'METER.CATEGORIES.CLIENT.PROFESSIONAL',
        'METER.CATEGORIES.CLIENT.INDUSTRIAL',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        const translations = [
          translation['METER.CATEGORIES.CLIENT.RESIDENTIAL'],
          translation['METER.CATEGORIES.CLIENT.PROFESSIONAL'],
          translation['METER.CATEGORIES.CLIENT.INDUSTRIAL'],
        ];
        this.clientCategory.update((items) =>
          items.map((item, index) => ({ ...item, name: translations[index] })),
        );
      });
  }

  setupInjectionStatusCategory(): void {
    this.translate
      .get([
        'METER.CATEGORIES.INJECTION_STATUS.NONE',
        'METER.CATEGORIES.INJECTION_STATUS.AUTOPRODUCER_OWNER',
        'METER.CATEGORIES.INJECTION_STATUS.SELF_PRODUCTION_RIGHT_OF_USER',
        'METER.CATEGORIES.INJECTION_STATUS.OWNER_PURE_INJECTION',
        'METER.CATEGORIES.INJECTION_STATUS.PURE_INJECTION_RIGHT_OF_USE',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        const translations = [
          translation['METER.CATEGORIES.INJECTION_STATUS.AUTOPRODUCER_OWNER'],
          translation['METER.CATEGORIES.INJECTION_STATUS.SELF_PRODUCTION_RIGHT_OF_USER'],
          translation['METER.CATEGORIES.INJECTION_STATUS.OWNER_PURE_INJECTION'],
          translation['METER.CATEGORIES.INJECTION_STATUS.PURE_INJECTION_RIGHT_OF_USE'],
          translation['METER.CATEGORIES.INJECTION_STATUS.NONE'],
        ];
        this.injectionStatusCategory.update((items) =>
          items.map((item, index) => ({ ...item, name: translations[index] })),
        );
      });
  }

  validMemberValidator(): ValidatorFn {
    return (control: AbstractControl) => {
      const value = control.value as MembersPartialDTO | null;

      // Allow empty values (handled by required validator)
      if (!value) {
        return null;
      }

      // Check if value is a valid member
      const isValid =
        typeof value === 'object' &&
        true &&
        'id' in value &&
        this.membersList().some((member) => member.id === value.id);
      return isValid ? null : { invalidMember: true };
    };
  }

  /**
   * The add wizard's coupling: no production chain means no injection either, so "Aucun" sets the
   * injection status to "Aucun" and locks it (`getRawValue()` still sends it); any other chain unlocks it.
   */
  onChangeProductionChain(): void {
    // Completing locks what it does not fill: the coupling would unlock the injection status.
    if (this.completing && !this.toComplete.includes('injectionStatus')) {
      return;
    }
    const chain = (
      this.metersForm.get('productionChain')?.value as MeterDataCategory<ProductionChain> | null
    )?.id;
    const injectionStatus = this.metersForm.get('injectionStatus');
    if (chain === ProductionChain.NONE) {
      injectionStatus?.setValue(
        this.injectionStatusCategory().find((i) => i.id === InjectionStatus.NONE),
      );
      injectionStatus?.disable();
    } else {
      injectionStatus?.enable();
    }
  }

  /**
   * Keep the current holder selectable even when it is not in the loaded page of members:
   * otherwise the field opens empty and saving silently removes the holder.
   */
  private withCurrentHolder(members: MembersPartialDTO[]): MembersPartialDTO[] {
    const holder = this.meterData?.member;
    if (!holder || members.some((m) => m.id === holder.id)) {
      return members;
    }
    return [holder, ...members];
  }

  onSubmit(): void {
    if (!this.metersForm.valid) {
      return;
    }

    const formValue = this.metersForm.getRawValue() as MeterDataFormValue;
    if (this.completing) {
      this.submitCompletion(formValue);
      return;
    }
    if (this.futureRecord) {
      this.submitFuture(this.futureRecord, formValue);
      return;
    }

    const updateMeterData: PatchMeterDataDTO = {
      EAN: this.id,
      // An empty box is absent (the previous record's value carries over), never the 0 of an
      // empty number input.
      // Absent = the previous record's value carries over; emptied over a value = null (empty). An
      // empty number box is never sent as 0.
      amperage: updatedValue(numberOrUndefined(formValue.amperage), this.meterData?.amperage),
      client_type: formValue.clientType.id,
      description: updatedValue(
        textOrUndefined(formValue.description),
        this.meterData?.description,
      ),
      end_date: undefined,
      ...this.grdPatch(formValue.grd),
      // "Aucun" is null, not absent: the backend keeps an omitted field from the previous record.
      injection_status: formValue.injectionStatus
        ? injectionStatusForPatch(formValue.injectionStatus.id)
        : undefined,
      member_id: formValue.member ? formValue.member.id : undefined,
      production_chain: formValue.productionChain
        ? productionChainForPatch(formValue.productionChain.id)
        : undefined,
      rate: formValue.rate.id,
      sampling_power: updatedValue(
        numberOrUndefined(formValue.samplingPower),
        this.meterData?.sampling_power,
      ),
      sharing_operation_id: undefined,
      start_date: this.startDate(formValue),
      status: formValue.status,
      total_generating_capacity: updatedValue(
        numberOrUndefined(formValue.totalGeneratingCapacity),
        this.meterData?.totalGenerating_capacity,
      ),
    };

    this.saveOnceHolderConfirmed(formValue, () =>
      this.meterService.patchMeterData(updateMeterData),
    );
  }

  /**
   * Saves an edited future record: only what changed is sent. An untouched field is then never
   * rewritten (the API reads an empty power back as 0, a legacy operator as no option), and a status
   * the procedure drives is left out.
   */
  private submitFuture(record: MetersDataDTO, form: MeterDataFormValue): void {
    const start_date = this.startDate(form);
    // An empty select is "Aucun" too: the API stores both as null.
    const injection_status = form.injectionStatus
      ? injectionStatusForPatch(form.injectionStatus.id)
      : null;
    const production_chain = form.productionChain
      ? productionChainForPatch(form.productionChain.id)
      : null;
    const member_id = form.member ? form.member.id : null;
    // The API answers null for what is empty, and an emptied input holds '' or null: all the same.
    const changed = (typed: unknown, stored: unknown): boolean =>
      comparable(typed) !== comparable(stored);
    const changes: Omit<UpdateFutureMeterDataDTO, 'id_meter_data'> = {
      ...(start_date !== record.start_date && { start_date }),
      ...(changed(form.description, record.description) && {
        description: textOrUndefined(form.description) ?? null,
      }),
      ...(changed(form.samplingPower, record.sampling_power) && {
        sampling_power: numberOrNull(form.samplingPower),
      }),
      ...(changed(form.totalGeneratingCapacity, record.totalGenerating_capacity) && {
        total_generating_capacity: numberOrNull(form.totalGeneratingCapacity),
      }),
      ...(changed(form.amperage, record.amperage) && { amperage: numberOrNull(form.amperage) }),
      ...(form.rate.id !== record.rate && { rate: form.rate.id }),
      ...(form.clientType.id !== record.client_type && { client_type: form.clientType.id }),
      ...(form.status !== record.status && { status: form.status }),
      ...(injection_status !== (record.injection_status ?? null) && { injection_status }),
      ...(production_chain !== (record.production_chain ?? null) && { production_chain }),
      ...this.grdPatch(form.grd),
      ...(member_id !== (record.member?.id ?? null) && { member_id }),
    };
    if (Object.keys(changes).length === 0) {
      this.ref.close();
      return;
    }
    this.saveOnceHolderConfirmed(form, () =>
      this.meterService.updateFutureMeterData(this.id, { id_meter_data: record.id, ...changes }),
    );
  }

  /**
   * Fills in place what was missing on the record, and nothing else: the other fields are locked,
   * and a field the API finds already filled (somebody else got there first) is refused.
   */
  private submitCompletion(form: MeterDataFormValue): void {
    const complete = this.completion(form);
    // Nothing filled: "Skip", the next form of the chain opens.
    if (Object.keys(complete).length === 1) {
      this.ref.close(COMPLETION_SKIPPED);
      return;
    }
    this.performSave(() => this.meterService.completeMeterData(complete));
  }

  private startDate(form: MeterDataFormValue): string {
    return toLocalDateString(
      form.dateStart instanceof Date ? form.dateStart : new Date(form.dateStart),
    );
  }

  /**
   * A new holder sees the meter's readings and is billed for it from the start date: make the
   * manager confirm the change so a mis-picked member is caught before saving.
   */
  private saveOnceHolderConfirmed(
    form: MeterDataFormValue,
    save: () => Observable<ApiResponse<string>>,
  ): void {
    const previousHolder = this.meterData?.member ?? null;
    const nextHolder = form.member || null;
    if ((previousHolder?.id ?? null) !== (nextHolder?.id ?? null)) {
      this.confirmHolderChange(previousHolder, nextHolder, form.dateStart, save);
      return;
    }
    this.performSave(save);
  }

  /**
   * The GRD fields of the PATCH. An untouched select sends none, so the backend keeps the
   * stored operator together with how it was set (a prefill stays `auto`, with its data
   * version). A changed one is the user's own choice.
   */
  private grdPatch(grd: string | null): Pick<PatchMeterDataDTO, 'grd' | 'grd_source'> {
    const chosen = grd ?? '';
    return chosen === this.initialGrd ? {} : { grd: chosen, grd_source: 'manual' };
  }

  private confirmHolderChange(
    previousHolder: MembersPartialDTO | null,
    nextHolder: MembersPartialDTO | null,
    dateStart: string | Date,
    save: () => Observable<ApiResponse<string>>,
  ): void {
    let messageKey = 'METER.UPDATE_DATA.HOLDER_CHANGE.TRANSFER_MESSAGE';
    if (!previousHolder) {
      messageKey = 'METER.UPDATE_DATA.HOLDER_CHANGE.ASSIGN_MESSAGE';
    } else if (!nextHolder) {
      messageKey = 'METER.UPDATE_DATA.HOLDER_CHANGE.REMOVE_MESSAGE';
    }
    this.confirmationService.confirm({
      header: this.translate.instant('METER.UPDATE_DATA.HOLDER_CHANGE.HEADER') as string,
      message: this.translate.instant(messageKey, {
        ean: this.id,
        from: previousHolder?.name ?? '',
        to: nextHolder?.name ?? '',
        date: formatDate(dateStart, 'dd/MM/yyyy', 'en-US'),
      }) as string,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.translate.instant('COMMON.ACTIONS.VALIDATE') as string,
      rejectLabel: this.translate.instant('COMMON.ACTIONS.CANCEL') as string,
      accept: () => this.performSave(save),
    });
  }

  private performSave(save: () => Observable<ApiResponse<string>>): void {
    save()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.ref.close(true);
          } else {
            this.errorHandler.handleError();
          }
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });
  }
}
