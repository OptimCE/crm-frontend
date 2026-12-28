import {
  afterNextRender,
  Component,
  DestroyRef,
  computed,
  ElementRef,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { InputTextModule } from 'primeng/inputtext';
import { ErrorHandlerComponent } from '../../../../shared/components/error.handler/error.handler.component';
import { RadioButtonModule } from 'primeng/radiobutton';
import { Button } from 'primeng/button';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FormErrorSummaryComponent } from '../../../../shared/components/summary-error.handler/summary-error.handler.component';
import {
  CompleteMeterDataDTO,
  MeterMissingField,
  MetersDTO,
  UpdateMeterDTO,
} from '../../../../shared/dtos/meter.dtos';
import { ApiResponse } from '../../../../core/dtos/api.response';
import { Observable } from 'rxjs';
import { PhaseCategory, ReadingFrequency, TarifGroup } from '../../../../shared/types/meter.types';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { MeterService } from '../../../../shared/services/meter.service';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { CreateAddressDTO } from '../../../../shared/dtos/address.dtos';
import { FieldLabelHelper } from '../../../../shared/components/field-label-helper/field-label-helper';
import { Message } from 'primeng/message';
import {
  AddressAutocomplete,
  AddressPicked,
} from '../../../../shared/components/address-autocomplete/address-autocomplete';
import {
  isAddressEmpty,
  prefixedAddressNames,
  readAddressFields,
} from '../../../../shared/components/address-autocomplete/address-field-source';
import {
  AddressPickStore,
  withPickedGeo,
} from '../../../../shared/components/address-autocomplete/address-pick-store';

import {
  ADDRESS_REQUIRED,
  COMPLETION_SKIPPED,
  missingFieldLabelKey,
  addressPart,
  hasAddress,
  isBlank,
  isRequired,
  isToComplete,
  controlsToComplete,
  recheckAddress,
  textOrUndefined,
  updatedValue,
} from '../meter-form';

/** How often, and how many times, the first field to complete is offered the focus. */
const FOCUS_RETRY_MS = 50;
const FOCUS_TRIES = 20;

/** The controls of the core, which an edit cannot empty. */
const REQUIRED_CONTROLS = ['tarifGroup', 'readingFrequency'];

export interface MeterUpdateDialogData {
  meter: MetersDTO;
  /**
   * Complete the meter instead of editing it: these missing fields (its address, its number) are
   * pointed at and the first one focused; every field that holds a value is locked, and the save
   * fills the empty ones only (`PATCH /meters/data/complete`), without touching the rest.
   */
  complete?: readonly MeterMissingField[];
}

interface MeterCategory<T> {
  id: T;
  name: string;
}

interface MeterUpdateFormValue {
  address_street: string;
  address_number: string;
  address_postcode: string;
  address_supplement: string;
  address_city: string;
  EAN: string;
  meterNumber: string | null;
  tarifGroup: MeterCategory<TarifGroup>;
  phasesNumber: MeterCategory<PhaseCategory> | '' | null;
  readingFrequency: MeterCategory<ReadingFrequency>;
}

