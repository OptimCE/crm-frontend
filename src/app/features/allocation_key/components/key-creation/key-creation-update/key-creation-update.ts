import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject } from 'rxjs';
import {
  ConsumerDTO,
  EvaluatedKeyDTO,
  IterationDTO,
  KeyConformityDTO,
  KeyDTO,
} from '../../../../../shared/dtos/key.dtos';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { KeyService } from '../../../../../shared/services/key.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ButtonRenderer } from './button-renderer/button-renderer';
import { HeaderWithHelper } from '../../key-view/header-with-helper/header-with-helper';
import { Button } from 'primeng/button';
import { Card } from 'primeng/card';
import { InputText } from 'primeng/inputtext';
import { AgGridAngular } from 'ag-grid-angular';
import { ErrorHandlerComponent } from '../../../../../shared/components/error.handler/error.handler.component';
import { Textarea } from 'primeng/textarea';
import { FormErrorSummaryComponent } from '../../../../../shared/components/summary-error.handler/summary-error.handler.component';
import { SnackbarNotification } from '../../../../../shared/services-ui/snackbar.notifcation.service';
import { ErrorMessageHandler } from '../../../../../shared/services-ui/error.message.handler';
import { VALIDATION_TYPE } from '../../../../../core/dtos/notification';
import {
  CellClassParams,
  ColDef,
  ColGroupDef,
  GridApi,
  GridOptions,
  GridReadyEvent,
  NewValueParams,
} from 'ag-grid-community';
import { KeyTableRow } from '../../../../../shared/types/key.types';
import {
  extractApiErrorCode,
  extractApiErrorDetails,
  extractApiErrorMessage,
} from '../../../../../shared/utils/api-error.utils';
import { ErrorAdded, ErrorSummaryAdded } from '../../../../../shared/types/error.types';
import { BackArrow } from '../../../../../layout/back-arrow/back-arrow';
import { DialogService } from 'primeng/dynamicdialog';
import { ImportSharingOperationMeters } from '../../../../../shared/components/import-sharing-operation-meters/import-sharing-operation-meters';
import { sanitizeReturnUrl } from '../../../../../shared/utils/navigation.utils';
import { formatShare, parseShare } from '../../../key-shares';
import {
  KeyConformityService,
  NO_CONFORMITY,
} from '../../../../../shared/services/key-conformity.service';
import { KeyConformity } from '../../../../../shared/components/key-conformity/key-conformity';
import { KeyConformityBadge } from '../../../../../shared/components/key-conformity/key-conformity-badge';
import { regulatorText } from '../../../../../shared/components/key-conformity/key-conformity.format';
import { LocaleService } from '../../../../../core/services/language/locale.service';
import {
  injectionShares,
  settledIterations,
  storedShares,
} from '../../../../../shared/utils/injection-share.utils';

/** The backend's "this key is not valid"; its `details` hold the key's conformity. */
const INVALID_KEY_ERROR = 45009;
/** What the grid stores for a participant served pro rata. */
const PRORATA_SHARE = -1;

interface ButtonClickParams {
  event: MouseEvent;
  rowData: KeyTableRow;
}
interface KeyForm {
  name: string;
  description: string;
}
@Component({
  selector: 'app-key-creation-update',
  standalone: true,
  imports: [
    TranslatePipe,
    Button,
    Card,
    InputText,
    ReactiveFormsModule,
    AgGridAngular,
    ErrorHandlerComponent,
    Textarea,
    FormErrorSummaryComponent,
    BackArrow,
    KeyConformity,
    KeyConformityBadge,
  ],
  templateUrl: './key-creation-update.html',
  styleUrl: './key-creation-update.css',
  providers: [DialogService],
})
export class KeyCreationUpdate implements OnInit {
  private route = inject(ActivatedRoute);
  private keyService = inject(KeyService);
  private routing = inject(Router);
  private snackbarNotification = inject(SnackbarNotification);
  private translate = inject(TranslateService);
  private errorHandler = inject(ErrorMessageHandler);
  private destroyRef = inject(DestroyRef);
  private dialogService = inject(DialogService);
  private conformityService = inject(KeyConformityService);
  private locale = inject(LocaleService).locale;
  private hasPendingConsumers = false;

