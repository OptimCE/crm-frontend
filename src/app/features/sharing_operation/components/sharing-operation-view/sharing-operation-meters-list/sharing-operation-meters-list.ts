import { Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Table, TableLazyLoadEvent, TableModule, TablePageEvent } from 'primeng/table';
import { PartialMeterDTO } from '../../../../../shared/dtos/meter.dtos';
import { Pagination } from '../../../../../core/dtos/api.response';
import {
  PatchMeterToSharingOperationDTO,
  SharingOperationMetersQuery,
  SharingOperationMetersQueryType,
} from '../../../../../shared/dtos/sharing_operation.dtos';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { SharingOperationService } from '../../../../../shared/services/sharing_operation.service';
import { Button } from 'primeng/button';
import { FormsModule } from '@angular/forms';
import { Select } from 'primeng/select';
import { Tag } from 'primeng/tag';
import { AddressPipe } from '../../../../../shared/pipes/address/address-pipe';
import { Toast } from 'primeng/toast';
import { ConfirmPopup } from 'primeng/confirmpopup';
import { DatePicker } from 'primeng/datepicker';
import { MeterDataStatus } from '../../../../../shared/types/meter.types';
import { ConfirmationService, MessageService } from 'primeng/api';
import { DialogService } from 'primeng/dynamicdialog';
import {
  RecordDateDialog,
  RecordDateDialogData,
} from '../../../../../shared/components/record-date-dialog/record-date-dialog';
import { ErrorMessageHandler } from '../../../../../shared/services-ui/error.message.handler';
import { extractApiErrorMessage } from '../../../../../shared/utils/api-error.utils';
import { Router } from '@angular/router';
import { SharingOperationMeterEventService } from '../sharing-operation.meter.subjet';
import { InputGroup } from 'primeng/inputgroup';
import { InputGroupAddonModule } from 'primeng/inputgroupaddon';
import { DebouncedPInputComponent } from '../../../../../shared/components/debounced-p-input/debounced-p-input.component';
import { fromLocalDateString, toLocalDateString } from '../../../../../shared/utils/date.utils';
import { Message } from 'primeng/message';
import { Subscription } from 'rxjs';
import { LocaleDatePipe } from '../../../../../shared/pipes/locale-format/locale-format-pipes';
import { entryDateNotice } from '../../../../../shared/utils/meter-timeline.utils';
import { translatedOptions } from '../../../../../shared/utils/translated-options.utils';
import { MeterStatusComponent } from '../../../../../shared/components/regulatory-badge/meter-status';
import { drivesStatus } from '../../../../../shared/components/regulatory-badge/regulatory-badge.format';
import {
  meterRegulatoryStatusOn,
  operationRegulatoryStatus,
  plannedRowStatus,
  regulatoryKey,
} from '../../../../../shared/components/regulatory-badge/operation-regulatory-status';
import {
  RegulatoryStatus,
  RegulatoryStatusDTO,
  RegulatorySubjectType,
} from '../../../../../shared/dtos/regulatory-status.dtos';

@Component({
  selector: 'app-sharing-operation-meters-list',
  imports: [
    Message,
    LocaleDatePipe,
    TableModule,
    Button,
    TranslatePipe,
    FormsModule,
    Select,
    Tag,
    AddressPipe,
    Toast,
    ConfirmPopup,
    DatePicker,
    InputGroup,
    InputGroupAddonModule,
    DebouncedPInputComponent,
    MeterStatusComponent,
  ],
  templateUrl: './sharing-operation-meters-list.html',
  styleUrl: './sharing-operation-meters-list.css',
  providers: [DialogService, ConfirmationService, MessageService, ErrorMessageHandler],
})
export class SharingOperationMetersList implements OnInit {
  readonly id_sharing = input.required<number>();
  readonly type = input.required<SharingOperationMetersQueryType>();
  private destroyRef = inject(DestroyRef);
  private translate = inject(TranslateService);
  private sharingOperationService = inject(SharingOperationService);
  private errorHandler = inject(ErrorMessageHandler);
  private confirmationService = inject(ConfirmationService);
  private routing = inject(Router);
  private meterEventService = inject(SharingOperationMeterEventService);
  private dialogService = inject(DialogService);