@Component({
  selector: 'app-meter-update',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    InputTextModule,
    ErrorHandlerComponent,
    RadioButtonModule,
    Button,
    TranslatePipe,
    FormErrorSummaryComponent,
    FieldLabelHelper,
    AddressAutocomplete,
    Message,
  ],
  templateUrl: './meter-update.html',
  styleUrl: './meter-update.css',
})
export class MeterUpdate implements OnInit {
  private config = inject(DynamicDialogConfig);
  private meterService = inject(MeterService);
  private ref = inject(DynamicDialogRef);
  private translate = inject(TranslateService);
  private errorHandler = inject(ErrorMessageHandler);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly meter: MetersDTO;
  /** Completing the meter rather than editing it: see {@link MeterUpdateDialogData.complete}. */
  readonly completing: boolean;
  /** The controls pointed at while they are empty. */
  readonly toComplete: readonly string[];
  private focusTimer?: ReturnType<typeof setTimeout>;
  /**
   * The phases card the form opened on. A stored count no card shows (0, 2…) opens with none
   * selected: left as it is, it is not sent, rather than cleared.
   */
  private initialPhases: unknown;
  metersForm!: FormGroup;
  readonly tarifGroupCategory = signal<MeterCategory<TarifGroup>[]>([
    { id: TarifGroup.LOW_TENSION, name: '' },
    { id: TarifGroup.HIGH_TENSION, name: '' },
  ]);
  readonly phaseCategory = signal<MeterCategory<PhaseCategory>[]>([
    { id: PhaseCategory.SINGLE, name: '' },
    { id: PhaseCategory.THREE, name: '' },
  ]);
  readonly readingFrequencyCategory = signal<MeterCategory<ReadingFrequency>[]>([
    { id: ReadingFrequency.MONTHLY, name: '' },
    { id: ReadingFrequency.YEARLY, name: '' },
  ]);
  constructor() {
    const data = this.config.data as MeterUpdateDialogData;
    this.meter = data.meter;
    this.completing = (data.complete?.length ?? 0) > 0;
    this.toComplete = controlsToComplete(data.complete ?? []);
    afterNextRender(() => {
      if (this.toComplete.length > 0) this.focusFirstToComplete(FOCUS_TRIES);
    });
    this.destroyRef.onDestroy(() => clearTimeout(this.focusTimer));
  }

  /**
   * Puts the focus on the first field to complete. The dialog shows up some frames after it renders,
   * and a hidden field cannot take the focus: so it is offered again until the field has it.
   */
  private focusFirstToComplete(tries: number): void {
    const field = this.host.nativeElement.querySelector<HTMLElement>('.missing-field');
    field?.focus();
    if (tries === 0 || (field && field === field.ownerDocument.activeElement)) return;
    this.focusTimer = setTimeout(() => this.focusFirstToComplete(tries - 1), FOCUS_RETRY_MS);
  }

  /** Whether a field must be filled in as the form stands, for its asterisk. */
  protected required(name: string): boolean {
    return isRequired(this.metersForm, name, REQUIRED_CONTROLS);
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
    // Only the core is required; the address is whole or absent (`addressPart`).
    this.metersForm = new FormGroup(
      {
        address_street: new FormControl('', [addressPart]),
        address_number: new FormControl('', [addressPart]),
        address_postcode: new FormControl('', [addressPart]),
        address_supplement: new FormControl('', []),
        address_city: new FormControl('', [addressPart]),
        // Shown and carried in the payload, never editable: `updateMeter` uses the
        // EAN only to find the row (crm-backend meter.repository.ts:432-450) and
        // nothing in the platform can rewrite it, so an editable box here silently
        // discards what you type. Disabled rather than validated, because a meter
        // whose stored EAN predates the 18-digit rule must stay repairable —
        // `onSubmit` reads getRawValue(), which still includes disabled controls.
        EAN: new FormControl({ value: '', disabled: true }),
        meterNumber: new FormControl(''),
        tarifGroup: new FormControl('', [Validators.required]),
        phasesNumber: new FormControl(''),
        readingFrequency: new FormControl('', [Validators.required]),
      },
      { validators: recheckAddress },
    );
    // Translate the categories BEFORE picking the meter's values from them: the
    // translation replaces every item with a copy, and a card radio is checked
    // only when the control holds the very object it renders (PrimeNG compares
    // with ==). Picked first, the dialog opened with no dot on any card.
    this.setupTranslationCategory();
    // A meter recorded without an address, a number or phases opens with those fields empty.
    const address = this.meter.address;
    this.metersForm.patchValue({
      address_street: address?.street ?? '',
      address_number: address?.number ?? '',
      address_postcode: address?.postcode ?? '',
      address_supplement: address?.supplement ?? '',
      address_city: address?.city ?? '',
      EAN: this.meter.EAN,
      meterNumber: this.meter.meter_number ?? '',
      tarifGroup: this.tarifGroupCategory().find(
        (tarifGroup) => tarifGroup.id === this.meter.tarif_group,
      ),
      phasesNumber: this.phaseCategory().find((phase) => phase.id === this.meter.phases_number),
      readingFrequency: this.readingFrequencyCategory().find(
        (readingFrequency) => readingFrequency.id === this.meter.reading_frequency,
      ),
    });
    this.initialPhases = this.metersForm.get('phasesNumber')?.value as unknown;
    this.syncAddressDetailsVisibility();
    if (this.completing) {
      this.lockFilledControls();
    }
  }

