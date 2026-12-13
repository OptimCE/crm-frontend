import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Button } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ConfirmationService, MessageService, PrimeTemplate } from 'primeng/api';
import { FormsModule } from '@angular/forms';
import { TableLazyLoadEvent, TableModule, TablePageEvent } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { Skeleton } from 'primeng/skeleton';
import { Avatar } from 'primeng/avatar';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ToastModule } from 'primeng/toast';
import { SplitButtonModule } from 'primeng/splitbutton';
import { ConfirmPopup } from 'primeng/confirmpopup';
import { DatePicker } from 'primeng/datepicker';
import { CardModule } from 'primeng/card';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ConsumptionUpload } from '../../../../shared/components/consumption-upload/consumption-upload';
import { ConsumptionCoverage } from '../../../../shared/components/consumption-coverage/consumption-coverage';
import { CheckboxModule } from 'primeng/checkbox';
import { Drawer } from 'primeng/drawer';
import { DialogService, DynamicDialogRef } from 'primeng/dynamicdialog';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import {
  SharingOperationDTO,
  SharingOperationKeyDTO,
  SharingOperationMetersQueryType,
  SharingOperationMunicipalityDTO,
} from '../../../../shared/dtos/sharing_operation.dtos';
import { MeterPartialQuery, PartialMeterDTO } from '../../../../shared/dtos/meter.dtos';
import { Pagination } from '../../../../core/dtos/api.response';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { CommunityServicesStore } from '../../../../core/services/community-services.store';
import { RegulatoryBadgeComponent } from '../../../../shared/components/regulatory-badge/regulatory-badge';
import {
  operationRegulatoryStatus,
  operationUnnotified,
  regulatoryKey,
} from '../../../../shared/components/regulatory-badge/operation-regulatory-status';
import {
  RegulatoryStatusDTO,
  RegulatorySubjectType,
} from '../../../../shared/dtos/regulatory-status.dtos';
import { SharingOperationService } from '../../../../shared/services/sharing_operation.service';
import { MeterService } from '../../../../shared/services/meter.service';
import { SnackbarNotification } from '../../../../shared/services-ui/snackbar.notifcation.service';
import { MeterDataStatus } from '../../../../shared/types/meter.types';
import { SharingOperationAddMeter } from '../sharing-operation-add-meter/sharing-operation-add-meter';
import {
  SharingOperationAddKey,
  SharingOperationAddKeyResult,
} from '../sharing-operation-add-key/sharing-operation-add-key';
import {
  ProximityBasis,
  SharingKeyStatus,
  SharingOperationType,
} from '../../../../shared/types/sharing_operation.types';
import { AddressPipe } from '../../../../shared/pipes/address/address-pipe';
import { withDistricts } from '../../../../shared/utils/sharing-operation-territory';
import { ERROR_TYPE, VALIDATION_TYPE } from '../../../../core/dtos/notification';
import { SharingOperationTypePipe } from '../../../../shared/pipes/sharing-operation-type/sharing-operation-type-pipe';
import { KeyPartialQuery } from '../../../../shared/dtos/key.dtos';
import { Tab, TabList, TabPanel, TabPanels, Tabs } from 'primeng/tabs';
import { MetersMap } from '../../../meter/components/meters-list/meters-map/meters-map';
import type { MeterMapQuery } from '../../../../shared/dtos/meter.dtos';
import { Tooltip } from 'primeng/tooltip';
import { SharingOperationMetersList } from './sharing-operation-meters-list/sharing-operation-meters-list';
import { SharingOperationMeterEventService } from './sharing-operation.meter.subjet';
import { ImportSharingOperationMeters } from '../../../../shared/components/import-sharing-operation-meters/import-sharing-operation-meters';
import {
  KeyCreationMode,
  KeyCreationModeDialog,
} from '../../../../shared/components/key-creation-mode-dialog/key-creation-mode-dialog';
import { BackArrow } from '../../../../layout/back-arrow/back-arrow';
import { SharingOperationConsumptionChart } from './sharing-operation-consumption-chart/sharing-operation-consumption-chart';
import { SharingOperationCreationUpdate } from '../sharing-operation-creation-update/sharing-operation-creation-update';
import { SharingOperationMunicipalitiesUpdate } from '../sharing-operation-municipalities-update/sharing-operation-municipalities-update';
import { LocaleDatePipe } from '../../../../shared/pipes/locale-format/locale-format-pipes';