  /** The key as it stands on screen; null while there is nothing to evaluate. */
  private readonly drafts = new BehaviorSubject<EvaluatedKeyDTO | null>(null);
  readonly live = toSignal(this.conformityService.live(this.drafts), {
    initialValue: NO_CONFORMITY,
  });
  /** What the backend answered when it refused to save the key, until the next change. */
  private readonly refusal = signal<KeyConformityDTO | null>(null);
  readonly conformity = computed(() => this.refusal() ?? this.live().conformity);
  readonly rules = toSignal(this.conformityService.rules(), { initialValue: null });
  readonly maxIterations = computed(() => this.rules()?.max_iterations ?? null);

  /** The injection column is an advanced option: 100 % everywhere is what a standard key does. */
  readonly showAdvanced = signal(false);
  readonly injectionNote = computed(() => {
    this.locale();
    return regulatorText(this.translate, this.rules()?.regulator, 'INJECTION_NOTE');
  });

  key!: KeyDTO;
  keyInput?: KeyDTO | null;
  /**
   * Where to go after a successful create, instead of the keys list. Set by callers that sent the
   * user here to build a key for them (currently the sharing-operation page).
   */
  private returnUrl: string | null = null;
  /**
   * Set when a sharing operation sent the user here: the import dialog then stays scoped to that
   * operation rather than asking which one again.
   */
  private fixedIdSharing: number | null = null;
  /** True while building a brand-new key — the sharing-operation import only applies then. */
  readonly isCreationMode = signal<boolean>(true);
  readonly isLoaded = signal<boolean>(false);
  readonly isSubmitted = signal<boolean>(false);
  readonly rowData = signal<KeyTableRow[]>([]);
  public defaultColDef: ColDef = {
    width: 250,
    editable: true,
    flex: 1,
    minWidth: 120,
    // The rows are the key's iterations in the order they run, and an edit finds its participant
    // by the row's position.
    sortable: false,
  };
  frameworkComponents: Record<string, unknown> = {
    buttonRenderer: ButtonRenderer,
    headerHelperRenderer: HeaderWithHelper,
  };
  private readonly allColDefs = signal<(ColDef<KeyTableRow> | ColGroupDef<KeyTableRow>)[]>([]);
  readonly colDefs = computed(() => {
    const hide = !this.showAdvanced();
    return this.allColDefs().map((definition) =>
      'field' in definition && definition.field === 'va_percentage'
        ? { ...definition, hide }
        : definition,
    );
  });
  formGroup: FormGroup = new FormGroup({
    name: new FormControl('', [Validators.required]),
    description: new FormControl('', [Validators.required]),
    key_data: new FormControl('', [this.keyValidator.bind(this)]),
  });
  readonly errorsAdded = signal<ErrorAdded>({});
  readonly errorsSummaryAdded = signal<ErrorSummaryAdded>({});
  gridOptions: GridOptions<KeyTableRow> = {
    suppressCellFocus: false, // just to reduce masking
  };
  refreshGrid(): void {
    this.keyChanged();
    this.formGroup.updateValueAndValidity();
    this.gridApi.refreshCells({ force: true });
  }

  /** Has the key evaluated again. The answer before it stays on screen in the meantime. */
  private keyChanged(): void {
    this.refusal.set(null);
    this.drafts.next(
      this.key.iterations.length > 0 ? { iterations: structuredClone(this.key.iterations) } : null,
    );
  }

  toggleAdvanced(): void {
    this.showAdvanced.update((shown) => !shown);
  }

  initializeWithData(key: KeyDTO): void {
    this.key = key;
    this.formGroup.get('name')?.setValue(key.name);
    this.formGroup.get('description')?.setValue(key.description);
    this.rowData.set(this.formatData());
    // A key that holds some injection back: its reader has to see where.
    if (this.injection().some((share) => share !== 1)) this.showAdvanced.set(true);
    this.keyChanged();
    this.isLoaded.set(true);
  }

