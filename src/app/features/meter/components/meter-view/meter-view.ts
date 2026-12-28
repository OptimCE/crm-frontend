import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { formatDate } from '@angular/common';
import { MeterStatusComponent } from '../../../../shared/components/regulatory-badge/meter-status';
import { drivesStatus } from '../../../../shared/components/regulatory-badge/regulatory-badge.format';
import {
  operationRegulatoryStatus,
  recordRegulatoryStatus,
  regulatoryKey,
  StatusIn,
} from '../../../../shared/components/regulatory-badge/operation-regulatory-status';
import { RegulatorySubjectType } from '../../../../shared/dtos/regulatory-status.dtos';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { Button } from 'primeng/button';
import { FormsModule } from '@angular/forms';
import { AddressPipe } from '../../../../shared/pipes/address/address-pipe';
import { Tag } from 'primeng/tag';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Select } from 'primeng/select';
import { Tab, TabList, TabPanel, TabPanels, Tabs } from 'primeng/tabs';
import { Card } from 'primeng/card';
import { meterRecords, MetersDataDTO, MetersDTO } from '../../../../shared/dtos/meter.dtos';
import { ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { DialogService, DynamicDialogRef } from 'primeng/dynamicdialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MeterService } from '../../../../shared/services/meter.service';
import { SnackbarNotification } from '../../../../shared/services-ui/snackbar.notifcation.service';
import { MeterUpdate } from '../meter-update/meter-update';
import { VALIDATION_TYPE } from '../../../../core/dtos/notification';
import { MeterDataUpdate, MeterDataUpdateDialogData } from '../meter-data-update/meter-data-update';
import { MeterDeactivation } from '../meter-deactivation/meter-deactivation';
import {
  RecordDateDialog,
  RecordDateDialogData,
} from '../../../../shared/components/record-date-dialog/record-date-dialog';
import { MeterDataStatus } from '../../../../shared/types/meter.types';
import { MapNumberStringPipe } from '../../../../shared/pipes/map-number-string/map-number-string-pipe';
import { MeterDataView } from './meter-data-view/meter-data-view';
import { BackArrow } from '../../../../layout/back-arrow/back-arrow';
import { Skeleton } from 'primeng/skeleton';
import { Avatar } from 'primeng/avatar';
import { MeterConsumptionChart } from './meter-consumption-chart/meter-consumption-chart';
import {
  correctionNotices,
  procedureDateNotices,
  ProcedureDateNotice,
} from '../../../../shared/utils/meter-timeline.utils';
import { meterPeriodOptions } from '../../../../shared/utils/meter-period-options.utils';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { MissingFieldsBanner } from '../../../../shared/components/missing-fields-banner/missing-fields-banner';
import { translationChanges } from '../../../../shared/utils/translated-options.utils';
import { MeterMissingField } from '../../../../shared/dtos/meter.dtos';
import { MeterUpdateDialogData } from '../meter-update/meter-update';
import {
  COMPLETION_SKIPPED,
  METER_LEVEL_FIELDS,
  missingFieldLabelKey,
  RECORD_LEVEL_FIELDS,
  referenceRecord,
} from '../meter-form';

/** Whether the administrative procedure sets the status of this record, in its own operation. */
function drivesRecord(record: MetersDataDTO, statusIn: StatusIn): boolean {
  const operation = record.sharing_operation?.id;
  return operation !== undefined && drivesStatus(statusIn(operation));
}

/** One form of a completion chain; `after` receives what the dialog closed with. */
type CompletionStep = (after: (response: unknown) => void) => void;

@Component({
  selector: 'app-meter-view',
  standalone: true,
  imports: [
    RouterLink,
    Button,
    FormsModule,
    AddressPipe,
    Tag,
    TranslatePipe,
    Select,
    Tabs,
    TabList,
    Tab,
    TabPanels,
    TabPanel,
    Card,
    MapNumberStringPipe,
    MeterDataView,
    BackArrow,
    Skeleton,
    Avatar,
    MeterConsumptionChart,
    MeterStatusComponent,
    ConfirmDialog,
    MissingFieldsBanner,
  ],
  templateUrl: './meter-view.html',
  styleUrl: './meter-view.css',
  providers: [DialogService, ConfirmationService],
})
export class MeterView implements OnInit {
  private translate = inject(TranslateService);
  private route = inject(ActivatedRoute);
  private metersService = inject(MeterService);
  private dialogService = inject(DialogService);
  private snackbar = inject(SnackbarNotification);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private confirmationService = inject(ConfirmationService);
  private errorHandler = inject(ErrorMessageHandler);
  id!: string;
  readonly meter = signal<MetersDTO | undefined>(undefined);
  readonly isLoading = signal<boolean>(false);
  readonly hasError = signal<boolean>(false);
  readonly historySelected = signal<MetersDataDTO | undefined>(undefined);
  readonly futureSelected = signal<MetersDataDTO | undefined>(undefined);
  ref?: DynamicDialogRef | null;

  readonly hasMeterData = computed(() => !!this.meter()?.meter_data);
  readonly hasHistory = computed(() => !!this.meter()?.meter_data_history?.length);
  readonly hasFutureData = computed(() => !!this.meter()?.futur_meter_data?.length);
  readonly historyOptions = meterPeriodOptions(() => this.meter()?.meter_data_history);
  readonly futureOptions = meterPeriodOptions(() => this.meter()?.futur_meter_data);

  readonly currentStatus = computed(() => this.meter()?.meter_data?.status);

  private readonly translationChanged = translationChanges();
  /** What the meter lacks for the filings (crm-backend's `missing_fields`); none: no banner. */
  protected readonly missingFields = computed<readonly MeterMissingField[]>(
    () => this.meter()?.missing_fields ?? [],
  );
  /** Their labels, in the current language: read again when it changes. */
  protected readonly missingFieldLabels = computed(() => {
    this.translationChanged();
    return this.missingFields().map(
      (field) => this.translate.instant(missingFieldLabelKey(field)) as string,
    );
  });
  /**
   * What the regulator authorised for it in its current operation: shown in
   * place of the CRM's own status while its procedure tracks it.
   */
  private readonly regulatory = operationRegulatoryStatus(
    () => this.meter()?.meter_data?.sharing_operation?.id ?? null,
  );
  readonly regulatoryState = computed(() => {
    const ean = this.meter()?.EAN;
    return ean ? this.regulatory().get(regulatoryKey(RegulatorySubjectType.METER, ean)) : undefined;
  });

  /** The same for the dialogs about ONE record, on its own days: another stay may be today's. */
  private readonly recordStatus = recordRegulatoryStatus();
  private openingRecord?: Subscription;

  /**
   * Deleting the meter's only record would leave it without any configuration, so it can be edited
   * but not deleted.
   */
  readonly canDeleteFuture = computed(() => {
    const meter = this.meter();
    return !!meter && meterRecords(meter).length > 1;
  });

  readonly productionChainMap = signal<string[]>([]);
  readonly readingFrequencyMap = signal<string[]>([]);
  readonly phasesNumberMap = signal<string[]>([]);
  readonly tarifGroupMap = signal<string[]>([]);
  readonly rateMap = signal<string[]>([]);
  readonly clientTypeMap = signal<string[]>([]);
  readonly injectionStatusMap = signal<string[]>([]);

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (id === null) {
      console.error('No id provided');
      // Back to the meters list. `/members/meter` resolved to MemberView with
      // `id = 'meter'`, which becomes NaN and requests `/members/NaN`.
      void this.router.navigate(['/meters']);
      return;
    }
    this.id = id;
    if (!this.id) {
      console.error('No id provided');
    }
    this.getFullMeter();
    this.setupTranslationCategory();
  }

  getFullMeter(showLoading = true): void {
    if (showLoading) {
      this.isLoading.set(true);
      this.hasError.set(false);
    }
    this.metersService
      .getMeter(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.meter.set(response.data as MetersDTO);
            this.keepFutureSelection();
            this.keepHistorySelection();
          } else {
            this.hasError.set(true);
          }
          this.isLoading.set(false);
        },
        error: () => {
          this.hasError.set(true);
          this.isLoading.set(false);
        },
      });
  }

  /**
   * The selected future record as it was just loaded: an edit changed it, a deletion removed it.
   * The only one there is needs no choosing.
   */
  private keepFutureSelection(): void {
    const future = this.meter()?.futur_meter_data ?? [];
    const selected = this.futureSelected()?.id;
    this.futureSelected.set(
      future.find((record) => record.id === selected) ??
        (future.length === 1 ? future[0] : undefined),
    );
  }

  /** The selected past record as it was just loaded: a correction may have moved it, or its end. */
  private keepHistorySelection(): void {
    const selected = this.historySelected()?.id;
    this.historySelected.set(
      this.meter()?.meter_data_history?.find((record) => record.id === selected),
    );
  }

  setupTranslationCategory(): void {
    this.setupProductionChainCategory();
    this.setupRateCategory();
    this.setupClientCategory();
    this.setupInjectionStatusCategory();
    this.setupReadingFrequencyCategory();
    this.setupPhaseCategory();
    this.setupTarifGroupCategory();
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
        this.productionChainMap.set([
          '',
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.PHOTOVOLTAIC'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.WIND'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.HYDROELECTRIC'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.SOLID_BIOMASS'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.BIOGAS'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.FOSSIL_FIRE_COGENERATION'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.OTHER'],
          translation['METER.CATEGORIES.PRODUCTION_CHAIN.NONE'],
        ]);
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
        this.rateMap.set([
          '',
          translation['METER.CATEGORIES.RATE.SIMPLE'],
          translation['METER.CATEGORIES.RATE.BI_HOURLY'],
          translation['METER.CATEGORIES.RATE.EXCLUSIVE_NIGHT'],
        ]);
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
        this.clientTypeMap.set([
          '',
          translation['METER.CATEGORIES.CLIENT.RESIDENTIAL'],
          translation['METER.CATEGORIES.CLIENT.PROFESSIONAL'],
          translation['METER.CATEGORIES.CLIENT.INDUSTRIAL'],
        ]);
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
        this.injectionStatusMap.set([
          '',
          translation['METER.CATEGORIES.INJECTION_STATUS.AUTOPRODUCER_OWNER'],
          translation['METER.CATEGORIES.INJECTION_STATUS.SELF_PRODUCTION_RIGHT_OF_USER'],
          translation['METER.CATEGORIES.INJECTION_STATUS.OWNER_PURE_INJECTION'],
          translation['METER.CATEGORIES.INJECTION_STATUS.PURE_INJECTION_RIGHT_OF_USE'],
          translation['METER.CATEGORIES.INJECTION_STATUS.NONE'],
        ]);
      });
  }

  setupReadingFrequencyCategory(): void {
    this.translate
      .get([
        'METER.CATEGORIES.READING_FREQUENCY.MONTHLY',
        'METER.CATEGORIES.READING_FREQUENCY.ANNUAL',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        this.readingFrequencyMap.set([
          '',
          translation['METER.CATEGORIES.READING_FREQUENCY.MONTHLY'],
          translation['METER.CATEGORIES.READING_FREQUENCY.ANNUAL'],
        ]);
      });
  }

  setupPhaseCategory(): void {
    this.translate
      .get(['METER.CATEGORIES.PHASE.SINGLE_PHASE', 'METER.CATEGORIES.PHASE.THREE_PHASES'])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        this.phasesNumberMap.set([
          '',
          translation['METER.CATEGORIES.PHASE.SINGLE_PHASE'],
          translation['METER.CATEGORIES.PHASE.THREE_PHASES'],
        ]);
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
        this.tarifGroupMap.set([
          '',
          translation['METER.CATEGORIES.TARIF_GROUP.LOW_VOLTAGE'],
          translation['METER.CATEGORIES.TARIF_GROUP.HIGH_VOLTAGE'],
        ]);
      });
  }

  /**
   * Opens the existing forms on what is missing, as a chain: the meter's own fields first (its edit
   * form), then its records' fields (the record form, filled in place), then the holder, which is a
   * dated change: the ordinary update (or the edit of the record to come that lacks it) with the
   * holder pointed at. A form saved with nothing filled ("Skip") opens the next one; closing a form
   * stops the chain. The meter is reloaded at the end, whatever happened (a refused completion
   * included), so the banner always says what is still missing.
   */
  protected completeRecord(): void {
    const meter = this.meter();
    if (!meter) return;
    this.runCompletion(this.completionSteps(meter), false);
  }

  /** The forms to open, in order, for what the meter lacks. */
  private completionSteps(meter: MetersDTO): CompletionStep[] {
    const missing = this.missingFields();
    const steps: CompletionStep[] = [];
    const meterLevel = missing.filter((field) => METER_LEVEL_FIELDS.includes(field));
    if (meterLevel.length > 0) {
      steps.push((after) => this.toModify(meterLevel, after));
    }
    const record = referenceRecord(meter);
    const recordLevel = missing.filter((field) => RECORD_LEVEL_FIELDS.includes(field));
    if (record && recordLevel.length > 0) {
      steps.push((after) =>
        this.openDataDialog(
          'METER.FULL.COMPLETE_HEADER',
          'METER.FULL.COMPLETE_SUCCESS_LABEL',
          { id: meter.EAN, meterData: record, meter, complete: recordLevel },
          after,
        ),
      );
    }
    if (missing.includes('holder')) {
      steps.push((after) => this.completeHolder(meter, after));
    }
    return steps;
  }

  /**
   * The holder is set by a dated change, on the first open record that lacks it. A record still to
   * come is edited in place. The record in force cannot be changed while a change is planned after
   * it: the update then opens on the planned record without pointing at the holder, and its own
   * message says why (a new record can only follow the last one planned).
   */
  private completeHolder(meter: MetersDTO, after: (response: unknown) => void): void {
    const future = [...(meter.futur_meter_data ?? [])].sort((a, b) =>
      a.start_date.localeCompare(b.start_date),
    );
    const lacking = [...(meter.meter_data ? [meter.meter_data] : []), ...future].find(
      (record) => !record.member,
    );
    if (lacking && lacking.id !== meter.meter_data?.id) {
      this.futureSelected.set(lacking);
      this.toEditFuture(['holder'], after);
      return;
    }
    this.toUpdate(future.length > 0 ? [] : ['holder'], after);
  }

  private runCompletion(steps: CompletionStep[], saved: boolean): void {
    const [step, ...rest] = steps;
    if (!step) {
      this.endCompletion(saved);
      return;
    }
    step((response) => {
      const done = saved || response === true;
      if (response === true || response === COMPLETION_SKIPPED) {
        this.runCompletion(rest, done);
      } else {
        this.endCompletion(done);
      }
    });
  }

  private endCompletion(saved: boolean): void {
    if (saved) {
      this.snackbar.openSnackBar(
        this.translate.instant('METER.FULL.COMPLETE_SUCCESS_LABEL') as string,
        VALIDATION_TYPE,
      );
    }
    this.getFullMeter(false);
  }

  /**
   * @param complete - Missing fields of the meter to complete in place (see MeterUpdate).
   * @param after - Takes over what follows the dialog's close (a completion chain).
   */
  toModify(complete: readonly MeterMissingField[] = [], after?: (response: unknown) => void): void {
    const meter = this.meter();
    if (!meter) return;
    const data: MeterUpdateDialogData = { meter, complete };
    const completing = complete.length > 0;
    this.ref = this.dialogService.open(MeterUpdate, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '600px',
      breakpoints: { '768px': '90vw', '640px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant(
        completing ? 'METER.FULL.COMPLETE_HEADER' : 'METER.FULL.METER_MODIFICATION_HEADER',
      ) as string,
      data,
    });
    if (this.ref) {
      this.ref.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((response) => {
        if (after) {
          after(response);
          return;
        }
        if (response) {
          this.snackbar.openSnackBar(
            this.translate.instant('METER.FULL.METER_MODIFIED_SUCCESS_LABEL') as string,
            VALIDATION_TYPE,
          );
          this.getFullMeter(false);
        }
      });
    }
  }

  /**
   * @param pointAt - Missing fields to point at in the form (a holder to assign).
   * @param after - Takes over what follows the dialog's close (a completion chain).
   */
  toUpdate(pointAt: readonly MeterMissingField[] = [], after?: (response: unknown) => void): void {
    const meter = this.meter();
    if (!meter) return;
    // A new record follows the last one, so the form starts from it: from the current record, a
    // planned change of holder would be undone without a word. When every record has ended, from
    // the last one too: what the form leaves blank is inherited from it, so it shows it.
    const planned = meter.futur_meter_data?.length ? meterRecords(meter).at(-1) : undefined;
    const open = (statusDrivenByProcedure: boolean): void =>
      this.openDataDialog(
        'METER.FULL.METER_DATA_UPDATE_HEADER',
        'METER.FULL.METER_DATA_UPDATE_SUCCESS_LABEL',
        {
          id: meter.EAN,
          meterData: planned ?? meter.meter_data ?? meterRecords(meter).at(-1),
          meter,
          statusDrivenByProcedure,
          pointAt,
        },
        after,
      );
    if (planned)
      this.withStatus(meter, planned, (statusIn) => open(drivesRecord(planned, statusIn)));
    else open(drivesStatus(this.regulatoryState()));
  }

  /** Edits the selected record still to come in place, its start date included. */
  toEditFuture(
    pointAt: readonly MeterMissingField[] = [],
    after?: (response: unknown) => void,
  ): void {
    const meter = this.meter();
    const record = this.futureSelected();
    if (!meter || !record) return;
    this.withStatus(meter, record, (statusIn) =>
      this.openDataDialog(
        'METER.FULL.FUTURE.EDIT_HEADER',
        'METER.FULL.FUTURE.EDIT_SUCCESS_LABEL',
        {
          id: meter.EAN,
          meterData: record,
          meter,
          editFuture: true,
          statusDrivenByProcedure: drivesRecord(record, statusIn),
          notices: procedureDateNotices(meter, record, statusIn),
          pointAt,
        },
        after,
      ),
    );
  }

  /** Corrects the start date of a record that has started, encoded too late or too early. */
  toCorrectStart(record: MetersDataDTO | undefined): void {
    const meter = this.meter();
    if (!meter || !record) return;
    this.withStatus(meter, record, (statusIn) =>
      this.openCorrectStart(meter, record, correctionNotices(meter, record, statusIn)),
    );
  }

  private openCorrectStart(
    meter: MetersDTO,
    record: MetersDataDTO,
    notices: ProcedureDateNotice[],
  ): void {
    const data: RecordDateDialogData = {
      ean: meter.EAN,
      id_meter_data: record.id,
      start_date: record.start_date,
      end_date: record.end_date,
      meter,
      notices,
    };
    this.ref = this.dialogService.open(RecordDateDialog, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '420px',
      breakpoints: { '640px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant('METER.FULL.CORRECT_START_LABEL') as string,
      data,
    });
    this.ref?.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved: unknown) => {
      if (!saved) return;
      this.snackbar.openSnackBar(
        this.translate.instant('METER.FULL.CORRECT_START_SUCCESS_LABEL') as string,
        VALIDATION_TYPE,
      );
      this.getFullMeter(false);
    });
  }

  /** Deletes the selected record still to come, once confirmed; the one before it takes over. */
  toDeleteFuture(): void {
    const meter = this.meter();
    const record = this.futureSelected();
    if (!meter || !record || !this.canDeleteFuture()) return;
    const isFirst = meterRecords(meter)[0].id === record.id;
    this.confirmationService.confirm({
      header: this.translate.instant('METER.FULL.FUTURE.DELETE_HEADER') as string,
      message: this.translate.instant(
        isFirst ? 'METER.FULL.FUTURE.DELETE_FIRST_MESSAGE' : 'METER.FULL.FUTURE.DELETE_MESSAGE',
        { date: formatDate(record.start_date, 'dd/MM/yyyy', 'en-US') },
      ) as string,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.translate.instant('METER.FULL.FUTURE.DELETE_BUTTON_LABEL') as string,
      rejectLabel: this.translate.instant('COMMON.ACTIONS.CANCEL') as string,
      acceptButtonProps: { severity: 'danger' },
      rejectButtonProps: { severity: 'secondary', outlined: true },
      accept: () => this.deleteFuture(meter.EAN, record),
    });
  }

  private deleteFuture(ean: string, record: MetersDataDTO): void {
    this.metersService
      .deleteFutureMeterData(ean, { id_meter_data: record.id, active_previous_meter_data: true })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.snackbar.openSnackBar(
            this.translate.instant('METER.FULL.FUTURE.DELETE_SUCCESS_LABEL') as string,
            VALIDATION_TYPE,
          );
          this.getFullMeter(false);
        },
        error: (error: unknown) => this.errorHandler.handleError(extractApiErrorMessage(error)),
      });
  }

  /** Opens a dialog about one record once its statuses are read; a second click replaces the first. */
  private withStatus(
    meter: MetersDTO,
    record: MetersDataDTO,
    open: (statusIn: StatusIn) => void,
  ): void {
    this.openingRecord?.unsubscribe();
    this.openingRecord = this.recordStatus(meter, record)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(open);
  }

  private openDataDialog(
    headerKey: string,
    successKey: string,
    data: MeterDataUpdateDialogData,
    after?: (response: unknown) => void,
  ): void {
    this.ref = this.dialogService.open(MeterDataUpdate, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      header: this.translate.instant(headerKey) as string,
      width: '1000px',
      breakpoints: { '1024px': '90vw', '640px': '100vw' },
      styleClass: 'responsive-dialog',
      data,
    });
    if (this.ref) {
      this.ref.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((response) => {
        if (after) {
          after(response);
          return;
        }
        if (response) {
          this.snackbar.openSnackBar(this.translate.instant(successKey) as string, VALIDATION_TYPE);
          this.getFullMeter(false);
        }
      });
    }
  }

  toDeactivate(): void {
    const meter = this.meter();
    if (!meter) return;
    this.ref = this.dialogService.open(MeterDeactivation, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      header: this.translate.instant('METER.FULL.METER_DEACTIVATE_HEADER') as string,
      data: {
        ean: meter.EAN,
        meter,
      },
    });
    if (this.ref) {
      this.ref.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((response) => {
        if (response) {
          this.snackbar.openSnackBar(
            this.translate.instant('METER.FULL.METER_DEACTIVATED_SUCCESS_LABEL') as string,
            VALIDATION_TYPE,
          );
          this.getFullMeter(false);
        }
      });
    }
  }

  protected readonly MeterStatus = MeterDataStatus;
}
