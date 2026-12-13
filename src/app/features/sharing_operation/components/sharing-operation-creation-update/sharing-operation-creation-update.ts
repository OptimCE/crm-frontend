import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ErrorHandlerComponent } from '../../../../shared/components/error.handler/error.handler.component';
import { Button } from 'primeng/button';
import { RadioButtonModule } from 'primeng/radiobutton';
import { InputTextModule } from 'primeng/inputtext';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { SharingOperationService } from '../../../../shared/services/sharing_operation.service';
import { MunicipalityService } from '../../../../shared/services/municipality.service';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import {
  ProximityBasis,
  SharingOperationType,
} from '../../../../shared/types/sharing_operation.types';
import {
  CreateSharingOperationDTO,
  SharingOperationDTO,
  UpdateSharingOperationDTO,
} from '../../../../shared/dtos/sharing_operation.dtos';
import { MunicipalityPartialDTO } from '../../../../shared/dtos/municipality.dtos';
import { CreateAddressDTO } from '../../../../shared/dtos/address.dtos';
import { SharingOperationTerritoryFields } from '../sharing-operation-territory-fields/sharing-operation-territory-fields';
import {
  allowsBuildingAddress,
  DistrictsByMunicipality,
  districtsPayload,
  needsProximityBasis,
  territoryValidator,
} from '../../../../shared/utils/sharing-operation-territory';
import {
  AddressAutocomplete,
  AddressPicked,
} from '../../../../shared/components/address-autocomplete/address-autocomplete';
import {
  AddressPickStore,
  withPickedGeo,
} from '../../../../shared/components/address-autocomplete/address-pick-store';
import {
  isAddressComplete,
  nestedAddressNames,
  readAddressFields,
} from '../../../../shared/components/address-autocomplete/address-field-source';

interface SharingOperationCategory {
  key: SharingOperationType;
  value: string;
}

interface BuildingAddressFormValue {
  street: string;
  number: string;
  supplement: string;
  postcode: string;
  city: string;
}

interface SharingOperationFormValue {
  name: string;
  type: SharingOperationType;
  municipalities: MunicipalityPartialDTO[];
  proximity_basis: ProximityBasis | null;
  districts: DistrictsByMunicipality;
  building_address: BuildingAddressFormValue;
}

interface SharingOperationCreationUpdateData {
  operation?: SharingOperationDTO;
}

const BUILDING_ADDRESS_REQUIRED: (keyof BuildingAddressFormValue)[] = [
  'street',
  'number',
  'postcode',
  'city',
];

/**
 * The building's address is optional, but all or nothing: a street without a
 * number would be stored as an address that matches no meter.
 */
function partialBuildingAddressValidator(group: AbstractControl): ValidationErrors | null {
  const value = group.value as Partial<BuildingAddressFormValue> | null;
  if (!value) return null;
  const filled = BUILDING_ADDRESS_REQUIRED.filter((key) => (value[key] ?? '').trim() !== '');
  if (filled.length === 0 || filled.length === BUILDING_ADDRESS_REQUIRED.length) return null;
  return { partialAddress: true };
}

@Component({
  selector: 'app-sharing-operation-creation-update',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    InputTextModule,
    RadioButtonModule,
    Button,
    ErrorHandlerComponent,
    TranslatePipe,
    SharingOperationTerritoryFields,
    AddressAutocomplete,
  ],
  templateUrl: './sharing-operation-creation-update.html',
  styleUrl: './sharing-operation-creation-update.css',
  providers: [ErrorMessageHandler],
})
export class SharingOperationCreationUpdate implements OnInit {
  private sharingOpService = inject(SharingOperationService);
  private municipalityService = inject(MunicipalityService);
  private config = inject(DynamicDialogConfig, { optional: true });
  private ref = inject(DynamicDialogRef);
  private translate = inject(TranslateService);
  private errorHandler = inject(ErrorMessageHandler);
  private destroyRef = inject(DestroyRef);
  formAddSharingOp!: FormGroup;
  readonly categories = signal<SharingOperationCategory[]>([]);
  /** The type chosen in the form, for the territory fields and the building block. */
  readonly selectedType = signal<SharingOperationType | null>(null);
  readonly showBuildingAddress = computed(() => allowsBuildingAddress(this.selectedType()));

