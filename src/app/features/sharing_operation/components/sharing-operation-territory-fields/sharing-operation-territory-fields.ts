import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AutoComplete, AutoCompleteCompleteEvent } from 'primeng/autocomplete';
import { Select } from 'primeng/select';
import { MunicipalityService } from '../../../../shared/services/municipality.service';
import { MunicipalityPartialDTO } from '../../../../shared/dtos/municipality.dtos';
import {
  ProximityBasis,
  SharingOperationType,
} from '../../../../shared/types/sharing_operation.types';
import {
  allowsDistricts,
  DistrictsByMunicipality,
  needsProximityBasis,
  territoryIssue,
} from '../../../../shared/utils/sharing-operation-territory';

interface ProximityBasisOption {
  value: ProximityBasis;
  /** Translated: p-select uses the label as each option's aria-label. */
  label: string;
}

const PROXIMITY_BASIS_KEYS: Record<ProximityBasis, string> = {
  [ProximityBasis.HV_SUBSTATION]: 'SHARING_OPERATION.TERRITORY.BASIS.HV_SUBSTATION',
  [ProximityBasis.INSTALLATION_ACROSS_MUNICIPALITIES]:
    'SHARING_OPERATION.TERRITORY.BASIS.INSTALLATION_ACROSS_MUNICIPALITIES',
  [ProximityBasis.WIND_TURBINE_NEARBY]: 'SHARING_OPERATION.TERRITORY.BASIS.WIND_TURBINE_NEARBY',
};

const NO_DISTRICTS: readonly string[] = Object.freeze([]);

/**
 * The communes an operation covers, and what the type asks for around them: the
 * legal ground of a CER that covers several, and the neighbourhoods of a CER or
 * a CEC. Shared by the creation/edition dialog and the municipalities editor,
 * which both wrote their own commune search before.
 *
 * Bound to the parent's controls with `[formControl]` rather than
 * `formControlName`: a `formControlName` inside this view would look for a
 * `ControlContainer` at its own host and never find the parent's form. The parent
 * keeps the rule as a group validator (`territoryValidator`), so its submit is
 * blocked; this component only says why.
 */
@Component({
  selector: 'app-sharing-operation-territory-fields',
  standalone: true,
  imports: [ReactiveFormsModule, FormsModule, AutoComplete, Select, TranslatePipe],
  templateUrl: './sharing-operation-territory-fields.html',
})
export class SharingOperationTerritoryFields {
  private readonly municipalityService = inject(MunicipalityService);
  private readonly translate = inject(TranslateService);
  private readonly destroyRef = inject(DestroyRef);

  readonly municipalitiesControl = input.required<FormControl<MunicipalityPartialDTO[] | null>>();
  readonly proximityBasisControl = input.required<FormControl<ProximityBasis | null>>();
  readonly districtsControl = input.required<FormControl<DistrictsByMunicipality | null>>();
  /** Null while the creation dialog has no type chosen yet. */
  readonly type = input<SharingOperationType | null>(null);
  /** `block` of the repo's `block__element--modifier` test ids: the guides and e2e target them. */
  readonly testIdPrefix = input.required<string>();
  readonly inputId = input('municipalities');

  readonly municipalitySuggestions = signal<MunicipalityPartialDTO[]>([]);
  readonly selected = signal<MunicipalityPartialDTO[]>([]);
  private readonly basis = signal<ProximityBasis | null>(null);
  private readonly districts = signal<DistrictsByMunicipality>({});

  readonly issue = computed(() =>
    territoryIssue(this.type(), this.selected().length, this.basis()),
  );
  readonly showProximityBasis = computed(() =>
    needsProximityBasis(this.type(), this.selected().length),
  );
  readonly showDistricts = computed(
    () => allowsDistricts(this.type()) && this.selected().length > 0,
  );
  readonly hintKey = computed(() => {
    switch (this.type()) {
      case SharingOperationType.LOCAL:
        return 'SHARING_OPERATION.TERRITORY.HINT_LOCAL';
      case SharingOperationType.CER:
        return 'SHARING_OPERATION.TERRITORY.HINT_CER';
      case SharingOperationType.CEC:
        return 'SHARING_OPERATION.TERRITORY.HINT_CEC';
      default:
        return null;
    }
  });
  readonly labelKey = computed(() =>
    this.type() === SharingOperationType.LOCAL
      ? 'SHARING_OPERATION.TERRITORY.MUNICIPALITY_LABEL_LOCAL'
      : 'SHARING_OPERATION.ADD.MUNICIPALITIES_LABEL',
  );

  readonly proximityBasisOptions = signal<ProximityBasisOption[]>([]);

  constructor() {
    this.translate
      .stream(Object.values(PROXIMITY_BASIS_KEYS))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((labels: Record<string, string>) => {
        this.proximityBasisOptions.set(
          (Object.keys(PROXIMITY_BASIS_KEYS) as unknown as ProximityBasis[]).map((key) => ({
            value: Number(key) as ProximityBasis,
            label: labels[PROXIMITY_BASIS_KEYS[key]],
          })),
        );
      });

    // The controls are the source of truth; these signals only follow them, so the
    // template's computed state reacts to a patchValue from the parent as well.
    effect((onCleanup) => {
      const control = this.municipalitiesControl();
      this.selected.set(control.value ?? []);
      const sub = control.valueChanges.subscribe((value) => this.selected.set(value ?? []));
      onCleanup(() => sub.unsubscribe());
    });
    effect((onCleanup) => {
      const control = this.proximityBasisControl();
      this.basis.set(control.value);
      const sub = control.valueChanges.subscribe((value) => this.basis.set(value));
      onCleanup(() => sub.unsubscribe());
    });
    effect((onCleanup) => {
      const control = this.districtsControl();
      this.districts.set(control.value ?? {});
      const sub = control.valueChanges.subscribe((value) => this.districts.set(value ?? {}));
      onCleanup(() => sub.unsubscribe());
    });
  }

  searchMunicipalities(event: AutoCompleteCompleteEvent): void {
    const term = (event.query ?? '').trim();
    this.municipalityService
      .searchMunicipalities({ page: 1, limit: 20, name: term || undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const items = (response?.data as MunicipalityPartialDTO[]) ?? [];
          // Hide already-selected entries from the suggestion list
          const selectedCodes = new Set(this.selected().map((m) => m.nis_code));
          this.municipalitySuggestions.set(items.filter((m) => !selectedCodes.has(m.nis_code)));
        },
        error: () => {
          this.municipalitySuggestions.set([]);
        },
      });
  }

  municipalityLabel(m: MunicipalityPartialDTO): string {
    const codes =
      m.postal_codes && m.postal_codes.length > 0 ? ` (${m.postal_codes.join(', ')})` : '';
    return `${m.fr_name}${codes}`;
  }

  /**
   * One array per covered commune, kept until the communes or the neighbourhoods
   * change. ngModel compares its input by reference: a fresh `[]` on every change
   * detection made it write the value back and ask for another pass, endlessly
   * (NG0103), as soon as a CER or a CEC had a commune without neighbourhoods.
   */
  private readonly districtsByMunicipality = computed(() => {
    const stored = this.districts();
    return new Map(this.selected().map((m) => [m.nis_code, stored[m.nis_code] ?? []]));
  });

  districtsFor(nisCode: number): readonly string[] {
    return this.districtsByMunicipality().get(nisCode) ?? NO_DISTRICTS;
  }

  setDistricts(nisCode: number, names: string[] | null): void {
    const control = this.districtsControl();
    control.setValue({ ...(control.value ?? {}), [nisCode]: names ?? [] });
    control.markAsDirty();
  }
}