  readonly metersPartialList = signal<PartialMeterDTO[]>([]);
  /**
   * What the regulator authorised (espace administratif): shown in place of the
   * CRM's own status for a meter its procedure tracks.
   */
  readonly regulatory = operationRegulatoryStatus(() => this.id_sharing());
  private readonly regulatoryOn = meterRegulatoryStatusOn();
  /** The list of rows to come shows comebacks too, of meters the operation holds today. */
  private readonly plannedStatus = plannedRowStatus(
    () => this.id_sharing(),
    () => (this.type() === SharingOperationMetersQueryType.FUTURE ? this.metersPartialList() : []),
    this.regulatory,
  );
  private openingDate?: Subscription;
  readonly loading = signal<boolean>(true);
  readonly pagination = signal<Pagination>({ total: 0, total_pages: 0, page: 0, limit: 0 });
  readonly filter = signal<Omit<SharingOperationMetersQuery, 'type'>>({
    page: 1,
    limit: 10,
  });
  readonly currentPageReportTemplate = signal<string>('');
  readonly textChangeStatusMeter = signal<string>('');
  readonly dateStartMeter = signal<Date | string | null>(null);

  // Filter signals
  readonly searchField = signal<string>('EAN');
  readonly searchText = signal<string>('');
  readonly statusFilter = signal<MeterDataStatus | null>(null);
  // PAST tab range filter (start_date_from .. end_date_to).
  readonly pastStartDate = signal<Date | null>(null);
  readonly pastEndDate = signal<Date | null>(null);
  // FUTURE tab snapshot date.
  readonly futureAt = signal<Date | null>(null);
  readonly hasActiveFilters = computed(
    () =>
      !!this.searchText() ||
      this.statusFilter() !== null ||
      this.pastStartDate() !== null ||
      this.pastEndDate() !== null ||
      this.futureAt() !== null,
  );
  readonly QueryType = SharingOperationMetersQueryType;
  readonly firstRow = computed(() => (this.pagination().page - 1) * this.pagination().limit);
  readonly showPaginator = computed(() => this.pagination().total_pages > 1);

  readonly searchFieldOptions = translatedOptions([
    { label: 'SHARING_OPERATION.VIEW.METER.INFORMATIONS.EAN_LABEL', value: 'EAN' },
    {
      label: 'SHARING_OPERATION.VIEW.METER.INFORMATIONS.METER_NUMBER_LABEL',
      value: 'meter_number',
    },
    { label: 'SHARING_OPERATION.VIEW.ADDRESS.STREET_NAME_LABEL', value: 'street' },
    { label: 'SHARING_OPERATION.VIEW.ADDRESS.CITY_LABEL', value: 'city' },
  ]);

  readonly statusOptions = translatedOptions([
    {
      label: 'SHARING_OPERATION.VIEW.METER.STATUS.ACTIVATED_LABEL',
      value: MeterDataStatus.ACTIVE,
      severity: 'success' as const,
    },
    {
      label: 'SHARING_OPERATION.VIEW.METER.STATUS.DEACTIVATED_LABEL',
      value: MeterDataStatus.INACTIVE,
      severity: 'danger' as const,
    },
    {
      label: 'SHARING_OPERATION.VIEW.METER.STATUS.WAITING_FOR_GRD_ACCEPTANCE_LABEL',
      value: MeterDataStatus.WAITING_GRD,
      severity: 'warn' as const,
    },
    {
      label: 'SHARING_OPERATION.VIEW.METER.STATUS.WAITING_FOR_MANAGER_ACCEPTANCE_LABEL',
      value: MeterDataStatus.WAITING_MANAGER,
      severity: 'warn' as const,
    },
  ]);