  readonly existingOperation = signal<SharingOperationDTO | undefined>(
    (this.config?.data as SharingOperationCreationUpdateData | undefined)?.operation,
  );
  readonly isUpdateMode = computed(() => this.existingOperation() !== undefined);
  readonly submitLabelKey = computed(() =>
    this.isUpdateMode()
      ? 'SHARING_OPERATION.EDIT.UPDATE_BUTTON_LABEL'
      : 'SHARING_OPERATION.ADD.ADD_BUTTON_LABEL',
  );

  protected readonly addressPick = new AddressPickStore();
  protected readonly addressSource = computed(() => ({
    group: this.formAddSharingOp,
    names: nestedAddressNames('building_address'),
  }));

  ngOnInit(): void {
    const op = this.existingOperation();
    const building = op?.building_address;
    this.formAddSharingOp = new FormGroup(
      {
        name: new FormControl<string | null>(op?.name ?? null, Validators.required),
        type: new FormControl<SharingOperationType | null>(op?.type ?? null, Validators.required),
        municipalities: new FormControl<MunicipalityPartialDTO[]>(op?.municipalities ?? []),
        proximity_basis: new FormControl<ProximityBasis | null>(op?.proximity_basis ?? null),
        districts: new FormControl<DistrictsByMunicipality>(
          Object.fromEntries(
            (op?.municipalities ?? []).map((m) => [m.nis_code, m.districts ?? []]),
          ),
        ),
        building_address: new FormGroup(
          {
            street: new FormControl<string>(building?.street ?? '', { nonNullable: true }),
            number: new FormControl<string>(building?.number ?? '', { nonNullable: true }),
            supplement: new FormControl<string>(building?.supplement ?? '', { nonNullable: true }),
            postcode: new FormControl<string>(building?.postcode ?? '', { nonNullable: true }),
            city: new FormControl<string>(building?.city ?? '', { nonNullable: true }),
          },
          { validators: partialBuildingAddressValidator },
        ),
      },
      {
        validators: territoryValidator(
          (group) => (group.get('type')?.value ?? null) as SharingOperationType | null,
        ),
      },
    );
    this.selectedType.set(op?.type ?? null);
    this.typeControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((type) => this.selectedType.set(type));
    this.setupTranslationCategory();
  }

  get typeControl(): FormControl<SharingOperationType | null> {
    return this.formAddSharingOp.get('type') as FormControl<SharingOperationType | null>;
  }

  get municipalitiesControl(): FormControl<MunicipalityPartialDTO[] | null> {
    return this.formAddSharingOp.get('municipalities') as FormControl<
      MunicipalityPartialDTO[] | null
    >;
  }

  get proximityBasisControl(): FormControl<ProximityBasis | null> {
    return this.formAddSharingOp.get('proximity_basis') as FormControl<ProximityBasis | null>;
  }

  get districtsControl(): FormControl<DistrictsByMunicipality | null> {
    return this.formAddSharingOp.get('districts') as FormControl<DistrictsByMunicipality | null>;
  }

  /**
   * Probe only a complete address: an empty building block is legitimate. A
   * method, not a `computed`: the form is not a signal, so a computed would
   * keep its first answer.
   */
  protected probeAddress(): boolean {
    return isAddressComplete(readAddressFields(this.addressSource()));
  }

  hasPartialAddressError(): boolean {
    const group = this.formAddSharingOp.get('building_address');
    return !!group && (group.touched || group.dirty) && !!group.errors?.['partialAddress'];
  }

  setupTranslationCategory(): void {
    this.setupECCategory();
  }

