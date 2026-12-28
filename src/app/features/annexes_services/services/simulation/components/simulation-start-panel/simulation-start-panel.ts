import {
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Button } from 'primeng/button';
import { InputText } from 'primeng/inputtext';
import { DatePicker } from 'primeng/datepicker';
import { RadioButton } from 'primeng/radiobutton';
import { Select } from 'primeng/select';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  Observable,
  of,
  startWith,
  switchMap,
} from 'rxjs';

import { ApiResponse } from '../../../../../../core/dtos/api.response';
import { extractApiErrorMessage } from '../../../../../../shared/utils/api-error.utils';
import { VALIDATION_TYPE } from '../../../../../../core/dtos/notification';
import { ErrorHandlerComponent } from '../../../../../../shared/components/error.handler/error.handler.component';
import { FormErrorSummaryComponent } from '../../../../../../shared/components/summary-error.handler/summary-error.handler.component';
import { KeyConformity } from '../../../../../../shared/components/key-conformity/key-conformity';
import { KeyConformityBadge } from '../../../../../../shared/components/key-conformity/key-conformity-badge';
import { KeyConformityDTO, KeyPartialDTO } from '../../../../../../shared/dtos/key.dtos';
import {
  CreateSimulationPayload,
  CreateSimulationResponse,
} from '../../../../../../shared/dtos/simulation.dtos';
import { InputSourceChoice } from '../../../../../../shared/dtos/crm_data_source.dtos';
import { SharingOperationPartialDTO } from '../../../../../../shared/dtos/sharing_operation.dtos';
import { SharingOperationService } from '../../../../../../shared/services/sharing_operation.service';
import {
  CrmDataPreview,
  CrmPreviewView,
} from '../../../../../../shared/components/crm-data-preview/crm-data-preview';
import { toLocalDateString } from '../../../../../../shared/utils/date.utils';
import { KeyService } from '../../../../../../shared/services/key.service';
import { SimulationService } from '../../../../../../shared/services/simulation.service';
import { ErrorMessageHandler } from '../../../../../../shared/services-ui/error.message.handler';
import { SnackbarNotification } from '../../../../../../shared/services-ui/snackbar.notifcation.service';
import { ErrorSummaryAdded } from '../../../../../../shared/types/error.types';
import {
  ConsumptionFileSelection,
  ConsumptionFileSource,
} from '../../../../components/consumption-file-source/consumption-file-source';

// Allocation keys rarely number in the hundreds per community; load a generous
// page and rely on the picker's filter rather than paging the dropdown.
const KEYS_PAGE_SIZE = 200;

// Give the manager time to finish picking a date before we ask the backend what
// is in it. Long enough that clicking through a datepicker fires one request,
// short enough that the answer feels immediate.
const PREVIEW_DEBOUNCE_MS = 350;

/** Operations are few per community; one page covers every realistic case. */
const OPERATION_PAGE_SIZE = 200;

interface KeyOption {
  label: string;
  value: number;
  description: string;
  conformity?: KeyConformityDTO;
}

interface SharingOperationOption {
  label: string;
  value: number;
}

/** What the CRM source needs before a preview can be requested. */
interface CrmSelection {
  idSharingOperation: number;
  periodStart: string;
  periodEnd: string;
}

@Component({
  selector: 'app-simulation-start-panel',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    TranslatePipe,
    Button,
    DatePicker,
    InputText,
    RadioButton,
    Select,
    ErrorHandlerComponent,
    FormErrorSummaryComponent,
    ConsumptionFileSource,
    CrmDataPreview,
    KeyConformity,
    KeyConformityBadge,
  ],
  templateUrl: './simulation-start-panel.html',
  styleUrl: './simulation-start-panel.css',
})
export class SimulationStartPanel implements OnInit {
  private readonly simulationService = inject(SimulationService);
  private readonly keyService = inject(KeyService);
  private readonly sharingOperations = inject(SharingOperationService);
  private readonly translate = inject(TranslateService);
  private readonly snackbar = inject(SnackbarNotification);
  private readonly errorHandler = inject(ErrorMessageHandler);
  private readonly destroyRef = inject(DestroyRef);

  /** Emitted after a run is successfully queued, so the hub can refresh. */
  readonly launched = output<void>();

  // ----- allocation keys (picker) ----------------------------------------
  readonly keys = signal<KeyPartialDTO[]>([]);
  readonly keysLoading = signal<boolean>(true);
  readonly keysError = signal<boolean>(false);

  readonly keyOptions = computed<KeyOption[]>(() =>
    this.keys().map((key) => ({
      label: key.name,
      value: key.id,
      description: key.description,
      conformity: key.conformity,
    })),
  );