  /** Whether the meter's phase count is unknown: none, or the legacy 0. */
  private phasesEmpty(): boolean {
    // A plain number: a legacy count can be one no PhaseCategory names.
    const phases = this.meter.phases_number as number | null;
    return phases === null || phases === undefined || phases <= 0;
  }

  /**
   * What a completion would fill, as the form stands: only what was empty and is now filled (the
   * rest is locked, and a value is changed by an edit).
   */
  private completion(): CompleteMeterDataDTO {
    const formValue = this.metersForm.getRawValue() as MeterUpdateFormValue;
    const phases = formValue.phasesNumber ? formValue.phasesNumber.id : null;
    const address = this.typedAddress(formValue);
    return {
      EAN: this.meter.EAN,
      ...(isBlank(this.meter.meter_number) && {
        meter_number: textOrUndefined(formValue.meterNumber),
      }),
      ...(this.toComplete.includes(ADDRESS_REQUIRED[0]) && address && { address }),
      ...(this.phasesEmpty() && phases !== null && { phases_number: phases }),
    };
  }

  /** Whether a completion has anything to fill: otherwise its button skips to the next form. */
  protected completionFilled(): boolean {
    return Object.values(this.completion()).filter((value) => value !== undefined).length > 1;
  }

  /**
   * The fields the meter's page will report missing once the edit is saved as it stands, for the
   * reminder above the button. None of them prevents saving.
   */
  protected emptyExpectedLabels(): string[] {
    const empty: MeterMissingField[] = [];
    if (!hasAddress(this.metersForm)) empty.push('address');
    if (isBlank(this.metersForm.get('meterNumber')?.value)) empty.push('meter_number');
    return empty.map((field) => this.translate.instant(missingFieldLabelKey(field)) as string);
  }

  /**
   * Completing fills empty fields only: every control that holds a value is locked, the address
   * as a whole (an address is given whole), and the register search with it.
   */
  private lockFilledControls(): void {
    const addressFilled =
      hasAddress(this.metersForm) && !this.toComplete.includes('address_street');
    for (const [name, control] of Object.entries(this.metersForm.controls)) {
      const isAddress = name.startsWith('address_');
      if (isAddress ? addressFilled : !isBlank(control.value)) {
        control.disable({ emitEvent: false });
      }
    }
    this.addressDetailsOpen.set(true);
  }

  /** The register search is of no use on a locked address. */
  protected readonly addressLocked = computed(
    () => this.completing && !this.toComplete.includes('address_street'),
  );
  setupTranslationCategory(): void {
    this.setupReadingFrequencyCategory();
    this.setupPhaseCategory();
    this.setupTarifGroupCategory();
  }

  setupReadingFrequencyCategory(): void {
    this.translate
      .get([
        'METER.CATEGORIES.READING_FREQUENCY.MONTHLY',
        'METER.CATEGORIES.READING_FREQUENCY.ANNUAL',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        this.readingFrequencyCategory.update((items) =>
          items.map((item, index) => ({
            ...item,
            name: [
              translation['METER.CATEGORIES.READING_FREQUENCY.MONTHLY'],
              translation['METER.CATEGORIES.READING_FREQUENCY.ANNUAL'],
            ][index],
          })),
        );
      });
  }