@Component({
  selector: 'app-sharing-operation-view',
  standalone: true,
  imports: [
    InputTextModule,
    PrimeTemplate,
    TableModule,
    TagModule,
    FormsModule,
    Skeleton,
    Avatar,
    RouterLink,
    LocaleDatePipe,
    ToastModule,
    SplitButtonModule,
    ConfirmPopup,
    DatePicker,
    CardModule,
    TranslatePipe,
    ConsumptionUpload,
    ConsumptionCoverage,
    CheckboxModule,
    Drawer,
    SharingOperationTypePipe,
    AddressPipe,
    Button,
    Tabs,
    MetersMap,
    TabList,
    Tab,
    SharingOperationMetersList,
    RegulatoryBadgeComponent,
    TabPanel,
    TabPanels,
    BackArrow,
    SharingOperationConsumptionChart,
    Tooltip,
  ],
  templateUrl: './sharing-operation-view.html',
  styleUrl: './sharing-operation-view.css',
  providers: [DialogService, ConfirmationService, MessageService, ErrorMessageHandler],
})
export class SharingOperationView implements OnInit {
  private sharingOperationService = inject(SharingOperationService);
  /** Gates the cross-module links in the template. Synchronous, no extra request. */
  protected readonly services = inject(CommunityServicesStore);
  private routing = inject(Router);
  private route = inject(ActivatedRoute);
  private metersService = inject(MeterService);
  private dialogService = inject(DialogService);
  private confirmationService = inject(ConfirmationService);
  private snackbar = inject(SnackbarNotification);
  private errorHandler = inject(ErrorMessageHandler);
  private translate = inject(TranslateService);
  private meterEventService = inject(SharingOperationMeterEventService);
  private destroyRef = inject(DestroyRef);

  readonly isLoading = signal<boolean>(true);
  readonly hasError = signal<boolean>(false);
  readonly togglingVisibility = signal<boolean>(false);
  readonly id = signal<number>(0);

  /**
   * Which meters tab is open. Tracked explicitly so the map tab can be
   * `@if`-gated: p-tabpanel keeps `hidden` on a deactivated panel and latches
   * `hasBeenRendered`, so a map left inside one would sit at 0x0 with a live
   * WebGL context for the rest of the page's life.
   */
  readonly meterTab = signal<number>(1);

  /** The operation's current perimeter, as map filters. */
  readonly mapQuery = computed<MeterMapQuery>(() => ({ sharing_operation_id: this.id() }));
  readonly sharingOperation = signal<SharingOperationDTO | undefined>(undefined);
  /** The espace administratif's view of the operation: its keys' badges, what is still to notify. */
  readonly regulatory = operationRegulatoryStatus(() => this.id() || null);
  readonly unnotified = operationUnnotified(() => this.id() || null);
  readonly SubjectType = RegulatorySubjectType;
  readonly sharingOperationKeys = signal<SharingOperationKeyDTO[]>([]);
  readonly loadingSharingOperationKeys = signal<boolean>(true);
  readonly paginationSharingOperationKey = signal<Pagination>({
    total: 0,
    total_pages: 0,
    page: 0,
    limit: 0,
  });
  readonly filterSharingOperationKey = signal<KeyPartialQuery>({ page: 1, limit: 10 });
  readonly paginationMetersInfo = signal<Pagination>(new Pagination(1, 10, 0, 1));
  readonly statutCategory = signal<{ value: MeterDataStatus; label: string }[]>([]);
  ref?: DynamicDialogRef | null;
  readonly sidebarHistoryKey = signal<boolean>(false);
  readonly dateStartApproved = signal<Date | null>(null);
  readonly currentPageReportTemplate = signal<string>('');
  readonly metersCharts = signal<PartialMeterDTO[]>([]);
  readonly selectedMeterCharts = signal<boolean[]>([]);
  readonly coverageReload = signal<number>(0);