  ngOnInit(): void {
    this.meterEventService.meterAdded$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((): void => this.loadMetersSharingOperation());
  }

  private loadMetersSharingOperation(): void {
    this.loading.set(true);
    this.sharingOperationService
      .getSharingOperationMetersList(this.id_sharing(), this.type(), this.filter())
      .subscribe({
        next: (response) => {
          if (response) {
            this.metersPartialList.set(response.data as PartialMeterDTO[]);
            this.pagination.set(response.pagination);
            this.updatePaginationTranslation();
            this.loading.set(false);
          }
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
          this.loading.set(false);
        },
      });
  }

  applyFilters(): void {
    const current: Omit<SharingOperationMetersQuery, 'type'> = {
      page: 1,
      limit: this.filter().limit,
    };
    const text = this.searchText();
    if (text) {
      const field = this.searchField();
      if (field === 'EAN') current.EAN = text;
      else if (field === 'meter_number') current.meter_number = text;
      else if (field === 'street') current.street = text;
      else if (field === 'city') current.city = text;
    }
    const status = this.statusFilter();
    if (status !== null) current.status = status;
    // PAST tab range filter — only meaningful when type === PAST.
    if (this.type() === SharingOperationMetersQueryType.PAST) {
      const from = this.pastStartDate();
      const to = this.pastEndDate();
      if (from) current.start_date_from = toLocalDateString(from);
      if (to) current.end_date_to = toLocalDateString(to);
    }
    // FUTURE tab snapshot date — only meaningful when type === FUTURE.
    if (this.type() === SharingOperationMetersQueryType.FUTURE) {
      const at = this.futureAt();
      if (at) current.future_at = toLocalDateString(at);
    }
    this.filter.set(current);
    this.loadMetersSharingOperation();
  }

  onSearchTextChange(query: string): void {
    this.searchText.set(query);
    this.applyFilters();
  }

  onSearchFieldChange(): void {
    if (this.searchText()) this.applyFilters();
  }

  onStatusFilterChange(status: MeterDataStatus | null): void {
    this.statusFilter.set(status);
    this.applyFilters();
  }

  protected lazyLoadMeter($event: TableLazyLoadEvent): void {
    const current: Omit<SharingOperationMetersQuery, 'type'> = { ...this.filter() };
    if ($event.first !== undefined && $event.rows !== undefined) {
      current.page = $event.rows ? $event.first / $event.rows + 1 : 1;
    }
    if (current.page < 1) current.page = 1;
    this.filter.set(current);
    this.loadMetersSharingOperation();
  }

  updatePaginationTranslation(): void {
    this.translate
      .get('SHARING_OPERATION.VIEW.METER.PAGE_REPORT_TEMPLATE_METER_LABEL', {
        page: this.pagination().page,
        total_pages: this.pagination().total_pages,
        total: this.pagination().total,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translatedText: string) => {
        this.currentPageReportTemplate.set(translatedText);
      });
  }

  protected pageChange($event: TablePageEvent): void {
    const current: Omit<SharingOperationMetersQuery, 'type'> = { ...this.filter() };
    if ($event.rows) {
      current.page = ($event.first ?? 0) / $event.rows + 1;
    }
    this.filter.set(current);
    this.loadMetersSharingOperation();
  }

  clear(table: Table): void {
    table.clear();
    this.searchText.set('');
    this.searchField.set('EAN');
    this.statusFilter.set(null);
    this.pastStartDate.set(null);
    this.pastEndDate.set(null);
    this.futureAt.set(null);
    this.filter.set({ page: 1, limit: 10 });
    this.loadMetersSharingOperation();
  }

