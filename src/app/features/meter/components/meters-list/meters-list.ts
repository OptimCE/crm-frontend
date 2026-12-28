import { Component, computed, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  MeterMapQuery,
  MeterPartialQuery,
  PartialMeterDTO,
} from '../../../../shared/dtos/meter.dtos';
import { DialogService, DynamicDialogRef } from 'primeng/dynamicdialog';
import { Pagination } from '../../../../core/dtos/api.response';
import { MeterService } from '../../../../shared/services/meter.service';
import { ActivatedRoute, Router } from '@angular/router';
import { SnackbarNotification } from '../../../../shared/services-ui/snackbar.notifcation.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MeterDataStatus } from '../../../../shared/types/meter.types';
import { MeterCreation } from '../meter-creation/meter-creation';
import { VALIDATION_TYPE } from '../../../../core/dtos/notification';
import { Table, TableLazyLoadEvent, TableModule, TablePageEvent } from 'primeng/table';
import { AddressPipe } from '../../../../shared/pipes/address/address-pipe';
import { Button } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { FormsModule } from '@angular/forms';
import { Select } from 'primeng/select';
import { MemberPartialPipe } from '../../../../shared/pipes/member-partial/member-partial-pipe';
import { HeaderPage } from '../../../../layout/header-page/header-page';
import { InputGroup } from 'primeng/inputgroup';
import { InputGroupAddonModule } from 'primeng/inputgroupaddon';
import { DebouncedPInputComponent } from '../../../../shared/components/debounced-p-input/debounced-p-input.component';
import { ViewToggle } from '../../../../shared/components/view-toggle/view-toggle';
import { MetersMap } from './meters-map/meters-map';
import type { MapViewMode } from '../../../../shared/components/map/map.types';
import { translatedOptions } from '../../../../shared/utils/translated-options.utils';
import { MeterStatusComponent } from '../../../../shared/components/regulatory-badge/meter-status';
import {
  meterInOperationKey,
  metersRegulatoryStatus,
} from '../../../../shared/components/regulatory-badge/operation-regulatory-status';
import { RegulatoryStatusDTO } from '../../../../shared/dtos/regulatory-status.dtos';

@Component({
  selector: 'app-meters-list',
  standalone: true,
  imports: [
    TableModule,
    AddressPipe,
    MemberPartialPipe,
    Button,
    TagModule,
    FormsModule,
    TranslatePipe,
    Select,
    HeaderPage,
    InputGroup,
    InputGroupAddonModule,
    DebouncedPInputComponent,
    ViewToggle,
    MetersMap,
    MeterStatusComponent,
  ],
  templateUrl: './meters-list.html',
  styleUrl: './meters-list.css',
  providers: [DialogService],
})
export class MetersList {
  private metersService = inject(MeterService);
  private routing = inject(Router);
  private route = inject(ActivatedRoute);
  private dialogService = inject(DialogService);
  private snackbar = inject(SnackbarNotification);
  private translate = inject(TranslateService);
  private destroyRef = inject(DestroyRef);

  ref?: DynamicDialogRef | null;

  readonly metersPartialList = signal<PartialMeterDTO[]>([]);
  /**
   * The procedures' status of the visible page's meters (espace administratif),
   * each in its current operation: shown in place of the CRM's own status.
   */
  private readonly regulatory = metersRegulatoryStatus(() =>
    this.metersPartialList()
      .filter((meter) => !!meter.sharing_operation)
      .map((meter) => meter.EAN),
  );
  readonly filter = signal<MeterPartialQuery>({ page: 1, limit: 10 });
  readonly paginationInfo = signal<Pagination>(new Pagination(1, 10, 0, 1));
  readonly currentPageReportTemplate = signal('');
  readonly loading = signal(true);

  // Filter signals
  readonly searchField = signal<string>('EAN');
  readonly searchText = signal<string>('');
  readonly statusFilter = signal<MeterDataStatus | null>(null);
  /**
   * Holder to restrict the list to, arriving as `?holder_id=`.
   *
   * The backend parameter is `holder_id` and it matches the member on the
   * meter_data row in force, so this is "meters this member currently holds".
   */
  readonly holderFilter = signal<number | null>(null);
  /** Incomplete meters only (true), complete ones only (false), or all of them. */
  readonly incompleteFilter = signal<boolean | null>(null);
  /** The `incomplete` parameter the list last followed, so that other emissions leave the filter alone. */
  private linkedIncomplete: boolean | null = null;
  readonly hasActiveFilters = computed(
    () =>
      !!this.searchText() ||
      this.statusFilter() !== null ||
      this.holderFilter() !== null ||
      this.incompleteFilter() !== null,
  );
  readonly firstRow = computed(
    () => (this.paginationInfo().page - 1) * this.paginationInfo().limit,
  );
  readonly showPaginator = computed(() => this.paginationInfo().total_pages > 1);