  // ----- form ------------------------------------------------------------
  readonly form = new FormGroup({
    idKey: new FormControl<number | null>(null, Validators.required),
    simulationName: new FormControl<string>('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(1)],
    }),
    // Set once the file is read AND its columns are matched with the key.
    file: new FormControl<ConsumptionFileSelection | null>(null, Validators.required),

    // ----- input source ---------------------------------------------------
    // 'file' keeps the historical behaviour and stays the default. Switching to
    // 'crm' moves the required-ness from the file onto the operation
    // and period, via applySourceValidators() — leaving a hidden control
    // required is the classic way to end up with a submit button that silently
    // does nothing.
    inputSource: new FormControl<InputSourceChoice>('file', { nonNullable: true }),
    idSharingOperation: new FormControl<number | null>(null),
    periodStart: new FormControl<Date | null>(null),
    periodEnd: new FormControl<Date | null>(null),
  });

  readonly submitting = signal<boolean>(false);

  // ----- file source -----------------------------------------------------
  private readonly fileSource = viewChild(ConsumptionFileSource);
  private readonly fileSelection = signal<ConsumptionFileSelection | null>(null);
  readonly hasFiles = signal<boolean>(false);

  private readonly selectedKey = signal<number | null>(null);

  /** Whether the selected key is standard. Null when none is, or the backend does not say. */
  readonly keyConformity = computed(
    () => this.keys().find(({ id }) => id === this.selectedKey())?.conformity ?? null,
  );

  /** An invalid key has no meaningful result. A non-standard one does. */
  readonly keyInvalid = computed(() => this.keyConformity()?.status === 'INVALID');

  /** The names in the key, to match with the file's columns; null before they are known. */
  readonly participants = signal<string[] | null>(null);

  /** Files are there, but unread, refused, or with columns still to match. */
  readonly filePending = computed(() => this.hasFiles() && !this.fileSelection());

  // ----- CRM data source -------------------------------------------------
  readonly inputSource = signal<InputSourceChoice>('file');
  readonly operations = signal<SharingOperationPartialDTO[]>([]);
  readonly operationsLoading = signal<boolean>(false);
  readonly crmPreview = signal<CrmPreviewView | null>(null);
  readonly crmPreviewLoading = signal<boolean>(false);
  readonly crmPreviewFailed = signal<boolean>(false);

  readonly operationOptions = computed<SharingOperationOption[]>(() =>
    this.operations().map((o) => ({ label: o.name, value: o.id })),
  );

  readonly usingCrmSource = computed(() => this.inputSource() === 'crm');

  /**
   * The submit gate for the CRM source. Unmatched participants are the common
   * reason this stays false: the key names something that is not a meter EAN,
   * and the panel lists exactly which ones.
   */
  readonly crmReady = computed(() => this.crmPreview()?.ok === true);

  constructor() {
    // Re-run the pre-flight whenever the key, operation or period changes. The
    // key matters here as much as the period: it is what the meters are matched
    // against. distinctUntilChanged before the debounce keeps unrelated edits
    // (the run name) from firing a request at all.
    this.form.valueChanges
      .pipe(
        map(() => {
          const selection = this.crmSelection();
          return selection ? { ...selection, idKey: this.form.controls.idKey.value } : null;
        }),
        distinctUntilChanged(
          (previous, current) => JSON.stringify(previous) === JSON.stringify(current),
        ),
        debounceTime(PREVIEW_DEBOUNCE_MS),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.requestPreview());

    this.form.controls.idKey.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((idKey) => this.selectedKey.set(idKey));
    // Only a file is matched with the key. Waiting, rather than clearing, while the
    // CRM source is shown keeps the matching for when the manager comes back.
    toObservable(computed(() => ({ idKey: this.selectedKey(), waiting: this.usingCrmSource() })))
      .pipe(
        filter(({ waiting }) => !waiting),
        map(({ idKey }) => idKey),
        distinctUntilChanged(),
        switchMap((idKey) => this.participantsOf(idKey)),
        takeUntilDestroyed(),
      )
      .subscribe((participants) => this.participants.set(participants));
  }

  // Friendly field names for the error summary (i18n keys are translated by the component).
  readonly summaryLabels: Record<string, string> = {
    idKey: 'SIMULATION_HUB.KEY_LABEL',
    simulationName: 'SIMULATION_HUB.SIMULATION_NAME_LABEL',
    file: 'CONSUMPTION_FILE.LABEL',
    idSharingOperation: 'CRM_DATA_SOURCE.OPERATION_LABEL',
    periodStart: 'CRM_DATA_SOURCE.PERIOD_START_LABEL',
    periodEnd: 'CRM_DATA_SOURCE.PERIOD_END_LABEL',
  };

  // Named messages for the summary so each missing field is identifiable.
  readonly summaryErrors: ErrorSummaryAdded = {
    required: (_params, controlName, displayName) =>
      this.translate.instant('FORM_ERROR.FIELD_REQUIRED', {
        controlName: displayName ?? controlName,
      }) as string,
    minlength: (params, controlName, displayName) =>
      this.translate.instant('FORM_ERROR.FIELD_MIN_LENGTH', {
        controlName: displayName ?? controlName,
        requiredLength: params['requiredLength'],
        actualLength: params['actualLength'],
      }) as string,
  };

  ngOnInit(): void {
    this.loadKeys();
    this.applyDefaultPeriod();
  }

  // ====== CRM data source =================================================

  /**
   * Default to the last complete month.
   *
   * The overwhelmingly common request is "last month", and the DSO feed for the
   * current month is partial by definition, so pre-filling it would put every
   * manager one click away from an amber gap warning.
   */
  private applyDefaultPeriod(): void {
    const now = new Date();
    const firstOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastMonthEnd = new Date(firstOfThisMonth.getTime() - 86_400_000);
    const lastMonthStart = new Date(lastMonthEnd.getFullYear(), lastMonthEnd.getMonth(), 1);
    this.form.controls.periodStart.setValue(lastMonthStart, { emitEvent: false });
    this.form.controls.periodEnd.setValue(lastMonthEnd, { emitEvent: false });
  }

  onSourceChange(source: InputSourceChoice): void {
    this.inputSource.set(source);
    // The radio also writes this control through `formControlName`, but the signal
    // alone is not enough: `crmSelection()` and `submit()` read the control, so a
    // programmatic call here would leave the visible panel and the submitted
    // branch disagreeing. Keep this handler the single writer of the choice.
    this.form.controls.inputSource.setValue(source, { emitEvent: false });
    this.applySourceValidators(source);
    if (source === 'crm') {
      if (!this.operations().length) this.loadOperations();
      this.requestPreview();
    } else {
      this.crmPreview.set(null);
      this.crmPreviewFailed.set(false);
    }
  }

  /**
   * Move required-ness between the two source shapes.
   *
   * Both directions matter: a leftover `required` on the hidden `file` control
   * blocks submit with no visible error, and a leftover one on `periodStart`
   * would do the same after switching back.
   */
  private applySourceValidators(source: InputSourceChoice): void {
    const { file, idSharingOperation, periodStart, periodEnd } = this.form.controls;

    if (source === 'crm') {
      file.clearValidators();
      idSharingOperation.setValidators(Validators.required);
      periodStart.setValidators(Validators.required);
      periodEnd.setValidators(Validators.required);
    } else {
      file.setValidators(Validators.required);
      idSharingOperation.clearValidators();
      periodStart.clearValidators();
      periodEnd.clearValidators();
    }

    for (const control of [file, idSharingOperation, periodStart, periodEnd]) {
      control.updateValueAndValidity({ emitEvent: false });
    }
  }

  private loadOperations(): void {
    this.operationsLoading.set(true);
    this.sharingOperations
      .getSharingOperationList({ page: 1, limit: OPERATION_PAGE_SIZE, sort_name: 'ASC' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const list = Array.isArray(response.data) ? response.data : [];
          this.operations.set(list);
          this.operationsLoading.set(false);
          // One operation is the common case; choosing it for the manager
          // removes a decision that has only one possible answer.
          if (list.length === 1 && !this.form.controls.idSharingOperation.value) {
            this.form.controls.idSharingOperation.setValue(list[0].id);
          }
        },
        error: (error: unknown) => {
          this.operationsLoading.set(false);
          this.handleApiError(error);
        },
      });
  }

  /** The selection, or null while it is still incomplete. */
  private crmSelection(): CrmSelection | null {
    if (this.form.controls.inputSource.value !== 'crm') return null;
    const id = this.form.controls.idSharingOperation.value;
    const start = this.form.controls.periodStart.value;
    const end = this.form.controls.periodEnd.value;
    if (!id || !start || !end) return null;
    // toLocalDateString, not toISOString: the picker hands back local midnight
    // and UTC conversion would shift the day for anyone east of Greenwich.
    return {
      idSharingOperation: id,
      periodStart: toLocalDateString(start),
      periodEnd: toLocalDateString(end),
    };
  }

  private requestPreview(): void {
    const selection = this.crmSelection();
    const idKey = this.form.controls.idKey.value;
    // The key is part of the question, not just the period: the preview reports
    // whether *this key's* participants match the meters.
    if (!selection || !idKey) {
      this.crmPreview.set(null);
      this.crmPreviewFailed.set(false);
      return;
    }
    if (selection.periodStart > selection.periodEnd) {
      // Answered locally so the manager is not made to wait on a round trip for
      // something the form can see.
      this.crmPreview.set(null);
      this.crmPreviewFailed.set(false);
      return;
    }

    this.crmPreviewLoading.set(true);
    this.crmPreviewFailed.set(false);
    this.simulationService
      .previewCrmData(idKey, {
        id_sharing_operation: selection.idSharingOperation,
        period_start: selection.periodStart,
        period_end: selection.periodEnd,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.crmPreviewLoading.set(false);
          const data = response.data;
          if (!data || typeof data === 'string') {
            this.crmPreviewFailed.set(true);
            this.crmPreview.set(null);
            return;
          }
          this.crmPreview.set({
            ok: data.can_simulate,
            meterCount: data.meter_count,
            readingCount: data.reading_count,
            firstTimestamp: data.first_timestamp,
            lastTimestamp: data.last_timestamp,
            totalConsumptionKwh: data.total_consumption_kwh,
            totalInjectionKwh: data.total_injection_kwh,
            incompleteMeters: data.incomplete_meters,
            blockers: data.blockers,
            matchedParticipants: data.matched_participants,
            unmatchedParticipants: data.unmatched_participants,
          });
        },
        error: () => {
          // Deliberately not routed through handleApiError: a failed pre-flight
          // is shown inside the panel, not as a toast the manager must dismiss.
          this.crmPreviewLoading.set(false);
          this.crmPreviewFailed.set(true);
          this.crmPreview.set(null);
        },
      });
  }

  private loadKeys(): void {
    this.keysLoading.set(true);
    this.keysError.set(false);
    this.keyService
      .getKeysList({ page: 1, limit: KEYS_PAGE_SIZE, sort_name: 'ASC' })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          const data = Array.isArray(response.data) ? response.data : [];
          this.keys.set(data);
          this.keysLoading.set(false);
        },
        error: (error: unknown) => {
          this.keysLoading.set(false);
          this.keysError.set(true);
          this.handleApiError(error);
        },
      });
  }

  // ----- file source -----------------------------------------------------

  /** The names in a key: they are what the file's columns are matched with. */
  private participantsOf(idKey: number | null): Observable<string[] | null> {
    if (idKey === null) return of(null);
    return this.keyService.getKey(idKey).pipe(
      map(({ data }): string[] | null => {
        if (typeof data === 'string') return null;
        const names = data.iterations.flatMap(({ consumers }) => consumers.map((c) => c.name));
        return [...new Set(names)];
      }),
      catchError((error: unknown) => {
        this.handleApiError(error);
        return of(null);
      }),
      // Never match a file with the names of the key selected before.
      startWith<string[] | null>(null),
    );
  }

  onFileSelection(selection: ConsumptionFileSelection | null): void {
    this.fileSelection.set(selection);
    // Silent when nothing is usable: the file source says why, and the summary
    // of a form just launched must not ask for a file again.
    this.form.controls.file.setValue(selection, { emitEvent: selection !== null });
  }

  // ----- submit ----------------------------------------------------------

  submit(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.keyInvalid()) return;

    const raw = this.form.getRawValue();

    if (raw.inputSource === 'crm') {
      const selection = this.crmSelection();
      // Belt and braces: the button is already disabled while the pre-flight is
      // not green, and the backend re-runs the same checks server-side.
      if (!selection || !this.crmReady()) return;
      this.startRun(
        this.simulationService.startSimulationFromCrm({
          name: raw.simulationName,
          idKey: raw.idKey as number,
          idSharingOperation: selection.idSharingOperation,
          periodStart: selection.periodStart,
          periodEnd: selection.periodEnd,
        }),
      );
      return;
    }

    const { file, mapping } = raw.file as ConsumptionFileSelection;
    const payload: CreateSimulationPayload = {
      file,
      name: raw.simulationName,
      idKey: raw.idKey as number,
      columnMapping: mapping,
    };
    this.startRun(this.simulationService.startSimulation(payload));
  }

  /** Shared tail of both submit paths: toast, silent reset, notify the hub. */
  private startRun(request: Observable<ApiResponse<CreateSimulationResponse>>): void {
    this.submitting.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.submitting.set(false);
        this.snackbar.openSnackBar(
          this.translate.instant('SIMULATION_HUB.SUCCESS.SIMULATION_STARTED') as string,
          VALIDATION_TYPE,
        );
        // Silent reset: avoid re-triggering the error components on the cleared
        // fields. The source choice, operation and period are deliberately kept
        // — re-running the same period against another key is the common next
        // step, and re-picking all three would be busywork.
        this.form.controls.idKey.reset(null, { emitEvent: false });
        this.form.controls.simulationName.reset('', { emitEvent: false });
        this.form.controls.file.reset(null, { emitEvent: false });
        this.selectedKey.set(null);
        this.fileSource()?.clear();
        this.crmPreview.set(null);
        this.launched.emit();
      },
      error: (error: unknown) => {
        this.submitting.set(false);
        this.handleApiError(error);
      },
    });
  }

  private handleApiError(error: unknown): void {
    this.errorHandler.handleError(extractApiErrorMessage(error));
  }
}