  openMeterChangeStatusPopup(event: Event, meter: PartialMeterDTO, action: number): void {
    event.stopPropagation();
    if (action == 1) {
      this.textChangeStatusMeter.set(
        this.translate.instant(
          'SHARING_OPERATION.VIEW.METER.CHANGE_STATUS_METER_STARTING_LABEL',
        ) as string,
      );
    } else if (action == 2) {
      this.textChangeStatusMeter.set(
        this.translate.instant(
          'SHARING_OPERATION.VIEW.METER.CHANGE_STATUS_METER_ENDING_LABEL',
        ) as string,
      );
    } else if (action == 3) {
      this.textChangeStatusMeter.set(
        this.translate.instant(
          'SHARING_OPERATION.VIEW.METER.CHANGE_STATUS_METER_WAITING_LABEL',
        ) as string,
      );
    }
    this.confirmationService.confirm({
      target: event.target as EventTarget,
      acceptIcon: 'pi pi-check',
      rejectIcon: 'pi pi-times',
      acceptLabel: this.translate.instant('COMMON.ACTIONS.VALIDATE') as string,
      rejectLabel: this.translate.instant('COMMON.ACTIONS.CANCEL') as string,
      accept: () => {
        if (action == 1) {
          this.approveMeter(meter);
        } else if (action == 2) {
          this.removeMeter(meter);
        } else if (action == 3) {
          this.putMeterToWaiting(meter);
        }
      },
    });
  }

  private resolvePickedDate(value: Date | string | null): string {
    if (!value) return toLocalDateString(new Date());
    return toLocalDateString(value instanceof Date ? value : new Date(value));
  }