  /** List or map, mirrored in `?view=` so a map link can be shared. */
  readonly view = signal<MapViewMode>('list');

  /**
   * Filters for the map, without pagination — the map is capped, not paged.
   */
  readonly mapQuery = computed<MeterMapQuery>(() => {
    const { page: _page, limit: _limit, ...rest } = this.filter();
    return rest;
  });

  /**
   * Guards the deep-link subscription against re-applying filters when only
   * `?view=` changed. `setView` navigates, which re-fires that subscription,
   * and `applyFilters` resets to page 1 — so without this a user on page 3 who
   * flipped to the map and back would silently land on page 1.
   */
  private lastAppliedParams = '';

  readonly searchFieldOptions = translatedOptions([
    { label: 'METER.INFORMATIONS.EAN_LABEL', value: 'EAN' },
    { label: 'METER.INFORMATIONS.METER_NUMBER_LABEL', value: 'meter_number' },
    { label: 'COMMON.ADDRESS', value: 'street' },
  ]);

  readonly recordOptions = translatedOptions([
    { label: 'METER.LIST.RECORD.INCOMPLETE_LABEL', value: true },
    { label: 'METER.LIST.RECORD.COMPLETE_LABEL', value: false },
  ]);

  readonly statusOptions = translatedOptions([
    {
      label: 'METER.STATUS.ACTIVE_LABEL',
      value: MeterDataStatus.ACTIVE,
      severity: 'success' as const,
    },
    {
      label: 'METER.STATUS.INACTIVE_LABEL',
      value: MeterDataStatus.INACTIVE,
      severity: 'danger' as const,
    },
    {
      label: 'METER.STATUS.WAITING_GRD_LABEL',
      value: MeterDataStatus.WAITING_GRD,
      severity: 'warn' as const,
    },
    {
      label: 'METER.STATUS.WAITING_MANAGER_LABEL',
      value: MeterDataStatus.WAITING_MANAGER,
      severity: 'warn' as const,
    },
  ]);