  setupPhaseCategory(): void {
    this.translate
      .get(['METER.CATEGORIES.PHASE.SINGLE_PHASE', 'METER.CATEGORIES.PHASE.THREE_PHASES'])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        this.phaseCategory.update((items) =>
          items.map((item, index) => ({
            ...item,
            name: [
              translation['METER.CATEGORIES.PHASE.SINGLE_PHASE'],
              translation['METER.CATEGORIES.PHASE.THREE_PHASES'],
            ][index],
          })),
        );
      });
  }

  setupTarifGroupCategory(): void {
    this.translate
      .get([
        'METER.CATEGORIES.TARIF_GROUP.LOW_VOLTAGE',
        'METER.CATEGORIES.TARIF_GROUP.HIGH_VOLTAGE',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        this.tarifGroupCategory.update((items) =>
          items.map((item, index) => ({
            ...item,
            name: [
              translation['METER.CATEGORIES.TARIF_GROUP.LOW_VOLTAGE'],
              translation['METER.CATEGORIES.TARIF_GROUP.HIGH_VOLTAGE'],
            ][index],
          })),
        );
      });
  }

  /** Where the picker finds this form's five address controls. */
  protected readonly addressSource = computed(() => ({
    group: this.metersForm,
    names: prefixedAddressNames('address'),
  }));
  protected readonly addressPick = new AddressPickStore();

  /**
   * Whether the five detailed address inputs are on screen.
   *
   * Same rule as the creation dialog, and it needs no special case here: the
   * block opens when the form already carries an address, and an existing meter
   * always has one. The register search still sits above it for correcting a
   * badly encoded address in one pick.
   */
  protected readonly addressDetailsOpen = signal(false);

  /** The manual escape hatch; see the creation dialog for why it must exist. */
  protected openAddressDetails(): void {
    this.addressDetailsOpen.set(true);
  }

  /** Open the block whenever the form already carries an address. */
  private syncAddressDetailsVisibility(): void {
    if (!isAddressEmpty(readAddressFields(this.addressSource()))) {
      this.addressDetailsOpen.set(true);
    }
  }

  /** A picked suggestion fills the five controls; the coordinate is kept aside. */
  protected onAddressPicked(event: AddressPicked): void {
    this.metersForm.patchValue({
      address_street: event.fields.street,
      address_number: event.fields.number,
      address_postcode: event.fields.postcode,
      address_city: event.fields.city,
    });
    this.addressPick.remember(event);
    this.addressDetailsOpen.set(true);
  }

  /** The address typed, whole, or undefined when the block is empty. */
  private typedAddress(formValue: MeterUpdateFormValue): CreateAddressDTO | undefined {
    if (!hasAddress(this.metersForm)) return undefined;
    // `geoFor` returns null once the user has edited away from what they picked,
    // so a stale rooftop coordinate can never reach the payload.
    return withPickedGeo(
      {
        street: formValue.address_street,
        number: formValue.address_number,
        postcode: formValue.address_postcode,
        city: formValue.address_city,
        supplement: formValue.address_supplement,
      },
      this.addressPick.geoFor(readAddressFields(this.addressSource())),
    );
  }

  onSubmit(): void {
    if (!this.metersForm.valid) {
      return;
    }

    const formValue = this.metersForm.getRawValue() as MeterUpdateFormValue;
    const phases = formValue.phasesNumber ? formValue.phasesNumber.id : null;
    const address = this.typedAddress(formValue);

    if (this.completing) {
      // Nothing filled: "Skip", the next form of the chain opens.
      if (!this.completionFilled()) {
        this.ref.close(COMPLETION_SKIPPED);
        return;
      }
      this.save(this.meterService.completeMeterData(this.completion()));
      return;
    }

    // Absent = unchanged, null = cleared: a blank field only travels when the meter held something.
    const updated_meter: UpdateMeterDTO = {
      EAN: formValue.EAN,
      address: address ?? (this.meter.address ? null : undefined),
      meter_number: updatedValue(textOrUndefined(formValue.meterNumber), this.meter.meter_number),
      phases_number:
        formValue.phasesNumber === this.initialPhases
          ? undefined
          : updatedValue(phases, this.meter.phases_number),
      reading_frequency: formValue.readingFrequency.id,
      tarif_group: formValue.tarifGroup.id,
    };
    this.save(this.meterService.updateMeter(updated_meter));
  }

  private save(request: Observable<ApiResponse<string>>): void {
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (response) => {
        if (response) {
          this.ref.close(true);
        } else {
          this.errorHandler.handleError(response);
        }
      },
      error: (error) => {
        this.errorHandler.handleError(extractApiErrorMessage(error));
      },
    });
  }
}