  setupECCategory(): void {
    this.translate
      .get([
        'SHARING_OPERATION.TYPE.INSIDE_BUILDING',
        'SHARING_OPERATION.TYPE.CER',
        'SHARING_OPERATION.TYPE.CEC',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        this.categories.set([
          {
            key: SharingOperationType.LOCAL,
            value: translation['SHARING_OPERATION.TYPE.INSIDE_BUILDING'],
          },
          { key: SharingOperationType.CER, value: translation['SHARING_OPERATION.TYPE.CER'] },
          { key: SharingOperationType.CEC, value: translation['SHARING_OPERATION.TYPE.CEC'] },
        ]);
      });
  }

  /**
   * A picked building also says which commune it is in: the register gives its
   * NIS code, which replaces the selection (a building covers one commune).
   */
  onAddressPicked(event: AddressPicked): void {
    this.formAddSharingOp.patchValue({
      building_address: {
        street: event.fields.street,
        number: event.fields.number,
        postcode: event.fields.postcode,
        city: event.fields.city,
      },
    });
    this.formAddSharingOp.get('building_address')?.markAsDirty();
    this.addressPick.remember(event);

    const nisCode = event.suggestion.nis_code;
    if (nisCode === undefined || !event.fields.postcode) return;
    if (this.municipalitiesControl.value?.some((m) => m.nis_code === nisCode)) return;
    this.municipalityService
      .searchMunicipalities({ page: 1, limit: 20, postal_code: event.fields.postcode })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const match = ((response?.data as MunicipalityPartialDTO[]) ?? []).find(
            (m) => m.nis_code === nisCode,
          );
          if (match) {
            this.municipalitiesControl.setValue([match]);
          }
        },
        // The commune is a convenience; the manager can still pick it by hand.
        error: () => undefined,
      });
  }

  /**
   * The building to send: the address when complete, `null` to clear one that
   * was stored, omitted otherwise (and always for another type, which the API
   * clears itself).
   */
  private buildingAddressPayload(
    formValue: SharingOperationFormValue,
  ): CreateAddressDTO | null | undefined {
    if (!allowsBuildingAddress(formValue.type)) return undefined;
    const a = formValue.building_address;
    if (BUILDING_ADDRESS_REQUIRED.every((key) => a[key].trim() !== '')) {
      return withPickedGeo(
        {
          street: a.street.trim(),
          number: a.number.trim(),
          postcode: a.postcode.trim(),
          city: a.city.trim(),
          supplement: a.supplement.trim() || undefined,
        },
        this.addressPick.geoFor(readAddressFields(this.addressSource())),
      );
    }
    return this.existingOperation()?.building_address ? null : undefined;
  }

  onSubmitForm(): void {
    if (this.formAddSharingOp.invalid) {
      this.formAddSharingOp.markAllAsTouched();
      return;
    }
    const formValue = this.formAddSharingOp.getRawValue() as SharingOperationFormValue;
    const municipalities = formValue.municipalities ?? [];
    const territory = {
      municipality_nis_codes: municipalities.map((m) => m.nis_code),
      proximity_basis: needsProximityBasis(formValue.type, municipalities.length)
        ? formValue.proximity_basis
        : null,
      municipality_districts: districtsPayload(
        municipalities,
        formValue.districts ?? {},
        formValue.type,
      ),
    };
    const building_address = this.buildingAddressPayload(formValue);

    const op = this.existingOperation();
    const request$ = op
      ? this.sharingOpService.updateSharingOperation(op.id, {
          name: formValue.name,
          type: formValue.type,
          ...territory,
          ...(building_address !== undefined ? { building_address } : {}),
        } as UpdateSharingOperationDTO)
      : this.sharingOpService.createSharingOperation({
          name: formValue.name,
          type: formValue.type,
          ...territory,
          ...(building_address !== undefined ? { building_address } : {}),
        } as CreateSharingOperationDTO);

    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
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