  ngOnInit(): void {
    this.loadColumnDefinitions();
    this.loadErrorMessages();
    this.keyInput = null;
    this.isLoaded.set(false);

    this.formGroup = new FormGroup({
      name: new FormControl('', [Validators.required]),
      description: new FormControl('', [Validators.required]),
      key_data: new FormControl('', [this.keyValidator.bind(this)]),
    });

    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const idParam = params.get('id');
      const id = idParam ? +idParam : 0;
      this.returnUrl = sanitizeReturnUrl(params.get('returnUrl'));
      const idSharing = Number(params.get('idSharing'));
      this.fixedIdSharing = Number.isInteger(idSharing) && idSharing > 0 ? idSharing : null;
      this.isCreationMode.set(!id);

      if (id) {
        // 1. If ID exists in URL, fetch from API
        this.keyService.getKey(id).subscribe({
          next: (response) => {
            if (response) {
              const key = response.data as KeyDTO;
              this.keyInput = structuredClone(key);
              this.initializeWithData(key);
            } else {
              this.errorHandler.handleError();
            }
          },
          error: (error) => {
            this.errorHandler.handleError(extractApiErrorMessage(error));
          },
        });
      } else {
        // 2. If no ID, check if we received data via Router State (history.state)
        // We check this HERE so it doesn't conflict with the empty default below
        const state = history.state as { keyData?: KeyDTO; consumers?: string[] };
        const transferredKey = state.keyData;
        const transferredConsumers = state.consumers;
        if (transferredKey) {
          this.initializeWithData(structuredClone(transferredKey));
          this.keyInput = transferredKey;
        } else if (transferredConsumers && transferredConsumers.length > 0) {
          this.key = {
            id: -1,
            name: '',
            description: '',
            iterations: [],
          };
          this.applyImportedEans(transferredConsumers);
          this.keyChanged();
          // The grid is not ready yet; onGridReady renders these rows.
          this.hasPendingConsumers = true;
          this.isLoaded.set(true);
        } else {
          // 3. Fallback: Initialize as completely new empty key
          this.key = {
            id: -1,
            name: '',
            description: '',
            iterations: [],
          };
          this.isLoaded.set(true);
        }
      }
    });
  }

  loadColumnDefinitions(): void {
    this.translate
      .get([
        'KEY.TABLE.COLUMNS.ITERATION_NUMBER_LABEL',
        'KEY.TABLE.COLUMNS.ITERATION_TOOLTIP',
        'KEY.TABLE.DELETE_ITERATION_BUTTON_LABEL',
        'KEY.TABLE.COLUMNS.VA_PERCENTAGE_LABEL',
        'KEY.TABLE.COLUMNS.VA_PERCENTAGE_TOOLTIP',
        'KEY.TABLE.COLUMNS.CONSUMER_LABEL',
        'KEY.TABLE.COLUMNS.CONSUMER_NAME_LABEL',
        'KEY.TABLE.COLUMNS.CONSUMER_VAP_LABEL',
        'KEY.TABLE.COLUMNS.CONSUMER_VAP_TOOLTIP',
        'KEY.TABLE.DELETE_CONSUMER_BUTTON_LABEL',
        'VAP_HEADER',
      ])
      .subscribe({
        next: (translations: Record<string, string>) => {
          // The help columns' text goes to HeaderWithHelper alone (its title + popover). TooltipModule
          // is registered here, so a headerTooltip on them would show the same text again. The plain
          // delete headers keep theirs: it is their only tooltip.
          this.allColDefs.set([
            {
              headerName: translations['KEY.TABLE.COLUMNS.ITERATION_NUMBER_LABEL'],
              field: 'number',
              flex: 1,
              editable: false,
              cellStyle: this.cellStyleNumber.bind(this),
              cellClassRules: {
                'cell-span': 'value==1',
              },
              headerComponent: 'headerHelperRenderer',
              headerComponentParams: {
                label: translations['KEY.TABLE.COLUMNS.ITERATION_NUMBER_LABEL'],
                tooltip: translations['KEY.TABLE.COLUMNS.ITERATION_TOOLTIP'],
              },
            },
            {
              headerName: translations['KEY.TABLE.DELETE_ITERATION_BUTTON_LABEL'],
              flex: 1,
              field: 'delete1',
              cellRenderer: 'buttonRenderer',
              cellRendererParams: {
                onClick: this.deleteIteration.bind(this),
                label: translations['KEY.TABLE.DELETE_ITERATION_BUTTON_LABEL'],
              },
              // Repeats the header, which narrow columns cut off (the cells are icon-only).
              headerTooltip: translations['KEY.TABLE.DELETE_ITERATION_BUTTON_LABEL'],
            },
            {
              headerName: translations['KEY.TABLE.COLUMNS.VA_PERCENTAGE_LABEL'],
              flex: 1,
              field: 'va_percentage',
              cellStyle: this.cellStyleNumber.bind(this),
              // Once an iteration hands out everything, the next ones get its whole surplus.
              editable: ({ data }) => !this.isSettled(data?.number),
              headerComponent: 'headerHelperRenderer',
              headerComponentParams: {
                label: translations['KEY.TABLE.COLUMNS.VA_PERCENTAGE_LABEL'],
                tooltip: translations['KEY.TABLE.COLUMNS.VA_PERCENTAGE_TOOLTIP'],
              },
            },
            {
              headerName: translations['KEY.TABLE.COLUMNS.CONSUMER_LABEL'],
              flex: 2,
              field: 'consumers',
              cellStyle: { 'text-align': 'center' },
              children: [
                {
                  headerName: translations['KEY.TABLE.COLUMNS.CONSUMER_NAME_LABEL'],
                  flex: 1,
                  field: 'name',
                },
                {
                  headerName: translations['KEY.TABLE.COLUMNS.CONSUMER_VAP_LABEL'],
                  flex: 1,
                  field: 'vp_percentage',
                  cellStyle: { 'text-align': 'center' },
                  headerComponent: 'headerHelperRenderer', // ✅ class, not string
                  headerComponentParams: {
                    label: translations['KEY.TABLE.COLUMNS.CONSUMER_VAP_LABEL'],
                    tooltip: translations['KEY.TABLE.COLUMNS.CONSUMER_VAP_TOOLTIP'],
                  },
                },
              ],
            },
            {
              headerName: translations['KEY.TABLE.DELETE_CONSUMER_BUTTON_LABEL'],
              flex: 1,
              field: 'delete',
              cellRenderer: 'buttonRenderer',
              cellRendererParams: {
                onClick: this.deleteConsumer.bind(this),
                label: translations['KEY.TABLE.DELETE_CONSUMER_BUTTON_LABEL'],
              },
              // Repeats the header, which narrow columns cut off (the cells are icon-only).
              headerTooltip: translations['KEY.TABLE.DELETE_CONSUMER_BUTTON_LABEL'],
            },
          ]);
        },
        error: (error) => {
          console.error('LOAD COLUMN DEFINITIONS ERROR : ', error);
        },
      });
  }

  loadErrorMessages(): void {
    this.translate
      .get([
        'KEY.CREATE.ERROR.NO_ITERATION',
        'KEY.CREATE.ERROR.NO_CONSUMERS',
        'KEY.CREATE.ERROR.INVALID',
        'KEY.CREATE.ERROR.CONSUMER_NAME_REQUIRED',
        'KEY.CREATE.ERROR.NO_CHANGE',
      ])
      .subscribe({
        next: (translations: Record<string, string>) => {
          this.errorsAdded.set({
            NoIteration: () => translations['KEY.CREATE.ERROR.NO_ITERATION'],
            NoConsumers: () => translations['KEY.CREATE.ERROR.NO_CONSUMERS'],
            InvalidKey: () => translations['KEY.CREATE.ERROR.INVALID'],
            ConsumerName: () => translations['KEY.CREATE.ERROR.CONSUMER_NAME_REQUIRED'],
            NoChange: () => translations['KEY.CREATE.ERROR.NO_CHANGE'],
          });

          this.errorsSummaryAdded.set({
            NoIteration: (_: unknown, _controlName: string) =>
              translations['KEY.CREATE.ERROR.NO_ITERATION'],
            NoConsumers: (_: unknown, _controlName: string) =>
              translations['KEY.CREATE.ERROR.NO_CONSUMERS'],
            InvalidKey: (_: unknown, _controlName: string) =>
              translations['KEY.CREATE.ERROR.INVALID'],
            ConsumerName: (_: unknown, _controlName: string) =>
              translations['KEY.CREATE.ERROR.CONSUMER_NAME_REQUIRED'],
            NoChange: (_: unknown, _controlName: string) =>
              translations['KEY.CREATE.ERROR.NO_CHANGE'],
          });
        },
        error: (error) => {
          console.error('ERROR LOAD ERROR MESSAGE : ', error);
        },
      });
  }

  private keyValidator(control: AbstractControl): ValidationErrors | null {
    try {
      const invalid = false;
      const errors: ValidationErrors = {};
      if (this.key !== undefined) {
        if (this.key.iterations.length === 0) {
          errors['NoIteration'] = true;
          return errors;
        } else {
          if (this.key.iterations[0].consumers.length === 0) {
            errors['NoConsumers'] = true;
            return errors;
          }
          if (
            this.key.iterations.some((iteration) =>
              iteration.consumers.some((consumer) => !consumer.name),
            )
          ) {
            errors['ConsumerName'] = true;
            return errors;
          }
          // The regulator's rules, as the backend last answered. While an answer is on its way, or
          // when none came, saving is not blocked here: the backend evaluates the key again.
          if (!this.live().pending && this.conformity()?.status === 'INVALID') {
            errors['InvalidKey'] = true;
            return errors;
          }
        }
      }
      if (this.keyInput !== null && this.keyInput !== undefined) {
        const name = control.get('name')?.value as string | undefined;
        const description = control.get('description')?.value as string | undefined;
        let count = 0;
        if (this.keyInput.name === name) {
          count++;
        }
        if (this.keyInput.description === description) {
          count++;
        }
        // Check if iterations are the same
        if (this.keyInput.iterations.length === this.key.iterations.length) {
          // count++;
          let countIterationSame = 0;
          let counterIterationConsumersSame = 0;
          for (let i = 0; i < this.key.iterations.length; i++) {
            let counterConsumerSame = 0;
            if (
              this.keyInput.iterations[i].energy_allocated_percentage ===
              this.key.iterations[i].energy_allocated_percentage
            ) {
              countIterationSame++;
            }
            if (
              this.keyInput.iterations[i].consumers.length ===
              this.key.iterations[i].consumers.length
            ) {
              for (let j = 0; j < this.key.iterations[i].consumers.length; j++) {
                if (
                  this.keyInput.iterations[i].consumers[j].name ===
                    this.key.iterations[i].consumers[j].name &&
                  this.keyInput.iterations[i].consumers[j].energy_allocated_percentage ===
                    this.key.iterations[i].consumers[j].energy_allocated_percentage
                ) {
                  counterConsumerSame++;
                }
              }
            }
            if (counterConsumerSame === this.keyInput.iterations[i].consumers.length) {
              counterIterationConsumersSame++;
            }
          }
          if (countIterationSame === this.keyInput.iterations.length) {
            count++;
          }
          if (counterIterationConsumersSame === this.keyInput.iterations.length) {
            count++;
          }
        }

        if (!invalid && count === 4) {
          errors['NoChange'] = true;
          return errors;
        }
      }
      return errors;
    } catch (_) {
      return null;
    }
  }

  onSubmit(): void {
    this.isSubmitted.set(true);
    this.formGroup.get('key_data')?.updateValueAndValidity();

    this.formGroup.updateValueAndValidity();
    if (this.formGroup.invalid) {
      return;
    }
    const formValue = this.formGroup.getRawValue() as KeyForm;
    this.key.name = formValue.name;
    this.key.description = formValue.description;
    // The status is the backend's to compute: it is never sent back.
    const { conformity: _conformity, ...key } = this.key;
    if (this.keyInput && this.keyInput.id !== -1) {
      this.keyService.updateKey(key).subscribe({
        next: (response) => {
          if (response) {
            this.snackbarNotification.openSnackBar(
              this.translate.instant('KEY.SUCCESS.KEY_UPDATED') as string,
              VALIDATION_TYPE,
            );
            void this.routing.navigate(['/keys']);
          } else {
            this.errorHandler.handleError();
          }
        },
        error: (error: unknown) => this.onSaveError(error),
      });
    } else {
      this.keyService.addKey(key).subscribe({
        next: (response) => {
          if (response) {
            this.snackbarNotification.openSnackBar(
              this.translate.instant('KEY.SUCCESS.KEY_ADDED') as string,
              VALIDATION_TYPE,
            );
            this.navigateAfterCreation();
          } else {
            this.errorHandler.handleError();
          }
        },
        error: (error: unknown) => this.onSaveError(error),
      });
    }
  }

  /** A key refused by the backend shows its reasons in place, not only the message. */
  private onSaveError(error: unknown): void {
    if (extractApiErrorCode(error) === INVALID_KEY_ERROR) {
      this.refusal.set(extractApiErrorDetails(error) as KeyConformityDTO | null);
    }
    this.errorHandler.handleError(extractApiErrorMessage(error));
  }

  /**
   * After creating a key, go back to whoever sent us here — carrying the key's name so that page
   * can surface the new key (`POST /keys` answers "success", not the new id). Falls back to the
   * keys list.
   */
  private navigateAfterCreation(): void {
    if (this.returnUrl) {
      void this.routing.navigate([this.returnUrl], {
        queryParams: { add_key: 1, key_name: this.key.name },
      });
      return;
    }
    void this.routing.navigate(['/keys']);
  }

  static displayedNumbers = new Set<number>();

  gridApi!: GridApi;
  onGridReady(event: GridReadyEvent): void {
    this.gridApi = event.api;
    KeyCreationUpdate.displayedNumbers.clear();

    if (this.keyInput || this.hasPendingConsumers) {
      this.rowData.set(this.formatData());
    }

    if (this.hasPendingConsumers) {
      this.hasPendingConsumers = false;
      this.refreshGrid();
    }
  }

  formatData(): KeyTableRow[] {
    const formattedData: KeyTableRow[] = [];

    if (this.key && this.key.iterations) {
      const injection = this.injection();
      this.key.iterations.forEach((iteration, index) => {
        iteration.consumers.forEach((consumer) => {
          formattedData.push({
            number: iteration.number,
            va_percentage: formatShare(injection[index]),
            name: consumer.name,
            vp_percentage: this.shareText(consumer),
          });
        });
      });
    }
    return formattedData;
  }

  private shareText(consumer: ConsumerDTO): string {
    return consumer.energy_allocated_percentage === PRORATA_SHARE
      ? (this.translate.instant('KEY.CREATE.PRORATA_LABEL') as string)
      : formatShare(consumer.energy_allocated_percentage);
  }

  /** Each iteration's injection percentage as the grid shows it. */
  private injection(): number[] {
    return injectionShares(
      this.key.iterations.map((iteration) => iteration.energy_allocated_percentage),
    );
  }

  /** Stores the injection percentages the grid shows: changing one moves what the others store. */
  private setInjection(read: number[]): void {
    storedShares(read).forEach((share, index) => {
      this.key.iterations[index].energy_allocated_percentage = share;
    });
  }

  private isSettled(iterationNumber: number | undefined): boolean {
    const index = this.key.iterations.findIndex(({ number }) => number === iterationNumber);
    return settledIterations(this.injection())[index] ?? false;
  }

  newConsumer(): void {
    for (const iteration of this.key.iterations) {
      const prorata = iteration.consumers[0].energy_allocated_percentage === PRORATA_SHARE;
      // One object per iteration: a shared one would copy its share to every iteration.
      iteration.consumers.push({
        id: -1,
        name: '',
        energy_allocated_percentage: prorata ? PRORATA_SHARE : 0,
      });
    }
    this.rowData.set(this.formatData());
    this.refreshGrid();
  }

  /**
   * Adds meters, identified by their EAN, to the key's participant list.
   *
   * Shared by the router-state prefill (arriving from a sharing operation) and by the in-page
   * "import from a sharing operation" button. EANs already present are skipped: the grid matches
   * participants by name across iterations, and `deleteConsumer` also matches by name, so a
   * duplicate row would delete its own twin.
   *
   * Imported participants land at 0 %, leaving the manager to distribute the shares — except in a
   * PRORATA iteration, where they inherit the -1 sentinel so the iteration stays valid.
   *
   * @returns how many participants were actually added.
   */
  private applyImportedEans(eans: string[]): number {
    const incoming = [...new Set(eans.map((ean) => ean.trim()).filter((ean) => ean !== ''))];
    if (incoming.length === 0) return 0;

    if (this.key.iterations.length === 0) {
      const [number, consumers] = this.newIterationCheck();
      if (number === -1 || !consumers) return 0;
      this.key.iterations.push({
        id: -1,
        number: number,
        energy_allocated_percentage: 1,
        consumers: consumers,
      });
    }

    const alreadyPresent = new Set(
      this.key.iterations[0].consumers
        .map((consumer) => consumer.name)
        .filter((name) => name !== ''),
    );
    const toAdd = incoming.filter((ean) => !alreadyPresent.has(ean));
    if (toAdd.length === 0) return 0;

    for (const iteration of this.key.iterations) {
      const share = iteration.consumers[0]?.energy_allocated_percentage === -1 ? -1 : 0;
      for (const ean of toAdd) {
        // Reuse the blank consumer an empty key is seeded with rather than leaving a nameless row.
        const blank = iteration.consumers.find((consumer) => consumer.name === '');
        if (blank) {
          blank.name = ean;
        } else {
          iteration.consumers.push({ id: -1, name: ean, energy_allocated_percentage: share });
        }
      }
    }

    this.rowData.set(this.formatData());
    return toAdd.length;
  }

  /**
   * Imports the meters registered in a sharing operation on a chosen date as participants.
   * Creation only — an existing key's participants stay under manual control.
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

        const added = this.applyImportedEans(selectedEANs);
        const skipped = selectedEANs.length - added;
        if (this.gridApi) {
          this.refreshGrid();
        }
        this.snackbarNotification.openSnackBar(
          this.translate.instant(
            skipped > 0
              ? 'KEY.IMPORT_FROM_SHARING_OPERATION.IMPORTED_WITH_SKIPPED'
              : 'KEY.IMPORT_FROM_SHARING_OPERATION.IMPORTED',
            { added, skipped },
          ) as string,
          VALIDATION_TYPE,
        );
      });
  }

  newIterationCheck(): [number, ConsumerDTO[]?] {
    let number = 1;
    if (this.key.iterations.length > 0) {
      number = this.key.iterations[this.key.iterations.length - 1].number + 1;
      const max = this.maxIterations();
      if (max !== null && number > max) {
        return [-1, undefined];
      }
    }
    const consumers: ConsumerDTO[] = [{ id: -1, name: '', energy_allocated_percentage: 0 }];
    return [number, consumers];
  }

  /**
   * Adds an iteration of fixed shares, those of the last such iteration when there is one: a fixed
   * specific key usually keeps its percentages.
   */
  newIteration(): void {
    const model = [...this.key.iterations]
      .reverse()
      .find(({ consumers }) =>
        consumers.every((consumer) => consumer.energy_allocated_percentage !== PRORATA_SHARE),
      );
    this.addIteration((index) => model?.consumers[index]?.energy_allocated_percentage ?? 0);
  }

  newIterationProrata(): void {
    this.addIteration(() => PRORATA_SHARE);
  }

  /** The new iteration hands out all the injection still in reserve. */
  private addIteration(shareOf: (index: number) => number): void {
    const [number, blank] = this.newIterationCheck();
    if (number === -1 || !blank) return;
    const participants = this.key.iterations.at(-1)?.consumers ?? blank;
    const injection = [...this.injection(), 1];
    const iteration: IterationDTO = {
      id: -1,
      number,
      energy_allocated_percentage: 0,
      consumers: participants.map(({ name }, index) => ({
        id: -1,
        name,
        energy_allocated_percentage: shareOf(index),
      })),
    };
    this.key.iterations.push(iteration);
    this.setInjection(injection);
    this.rowData.set(this.formatData());
    this.refreshGrid();
  }

  static lastNumberCellStyleNumber = 0;

  colorGradient = [
    {
      backgroundColor: '#e8f5e9',
      visibility: 'visible',
      'border-bottom': '1px solid #c8e6c9',
    },
    {
      backgroundColor: '#c8e6c9',
      visibility: 'visible',
      'border-bottom': '1px solid #a5d6a7',
    },
    {
      backgroundColor: '#a5d6a7',
      visibility: 'visible',
      'border-bottom': '1px solid #81c784',
    },
  ];

  cellStyleNumber(params: CellClassParams<KeyTableRow>): {
    backgroundColor: string;
    visibility: string;
    'border-bottom': string;
  } {
    if (
      params.node.data &&
      params.node.data.number !== undefined &&
      params.node.data.number !== KeyCreationUpdate.lastNumberCellStyleNumber
    ) {
      KeyCreationUpdate.lastNumberCellStyleNumber = params.node.data.number;
    }
    return this.colorGradient[
      (KeyCreationUpdate.lastNumberCellStyleNumber - 1) % this.colorGradient.length
    ];
  }

  onCellValueChanged(event: NewValueParams<KeyTableRow, string>): void {
    const colId = event.colDef.field;
    const data = event.data;
    if (!data || !colId) return;
    const iterationNumber = data.number;
    if (iterationNumber === undefined) return;

    const iterationIndex = this.key.iterations.findIndex(
      (iteration) => iteration.number === iterationNumber,
    );
    if (iterationIndex !== -1) {
      if (colId === 'va_percentage') {
        const share = parseShare(data.va_percentage);
        if (share !== null) {
          const injection = this.injection();
          injection[iterationIndex] = share;
          this.setInjection(injection);
        }
        // What is not a percentage changes nothing: the grid shows the key's own figure again.
        this.rowData.set(this.formatData());
        this.refreshGrid();
      } else {
        const firstIteration = this.key.iterations[0];
        const rowIndex = event.node?.rowIndex;
        if (firstIteration && rowIndex !== null && rowIndex !== undefined) {
          const consumerIndex = rowIndex % firstIteration.consumers.length;
          if (consumerIndex !== -1) {
            if (colId === 'vp_percentage') {
              const consumer = this.key.iterations[iterationIndex].consumers[consumerIndex];
              const share = this.typedShare(data.vp_percentage);
              if (share !== null) consumer.energy_allocated_percentage = share;
              data.vp_percentage = this.shareText(consumer);
              this.refreshGrid();
            } else if (colId === 'name' && data.name !== undefined) {
              for (const iteration of this.key.iterations) {
                iteration.consumers[consumerIndex].name = data.name ?? '';
              }
              this.rowData.set(this.formatData()); // A changer
              this.refreshGrid();
            }
          }
        }
      }
    }
    this.formGroup.updateValueAndValidity();
  }

  /** A share typed in the grid: a percentage, or the prorata label. Null for anything else. */
  private typedShare(text: string | null | undefined): number | null {
    const prorata = this.translate.instant('KEY.CREATE.PRORATA_LABEL') as string;
    if (text?.trim().toLowerCase() === prorata.toLowerCase()) return PRORATA_SHARE;
    const share = parseShare(text);
    // -100 % would be stored as the mark of a prorata share.
    return share === PRORATA_SHARE ? null : share;
  }

  deleteIteration(params: ButtonClickParams): void {
    const number = params.rowData.number;
    const index = this.key.iterations.findIndex((iteration) => iteration.number === number);
    if (index !== -1) {
      let start = 1;
      if (index > 0) {
        start = index + 1;
      }
      for (let i = start; i < this.key.iterations.length; i++) {
        this.key.iterations[i].number = this.key.iterations[i].number - 1;
      }
      // The iterations that stay keep the percentages the grid shows for them.
      const injection = this.injection();
      injection.splice(index, 1);
      this.key.iterations.splice(index, 1);
      this.setInjection(injection);
    }
    this.rowData.set(this.formatData());
    this.refreshGrid();
  }
  deleteConsumer(params: ButtonClickParams): void {
    const name = params.rowData.name;
    for (const iteration of this.key.iterations) {
      const index = iteration.consumers.findIndex((consumer) => consumer.name === name);
      if (index !== -1) {
        iteration.consumers.splice(index, 1);
      }
    }
    if (this.key.iterations[0].consumers.length === 0) {
      this.key.iterations = [];
    }
    this.rowData.set(this.formatData());
    this.refreshGrid();
  }
}