  protected readonly SharingOperationType = SharingOperationType;

  readonly hasKey = computed(() => !!this.sharingOperation()?.key?.key);

  municipalityWithDistricts(m: SharingOperationMunicipalityDTO): string {
    return withDistricts(m.fr_name, m.districts);
  }

  proximityBasisKey(basis: ProximityBasis): string {
    return `SHARING_OPERATION.TERRITORY.BASIS.${ProximityBasis[basis]}`;
  }
  readonly hasWaitingKey = computed(() => !!this.sharingOperation()?.key_waiting_approval);

  keyRegulatory(id_key: number): RegulatoryStatusDTO | undefined {
    return this.regulatory().get(regulatoryKey(RegulatorySubjectType.KEY, id_key));
  }

  ngOnInit(): void {
    this.isLoading.set(true);
    const idParam = this.route.snapshot.paramMap.get('id') ?? '';
    if (idParam === '') {
      void this.routing.navigate(['//members/sharing/']);
      return;
    }
    this.id.set(+idParam);
    if (this.id()) {
      this.loadOperationSharing();
      this.setupStatusCategory();
      this.updatePaginationTranslation();
      this.loadAllMeters();
      this.reopenAddKeyAfterCreation();
    }
  }

  /**
   * Coming back from key creation (`?add_key=1&key_name=…`), reopen the add-key dialog filtered on
   * the key that was just created, so it can be attached without hunting for it in the list.
   *
   * The params are stripped afterwards so refreshing the page does not reopen the dialog.
   */
  private reopenAddKeyAfterCreation(): void {
    const params = this.route.snapshot.queryParamMap;
    if (params.get('add_key') !== '1') return;

    const keyName = params.get('key_name') ?? undefined;
    void this.routing
      .navigate([], {
        relativeTo: this.route,
        queryParams: {},
        replaceUrl: true,
      })
      .then(() => this.editKey(keyName));
  }

  updatePaginationTranslation(): void {
    this.translate
      .get('SHARING_OPERATION.VIEW.METER.PAGE_REPORT_TEMPLATE_METER_LABEL', {
        page: this.paginationMetersInfo().page,
        total_pages: this.paginationMetersInfo().total_pages,
        total: this.paginationMetersInfo().total,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translatedText: string) => {
        this.currentPageReportTemplate.set(translatedText);
      });
  }
  setupStatusCategory(): void {
    this.translate
      .get([
        'SHARING_OPERATION.VIEW.METER.STATUS.ACTIVATED_LABEL',
        'SHARING_OPERATION.VIEW.METER.STATUS.DEACTIVATED_LABEL',
        'SHARING_OPERATION.VIEW.METER.STATUS.WAITING_FOR_GRD_ACCEPTANCE_LABEL',
        'SHARING_OPERATION.VIEW.METER.STATUS.WAITING_FOR_MANAGER_ACCEPTANCE_LABEL',
        'SHARING_OPERATION.VIEW.CHART.X_TITLE_DATE',
        'SHARING_OPERATION.VIEW.CHART.Y_TITLE_CONSUMPTION',
        'SHARING_OPERATION.VIEW.CHART.CONSUMPTION_SHARED_LABEL',
        'SHARING_OPERATION.VIEW.CHART.CONSUMPTION_NET_LABEL',
        'SHARING_OPERATION.VIEW.CHART.INJECTION_NET_LABEL',
        'SHARING_OPERATION.VIEW.CHART.INJECTION_SHARED_LABEL',
        'SHARING_OPERATION.VIEW.METER.ADD_METERS_HEADER',
        'SHARING_OPERATION.VIEW.METER.METER_ADDED_SUCCESSFULLY_LABEL',
        'SHARING_OPERATION.VIEW.KEY.MODIFY_KEY_HEADER',
        'SHARING_OPERATION.VIEW.KEY.KEY_MODIFIED_SUCCESSFULLY_LABEL',
        'SHARING_OPERATION.VIEW.METER.CHANGE_STATUS_METER_STARTING_LABEL',
        'SHARING_OPERATION.VIEW.METER.CHANGE_STATUS_METER_ENDING_LABEL',
        'SHARING_OPERATION.VIEW.METER.CHANGE_STATUS_METER_WAITING_LABEL',
        'SHARING_OPERATION.VIEW.CONSUMPTION_MONITORING.UPLOAD_SUCCESS_LABEL',
      ])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((translation: Record<string, string>) => {
        this.statutCategory.set([
          {
            value: MeterDataStatus.ACTIVE,
            label: translation['SHARING_OPERATION.VIEW.METER.STATUS.ACTIVATED_LABEL'],
          },
          {
            value: MeterDataStatus.INACTIVE,
            label: translation['SHARING_OPERATION.VIEW.METER.STATUS.DEACTIVATED_LABEL'],
          },
          {
            value: MeterDataStatus.WAITING_GRD,
            label:
              translation['SHARING_OPERATION.VIEW.METER.STATUS.WAITING_FOR_GRD_ACCEPTANCE_LABEL'],
          },
          {
            value: MeterDataStatus.WAITING_MANAGER,
            label:
              translation[
                'SHARING_OPERATION.VIEW.METER.STATUS.WAITING_FOR_MANAGER_ACCEPTANCE_LABEL'
              ],
          },
        ]);
      });
  }

