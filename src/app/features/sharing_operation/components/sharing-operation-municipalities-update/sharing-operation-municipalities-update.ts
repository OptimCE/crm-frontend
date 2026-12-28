import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { Button } from 'primeng/button';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { SharingOperationService } from '../../../../shared/services/sharing_operation.service';
import { MunicipalityPartialDTO } from '../../../../shared/dtos/municipality.dtos';
import { SharingOperationMunicipalityDTO } from '../../../../shared/dtos/sharing_operation.dtos';
import {
  ProximityBasis,
  SharingOperationType,
} from '../../../../shared/types/sharing_operation.types';
import { SharingOperationTerritoryFields } from '../sharing-operation-territory-fields/sharing-operation-territory-fields';
import {
  DistrictsByMunicipality,
  districtsPayload,
  needsProximityBasis,
  territoryValidator,
} from '../../../../shared/utils/sharing-operation-territory';

interface SharingOperationMunicipalitiesUpdateData {
  id: number;
  /** Fixed here: the type is changed in the operation's main edit dialog. */
  type: SharingOperationType;
  municipalities: SharingOperationMunicipalityDTO[];
  proximity_basis: ProximityBasis | null;
}

@Component({
  selector: 'app-sharing-operation-municipalities-update',
  standalone: true,
  imports: [ReactiveFormsModule, Button, TranslatePipe, SharingOperationTerritoryFields],
  templateUrl: './sharing-operation-municipalities-update.html',
  styleUrl: './sharing-operation-municipalities-update.css',
  providers: [ErrorMessageHandler],
})
export class SharingOperationMunicipalitiesUpdate implements OnInit {
  private sharingOpService = inject(SharingOperationService);
  private config = inject(DynamicDialogConfig);
  private ref = inject(DynamicDialogRef);
  private errorHandler = inject(ErrorMessageHandler);
  private destroyRef = inject(DestroyRef);

  form!: FormGroup;
  readonly submitting = signal<boolean>(false);

  protected readonly data = this.config.data as SharingOperationMunicipalitiesUpdateData;
  readonly type = this.data?.type ?? null;
  private readonly initialNisSet = new Set(
    (this.data?.municipalities ?? []).map((m) => m.nis_code),
  );
  private readonly initialDistricts: DistrictsByMunicipality = Object.fromEntries(
    (this.data?.municipalities ?? []).map((m) => [m.nis_code, m.districts ?? []]),
  );

  private readonly municipalitiesValue = signal<MunicipalityPartialDTO[]>(
    this.data?.municipalities ?? [],
  );
  /** Neighbourhoods and the proximity basis are edits too, not only the communes. */
  private readonly otherFieldsChanged = signal<boolean>(false);

  readonly selectedCount = computed(() => this.municipalitiesValue().length);
  readonly isDirty = computed(() => {
    if (this.otherFieldsChanged()) return true;
    const current = this.municipalitiesValue();
    if (current.length !== this.initialNisSet.size) return true;
    return current.some((m) => !this.initialNisSet.has(m.nis_code));
  });

  ngOnInit(): void {
    this.form = new FormGroup(
      {
        municipalities: new FormControl<MunicipalityPartialDTO[]>(this.data?.municipalities ?? []),
        proximity_basis: new FormControl<ProximityBasis | null>(this.data?.proximity_basis ?? null),
        districts: new FormControl<DistrictsByMunicipality>({ ...this.initialDistricts }),
      },
      { validators: territoryValidator(() => this.type) },
    );
    this.municipalitiesControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value: MunicipalityPartialDTO[] | null) => {
        this.municipalitiesValue.set(value ?? []);
      });
    this.proximityBasisControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.otherFieldsChanged.set(true));
    this.districtsControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.otherFieldsChanged.set(true));
  }

  get municipalitiesControl(): FormControl<MunicipalityPartialDTO[] | null> {
    return this.form.get('municipalities') as FormControl<MunicipalityPartialDTO[] | null>;
  }

  get proximityBasisControl(): FormControl<ProximityBasis | null> {
    return this.form.get('proximity_basis') as FormControl<ProximityBasis | null>;
  }

  get districtsControl(): FormControl<DistrictsByMunicipality | null> {
    return this.form.get('districts') as FormControl<DistrictsByMunicipality | null>;
  }

  onCancel(): void {
    this.ref.close(false);
  }

  onSubmitForm(): void {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const selected = this.municipalitiesControl.value ?? [];
    this.submitting.set(true);
    this.sharingOpService
      .updateMunicipalities({
        id_sharing: this.data.id,
        municipality_nis_codes: selected.map((m) => m.nis_code),
        proximity_basis: needsProximityBasis(this.type, selected.length)
          ? this.proximityBasisControl.value
          : null,
        municipality_districts: districtsPayload(
          selected,
          this.districtsControl.value ?? {},
          this.type,
        ),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.submitting.set(false);
          if (response) {
            this.ref.close(true);
          } else {
            this.errorHandler.handleError(response);
          }
        },
        error: (error) => {
          this.submitting.set(false);
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });
  }
}