  constructor() {
    this.destroyRef.onDestroy(() => this.ref?.destroy());
    this.updatePaginationTranslation();

    // Deep links land here: `/meters?holder_id=4` from a member, and
    // `/meters?status=3` from the dashboard readiness tile. The table's `[lazy]`
    // binding fires its own first load, so this subscription both seeds the
    // filters and reloads with them applied.
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const holder = Number(params.get('holder_id'));
      this.holderFilter.set(Number.isInteger(holder) && holder > 0 ? holder : null);

      // Narrowed against the real options rather than cast blindly: `?status=`
      // is caller-supplied and an unknown value must fall back to "no filter",
      // not to a status the backend will reject.
      const status = Number(params.get('status'));
      const known = this.statusOptions().find((option) => (option.value as number) === status);
      this.statusFilter.set(known ? known.value : null);

      // `/meters?incomplete=true` from the dashboard's readiness row: the same rule as its count.
      // Followed only when the link itself changes: switching to the map re-fires this without the
      // parameter, and must not blank a filter the user chose in the select.
      const incomplete = params.get('incomplete') === 'true' ? true : null;
      const linkChanged = incomplete !== this.linkedIncomplete;
      if (linkChanged) {
        this.linkedIncomplete = incomplete;
        this.incompleteFilter.set(incomplete);
      }

      this.view.set(params.get('view') === 'map' ? 'map' : 'list');

      const signature = `${String(this.holderFilter())}|${String(this.statusFilter())}`;
      if (signature !== this.lastAppliedParams || linkChanged) {
        this.lastAppliedParams = signature;
        this.applyFilters();
      }
    });
  }

  updatePaginationTranslation(): void {
    const pagination = this.paginationInfo();
    this.translate
      .get('METER.LIST.PAGE_REPORT_TEMPLATE_METER_LABEL', {
        page: pagination.page,
        total_pages: pagination.total_pages,
        total: pagination.total,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translatedText: string) => {
        this.currentPageReportTemplate.set(translatedText);
      });
  }

  loadMeters(): void {
    this.loading.set(true);
    this.metersService
      .getMetersList(this.filter())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.metersPartialList.set(response.data as PartialMeterDTO[]);
            this.paginationInfo.set(response.pagination);
            this.updatePaginationTranslation();
          } else {
            console.error('Error fetching meters partial list');
          }
          this.loading.set(false);
        },
        error: (_error) => {
          this.loading.set(false);
          console.error('Error fetching meters partial list');
        },
      });
  }

  applyFilters(): void {
    const current: MeterPartialQuery = { page: 1, limit: this.filter().limit };
    const text = this.searchText();
    if (text) {
      const field = this.searchField();
      if (field === 'EAN') {
        current.EAN = text;
      } else if (field === 'meter_number') {
        current.meter_number = text;
      } else if (field === 'street') {
        current.street = text;
      }
    }
    const status = this.statusFilter();
    if (status !== null) {
      current.status = status;
    }
    // Rebuilt from scratch above, so the deep-linked holder has to be re-seeded
    // here or it would be dropped by the first search the user types.
    const holder = this.holderFilter();
    if (holder !== null) {
      current.holder_id = holder;
    }
    const incomplete = this.incompleteFilter();
    if (incomplete !== null) {
      current.incomplete = incomplete;
    }
    this.filter.set(current);
    this.loadMeters();
  }

  onSearchTextChange(query: string): void {
    this.searchText.set(query);
    this.applyFilters();
  }

  onSearchFieldChange(): void {
    if (this.searchText()) {
      this.applyFilters();
    }
  }

  onStatusFilterChange(status: MeterDataStatus | null): void {
    this.statusFilter.set(status);
    this.applyFilters();
  }

  onIncompleteFilterChange(incomplete: boolean | null): void {
    this.incompleteFilter.set(incomplete);
    this.applyFilters();
  }

  /** The API names what each meter lacks; an absent list means it was not evaluated. */
  protected isIncomplete(meter: PartialMeterDTO): boolean {
    return (meter.missing_fields?.length ?? 0) > 0;
  }

  onRowClick(meter: PartialMeterDTO): void {
    void this.routing.navigate(['/meters/' + meter.EAN]);
  }

  onAddMeter(): void {
    this.ref = this.dialogService.open(MeterCreation, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '700px',
      breakpoints: { '768px': '90vw', '640px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant('METER.LIST.ADD_METER_HEADER') as string,
    });
    if (this.ref) {
      this.ref.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((response) => {
        if (response) {
          this.snackbar.openSnackBar(
            this.translate.instant('METER.LIST.METER_ADDED_SUCCESSFULLY_LABEL') as string,
            VALIDATION_TYPE,
          );
          this.loadMeters();
        }
      });
    }
  }

  lazyLoadMeters($event: TableLazyLoadEvent): void {
    const current: MeterPartialQuery = { ...this.filter() };
    if ($event.first !== undefined && $event.rows !== undefined) {
      current.page = $event.rows ? $event.first / $event.rows + 1 : 1;
    }
    if (current.page < 1) {
      current.page = 1;
    }
    this.filter.set(current);
    this.loadMeters();
  }

  pageChange($event: TablePageEvent): void {
    const current: MeterPartialQuery = { ...this.filter() };
    current.page = ($event.first ?? 0) / ($event.rows ?? 10) + 1;
    this.filter.set(current);
    this.loadMeters();
  }

  setView(next: MapViewMode): void {
    void this.routing.navigate([], {
      relativeTo: this.route,
      // null removes the param entirely for the default view, so a shared
      // /meters link stays clean.
      queryParams: { view: next === 'map' ? 'map' : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /**
   * Resolved through a view query rather than a template ref: the clear button
   * lives in the filter toolbar, which is shared by both views, while `#dt`
   * only exists inside the list branch. The query is simply empty in map view.
   */
  private readonly table = viewChild<Table>('dt');

  clear(): void {
    this.table()?.clear();
    this.searchText.set('');
    this.searchField.set('EAN');
    this.statusFilter.set(null);
    this.holderFilter.set(null);
    this.incompleteFilter.set(null);
    this.filter.set({ page: 1, limit: 10 });
    this.loadMeters();
  }

  protected readonly MeterStatus = MeterDataStatus;

  /** The meter's episode in its current operation, if its procedure tracks it. */
  regulatoryOf(meter: PartialMeterDTO): RegulatoryStatusDTO | undefined {
    const operation = meter.sharing_operation?.id;
    return operation ? this.regulatory().get(meterInOperationKey(operation, meter.EAN)) : undefined;
  }
}