  loadOperationSharing(showLoading = true): void {
    if (showLoading) {
      this.isLoading.set(true);
    }
    this.hasError.set(false);
    this.sharingOperationService
      .getSharingOperation(this.id())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.sharingOperation.set(response.data as SharingOperationDTO);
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
  toggleVisibility(): void {
    const op = this.sharingOperation();
    if (!op || this.togglingVisibility()) return;

    this.togglingVisibility.set(true);
    this.sharingOperationService
      .patchVisibility({
        id_sharing: op.id,
        is_public: !op.is_public,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.snackbar.openSnackBar(
              this.translate.instant(
                op.is_public
                  ? 'SHARING_OPERATION.VIEW.VISIBILITY.SET_PRIVATE_SUCCESS'
                  : 'SHARING_OPERATION.VIEW.VISIBILITY.SET_PUBLIC_SUCCESS',
              ) as string,
              VALIDATION_TYPE,
            );
            this.loadOperationSharing(false);
          } else {
            this.errorHandler.handleError();
          }
          this.togglingVisibility.set(false);
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
          this.togglingVisibility.set(false);
        },
      });
  }
  loadAllMeters(): void {
    try {
      const params: MeterPartialQuery = {
        sharing_operation_id: this.id(),
        page: 1,
        limit: 100,
      };
      this.metersService
        .getMetersList(params)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (response) => {
            if (response) {
              this.metersCharts.set(response.data as PartialMeterDTO[]);
              this.selectedMeterCharts.set(this.metersCharts().map((_) => false));
            } else {
              console.error('Error fetching meters partial list');
            }
          },
          error: (_error) => {
            console.error('Error fetching meters partial list');
          },
        });
    } catch (e) {
      console.error('Error fetching meters partial list ' + String(e));
    }
  }

  editOperation(): void {
    const op = this.sharingOperation();
    if (!op) return;
    this.ref = this.dialogService.open(SharingOperationCreationUpdate, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '640px',
      breakpoints: { '768px': '90vw', '480px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant('SHARING_OPERATION.VIEW.EDIT_HEADER') as string,
      data: { operation: op },
    });
    this.ref?.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((response) => {
      if (response) {
        this.snackbar.openSnackBar(
          this.translate.instant('SHARING_OPERATION.VIEW.UPDATE_SUCCESS_LABEL') as string,
          VALIDATION_TYPE,
        );
        this.loadOperationSharing(false);
      }
    });
  }

  editMunicipalities(): void {
    const op = this.sharingOperation();
    if (!op) return;
    this.ref = this.dialogService.open(SharingOperationMunicipalitiesUpdate, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '560px',
      breakpoints: { '768px': '90vw', '480px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant('SHARING_OPERATION.VIEW.EDIT_MUNICIPALITIES_HEADER') as string,
      data: {
        id: op.id,
        type: op.type,
        municipalities: op.municipalities,
        proximity_basis: op.proximity_basis,
      },
    });
    this.ref?.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((response) => {
      if (response) {
        this.snackbar.openSnackBar(
          this.translate.instant(
            'SHARING_OPERATION.VIEW.MUNICIPALITIES_UPDATED_SUCCESSFULLY_LABEL',
          ) as string,
          VALIDATION_TYPE,
        );
        this.loadOperationSharing(false);
      }
    });
  }

  addMeter(): void {
    this.ref = this.dialogService.open(SharingOperationAddMeter, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '960px',
      breakpoints: { '1024px': '90vw', '640px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant('SHARING_OPERATION.VIEW.METER.ADD_METERS_HEADER') as string,
      data: {
        id: this.id(),
        // For the warning about meters outside the operation's territory.
        operation: this.sharingOperation(),
      },
    });
    if (this.ref) {
      this.ref.onClose.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((response) => {
        if (response) {
          this.snackbar.openSnackBar(
            this.translate.instant(
              'SHARING_OPERATION.VIEW.METER.METER_ADDED_SUCCESSFULLY_LABEL',
            ) as string,
            VALIDATION_TYPE,
          );
          this.meterEventService.notifyMeterAdded();
        }
      });
    }
  }

  /**
   * Opens the "pick a key to attach" dialog.
   *
   * @param prefillName seeds the dialog's name filter — used when coming back from key creation,
   * so the key that was just created is the one listed.
   */
  editKey(prefillName?: string): void {
    this.ref = this.dialogService.open(SharingOperationAddKey, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '900px',
      breakpoints: { '1024px': '90vw', '640px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant('SHARING_OPERATION.VIEW.KEY.MODIFY_KEY_HEADER') as string,
      data: {
        id: this.id(),
        prefillName,
      },
    });
    if (this.ref) {
      this.ref.onClose
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((response: SharingOperationAddKeyResult) => {
          // The dialog closes with `true` when a key was attached, and with a `create` action when
          // the user asked for a brand-new key instead. Anything else is a plain dismissal.
          if (response === true) {
            this.snackbar.openSnackBar(
              this.translate.instant(
                'SHARING_OPERATION.VIEW.KEY.KEY_MODIFIED_SUCCESSFULLY_LABEL',
              ) as string,
              VALIDATION_TYPE,
            );
            this.loadOperationSharing();
          } else if (response && typeof response === 'object' && response.action === 'create') {
            this.newKey();
          }
        });
    }
  }

  revokeWaitingKey(): void {
    const waitingKey = this.sharingOperation()?.key_waiting_approval;
    if (waitingKey) {
      this.sharingOperationService
        .patchKeyStatus({
          id_key: waitingKey.key.id,
          id_sharing: this.id(),
          date: new Date(),
          status: SharingKeyStatus.REJECTED,
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (response) => {
            if (response) {
              this.loadOperationSharing();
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

  approveWaitingKey(): void {
    const waitingKey = this.sharingOperation()?.key_waiting_approval;
    const dateApproved = this.dateStartApproved();
    if (waitingKey && dateApproved) {
      this.sharingOperationService
        .patchKeyStatus({
          id_key: waitingKey.key.id,
          id_sharing: this.id(),
          date: dateApproved,
          status: SharingKeyStatus.APPROVED,
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (response) => {
            if (response) {
              if (this.ref) {
                this.ref.close(true);
              }
              this.loadOperationSharing();
            } else {
              this.errorHandler.handleError(response);
            }
          },
          error: (error) => {
            this.errorHandler.handleError(extractApiErrorMessage(error));
          },
        });
    } else {
      this.snackbar.openSnackBar(
        this.translate.instant('SHARING_OPERATION.VIEW.KEY.APPROVE_KEY_NO_DATE_ERROR') as string,
        ERROR_TYPE,
      );
    }
  }

  openDateApprovedKey(event: Event): void {
    this.dateStartApproved.set(new Date());
    this.confirmationService.confirm({
      target: event.target as EventTarget,
      acceptIcon: 'pi pi-check',
      rejectIcon: 'pi pi-times',
      acceptLabel: this.translate.instant('COMMON.ACTIONS.VALIDATE') as string,
      rejectLabel: this.translate.instant('COMMON.ACTIONS.CANCEL') as string,
      accept: () => {
        this.approveWaitingKey();
      },
    });
  }

  /**
   * Asks how the key should be built before asking which meters go in it — the same two modes the
   * keys list offers, so this page is not silently a shortcut to the full creator.
   */
  newKey(): void {
    this.ref = this.dialogService.open(KeyCreationModeDialog, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '34rem',
      styleClass: 'responsive-dialog',
      header: this.translate.instant('KEY.CREATE_MODE.HEADER') as string,
    });

    this.ref?.onClose
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((mode: KeyCreationMode | null) => {
        if (!mode) return;
        this.pickMetersForNewKey(mode);
      });
  }

  /** Picks the operation's meters, then opens the editor the user chose, pre-filled with them. */
  private pickMetersForNewKey(mode: KeyCreationMode): void {
    this.ref = this.dialogService.open(ImportSharingOperationMeters, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      header: this.translate.instant(
        'SHARING_OPERATION.VIEW.KEY.SELECT_METERS_NEW_KEY_HEADER',
      ) as string,
      width: '900px',
      breakpoints: { '1024px': '90vw', '640px': '100vw' },
      styleClass: 'responsive-dialog',
      data: { idSharing: this.id() },
    });

    this.ref?.onClose
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((selectedEANs: string[] | null) => {
        if (!selectedEANs?.length) return;
        // `returnUrl` brings the user back here once the key is saved, with the add-key dialog
        // reopened on the freshly created key. It is a query param rather than router state so it
        // survives the create round-trip — including the wizard's extra hop through the full
        // creator. `idSharing` keeps a later in-editor import scoped to this operation.
        void this.routing.navigate([mode === 'step' ? '/keys/add/step' : '/keys/add'], {
          queryParams: { returnUrl: `/sharing_operations/${this.id()}`, idSharing: this.id() },
          state: { consumers: selectedEANs },
        });
      });
  }

  /** Consumption data was uploaded — refresh the month-coverage grid. */
  onConsumptionUploaded(): void {
    // The uploader shows its own success toast and the service invalidates the
    // consumption cache; bump reloadKey so the coverage grid refetches.
    this.coverageReload.update((n) => n + 1);
  }

  protected readonly KeyStatus = SharingKeyStatus;
  protected readonly MeterStatus = MeterDataStatus;
  loadSharingOperationKey(): void {
    this.loadingSharingOperationKeys.set(true);
    this.sharingOperationService
      .getSharingOperationKeysList(this.id(), this.filterSharingOperationKey())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          if (response) {
            this.sharingOperationKeys.set(response.data as SharingOperationKeyDTO[]);
            this.paginationSharingOperationKey.set(response.pagination);
            this.loadingSharingOperationKeys.set(false);
          }
        },
        error: (error: unknown) => {
          this.errorHandler.handleError(extractApiErrorMessage(error));
          this.loadingSharingOperationKeys.set(false);
        },
      });
  }

  protected onPageSharingOperationKey($event: TablePageEvent): void {
    const current: KeyPartialQuery = { ...this.filterSharingOperationKey() };
    if ($event.rows) {
      current.page = ($event.first ?? 0) / $event.rows + 1;
    }
    this.filterSharingOperationKey.set(current);
    this.loadSharingOperationKey();
  }

  protected onLazyLoadSharingOperationKey($event: TableLazyLoadEvent): void {
    const current: KeyPartialQuery = { ...this.filterSharingOperationKey() };
    if ($event.first !== undefined && $event.rows !== undefined) {
      if ($event.rows) {
        current.page = $event.first / $event.rows + 1;
      } else {
        current.page = 1;
      }
    }
    this.filterSharingOperationKey.set(current);
    this.loadSharingOperationKey();
  }

  public SharingOperationMetersQueryType = SharingOperationMetersQueryType;
}