  approveMeter(meter: PartialMeterDTO): void {
    const patchedMeterStatus: PatchMeterToSharingOperationDTO = {
      date: this.resolvePickedDate(this.dateStartMeter()),
      id_meter: meter.EAN,
      id_sharing: this.id_sharing(),
      status: MeterDataStatus.ACTIVE,
    };

    this.sharingOperationService
      .patchMeterStatus(patchedMeterStatus)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.loadMetersSharingOperation();
          }
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });

    this.dateStartMeter.set(null);
  }

  /**
   * Takes the meter out of the operation from the picked date: the soft remove
   * (`DELETE /:id/meter` with a date), which ends its participation and files
   * the removal with the procedures. A status PATCH cannot remove (INACTIVE is
   * refused there, 75005), which this button sent until 2026-11-01.
   */
  removeMeter(meter: PartialMeterDTO): void {
    this.sharingOperationService
      .deleteMeterFromSharingOperation(this.id_sharing(), {
        id_meter: meter.EAN,
        id_sharing: this.id_sharing(),
        date: this.resolvePickedDate(this.dateStartMeter()),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.loadMetersSharingOperation();
          }
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });

    this.dateStartMeter.set(null);
  }

  putMeterToWaiting(meter: PartialMeterDTO): void {
    const patchedMeterStatus: PatchMeterToSharingOperationDTO = {
      date: this.resolvePickedDate(this.dateStartMeter()),
      id_meter: meter.EAN,
      id_sharing: this.id_sharing(),
      status: MeterDataStatus.WAITING_GRD,
    };
    this.sharingOperationService
      .patchMeterStatus(patchedMeterStatus)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.loadMetersSharingOperation();
          }
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
        },
      });

    this.dateStartMeter.set(null);
  }

  /**
   * True when the row's MeterData has not yet started — only such rows can be moved or
   * hard-deleted. The backend says so, by its own (Belgian) day: it names the record only then.
   */
  isFutureRow(meter: PartialMeterDTO): boolean {
    return meter.id_meter_data !== undefined;
  }

  /** Moves a never-started future row to another start date. */
  openChangeDateDialog(event: Event, meter: PartialMeterDTO): void {
    event.stopPropagation();
    const { EAN: ean, id_meter_data, start_date, end_date } = meter;
    if (id_meter_data === undefined || !start_date) return;
    // On the row's own first day: the list reads today, when the meter may be on an earlier stay.
    this.openingDate?.unsubscribe();
    this.openingDate = this.regulatoryOn(ean, start_date)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((statusIn) => {
        const notice = entryDateNotice(statusIn(this.id_sharing()));
        this.openDateDialog({
          ean,
          id_meter_data,
          start_date,
          end_date,
          notices: notice ? [notice] : [],
        });
      });
  }

  private openDateDialog(data: RecordDateDialogData): void {
    const ref = this.dialogService.open(RecordDateDialog, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '420px',
      breakpoints: { '640px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant('SHARING_OPERATION.VIEW.METER.CHANGE_DATE_HEADER') as string,
      data,
    });
    ref?.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved: unknown) => {
      if (saved) this.loadMetersSharingOperation();
    });
  }

  /**
   * Hard-delete a never-started future row: removes the MeterData record and reopens the
   * predecessor record's end_date if it was closed by this row's creation.
   */
  hardDeleteMeter(event: Event, meter: PartialMeterDTO): void {
    event.stopPropagation();
    this.confirmationService.confirm({
      target: event.target as EventTarget,
      acceptIcon: 'pi pi-check',
      rejectIcon: 'pi pi-times',
      acceptLabel: this.translate.instant('COMMON.ACTIONS.VALIDATE') as string,
      rejectLabel: this.translate.instant('COMMON.ACTIONS.CANCEL') as string,
      message: this.translate.instant(
        'SHARING_OPERATION.VIEW.METER.HARD_DELETE_CONFIRM_LABEL',
      ) as string,
      accept: () => {
        this.sharingOperationService
          .deleteMeterFromSharingOperation(this.id_sharing(), {
            id_meter: meter.EAN,
            id_sharing: this.id_sharing(),
            hard_delete: true,
          })
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (response) => {
              if (response) {
                this.loadMetersSharingOperation();
              }
            },
            error: (error: unknown) => {
              this.errorHandler.handleError(extractApiErrorMessage(error));
            },
          });
      },
    });
  }

  onRowClick(meter: PartialMeterDTO): void {
    void this.routing.navigate(['/meters/' + meter.EAN]);
  }

  public MeterStatus = MeterDataStatus;

  /**
   * Whether the CRM's own status is the manager's to set here: false while the
   * meter's procedure drives it (the approve and waiting buttons are hidden;
   * crm-backend would refuse them, 409).
   */
  handSet(ean: string): boolean {
    return !drivesStatus(this.regulatoryOf(ean));
  }

  /** What a row shows: where the meter stands today, or on the row's first day for a comeback. */
  statusOfRow(meter: PartialMeterDTO): RegulatoryStatusDTO | undefined {
    return this.type() === SharingOperationMetersQueryType.FUTURE
      ? this.plannedStatus(meter)
      : this.regulatoryOf(meter.EAN);
  }

  /** Where the meter stands in the operation today. */
  regulatoryOf(ean: string): RegulatoryStatusDTO | undefined {
    return this.regulatory().get(regulatoryKey(RegulatorySubjectType.METER, ean));
  }

  /**
   * The meters shown that the GRD no longer counts in the sharing (the end of
   * the sharing in force, or a removal whose CRM date is later): the CRM's
   * membership stays the manager's to change, so the list says so. Null when
   * there are none on this page, or this is not the list of current meters.
   */
  readonly ended = computed<{ count: number; since: Date | null } | null>(() => {
    if (this.type() !== SharingOperationMetersQueryType.NOW) return null;
    const rows = this.metersPartialList()
      .map((meter) => this.regulatoryOf(meter.EAN))
      .filter((row) => row?.regulatory_status === RegulatoryStatus.ENDED);
    if (rows.length === 0) return null;
    const lastDays = rows
      .map((row) => fromLocalDateString(row?.valid_to))
      .filter((day): day is Date => day !== null);
    const since =
      lastDays.length > 0
        ? new Date(Math.min(...lastDays.map((day) => day.getTime())) + 24 * 60 * 60 * 1000)
        : null;
    return { count: rows.length, since };
  });
}
