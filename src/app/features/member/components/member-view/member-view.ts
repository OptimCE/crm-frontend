import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog } from 'primeng/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Button } from 'primeng/button';
import {
  CompanyDTO,
  IndividualDTO,
  MemberLinkDTO,
  MemberMissingField,
} from '../../../../shared/dtos/member.dtos';
import { PartialMeterDTO } from '../../../../shared/dtos/meter.dtos';
import { DialogService, DynamicDialogRef } from 'primeng/dynamicdialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { CommunityServicesStore } from '../../../../core/services/community-services.store';
import { MemberService } from '../../../../shared/services/member.service';
import { SnackbarNotification } from '../../../../shared/services-ui/snackbar.notifcation.service';
import {
  MemberCreationUpdate,
  MemberCreationUpdateData,
} from '../member-creation-update/member-creation-update';
import { VALIDATION_TYPE } from '../../../../core/dtos/notification';
import { InvitationService } from '../../../../shared/services/invitation.service';
import { MemberStatus, MemberType } from '../../../../shared/types/member.types';
import { MeterDataStatus } from '../../../../shared/types/meter.types';
import { Tag } from 'primeng/tag';
import { Skeleton } from 'primeng/skeleton';
import { Card } from 'primeng/card';
import { Avatar } from 'primeng/avatar';
import { AddressPipe } from '../../../../shared/pipes/address/address-pipe';
import { MemberViewTabs } from './member-view-tabs/member-view-tabs';
import { BackArrow } from '../../../../layout/back-arrow/back-arrow';
import { ErrorMessageHandler } from '../../../../shared/services-ui/error.message.handler';
import { extractApiErrorMessage } from '../../../../shared/utils/api-error.utils';
import { MissingFieldsBanner } from '../../../../shared/components/missing-fields-banner/missing-fields-banner';
import { translationChanges } from '../../../../shared/utils/translated-options.utils';

/** Backend LocalError code for MEMBER_HAS_ACTIVE_METERS (see crm-backend member.errors.ts). */
const MEMBER_HAS_ACTIVE_METERS_CODE = 50013;

enum InvitationStatus {
  LOADING = 0,
  ACCEPTED = 1,
  PENDING = 2,
  NO_INVITE = 3,
}
@Component({
  selector: 'app-member-view',
  standalone: true,
  imports: [
    Dialog,
    TranslatePipe,
    RouterLink,
    Button,
    Tag,
    Skeleton,
    Card,
    Avatar,
    AddressPipe,
    MemberViewTabs,
    BackArrow,
    MissingFieldsBanner,
  ],
  templateUrl: './member-view.html',
  styleUrl: './member-view.css',
  providers: [DialogService],
})
export class MemberView implements OnInit {
  private route = inject(ActivatedRoute);
  /** Gates the cross-module links in the template. Synchronous, no extra request. */
  protected readonly services = inject(CommunityServicesStore);
  private memberService = inject(MemberService);
  private invitationService = inject(InvitationService);
  private routing = inject(Router);
  private dialogService = inject(DialogService);
  private snackbar = inject(SnackbarNotification);
  private errorHandler = inject(ErrorMessageHandler);
  private translate = inject(TranslateService);
  private destroyRef = inject(DestroyRef);

  readonly isLoading = signal<boolean>(true);
  readonly hasError = signal<boolean>(false);
  readonly id = signal<number>(0);
  readonly individual = signal<IndividualDTO | undefined>(undefined);
  readonly legalEntity = signal<CompanyDTO | undefined>(undefined);
  readonly member = computed(() => this.individual() ?? this.legalEntity());
  readonly status = computed(() => this.member()?.status);
  readonly membersType = computed(() => this.member()?.member_type);
  readonly metersPartialList = signal<PartialMeterDTO[] | undefined>(undefined);
  readonly individualInvitationLink = signal<MemberLinkDTO | undefined>(undefined);
  readonly managerInvitationLink = signal<MemberLinkDTO | undefined>(undefined);
  readonly individualInvitationStatus = signal<InvitationStatus>(InvitationStatus.LOADING);
  readonly managerInvitationStatus = signal<InvitationStatus>(InvitationStatus.LOADING);
  ref?: DynamicDialogRef | null;
  readonly alertPopupVisible = signal<boolean>(false);
  readonly currentPageReportTemplate = signal<string>('');

  protected readonly memberInitials = computed(() => {
    const ind = this.individual();
    if (ind) return ((ind.first_name?.[0] ?? '') + (ind.name?.[0] ?? '')).toUpperCase() || '?';
    const le = this.legalEntity();
    if (le) return (le.name?.[0] ?? '').toUpperCase() || '?';
    return '?';
  });

  protected readonly manager = computed(
    () => this.individual()?.manager ?? this.legalEntity()?.manager,
  );

  /** What the record still lacks. Empty when it is complete, or when the API did not say. */
  protected readonly missingFields = computed<readonly MemberMissingField[]>(
    () => this.member()?.missing_fields ?? [],
  );
  private readonly translationChanged = translationChanges();
  protected readonly missingFieldLabels = computed(() => {
    this.translationChanged();
    return this.missingFields().map(
      (field) => this.translate.instant(`MEMBER.FIELDS.${field.toUpperCase()}`) as string,
    );
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.ref?.destroy());
  }

  ngOnInit(): void {
    this.isLoading.set(true);
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    if (id === '') {
      void this.routing.navigate(['//members/member/']);
      return;
    }
    this.id.set(+id);
    if (this.id()) {
      this.loadMember();
    }
  }

  loadMember(): void {
    this.hasError.set(false);
    this.isLoading.set(true);
    this.memberService.getMember(this.id()).subscribe({
      next: (response) => {
        if (response) {
          const memberData = response.data as IndividualDTO | CompanyDTO;
          if (memberData.member_type === MemberType.INDIVIDUAL) {
            const ind = memberData as IndividualDTO;
            this.individual.set(ind);
            this.legalEntity.set(undefined);
            this.loadInvitationStatusIndividual(ind.id, ind.email);
            if (ind.manager) {
              this.loadInvitationStatusManager(ind.id, ind.manager.email);
            }
          } else if (memberData.member_type === MemberType.COMPANY) {
            const le = memberData as CompanyDTO;
            this.legalEntity.set(le);
            this.individual.set(undefined);
            this.loadInvitationStatusManager(le.id, le.manager?.email ?? null);
          }
        }
        this.isLoading.set(false);
      },
      error: () => {
        this.hasError.set(true);
        this.isLoading.set(false);
      },
    });
  }

  /** Without an email on the record, any account linked or invited to the member counts, the
   *  guardian's aside: theirs has its own line. */
  loadInvitationStatusIndividual(id: number, email: string | null): void {
    this.individualInvitationStatus.set(InvitationStatus.LOADING);
    this.memberService.getMemberLink(id, email ? { email } : {}).subscribe(
      (response) => {
        if (response) {
          const link = response.data as MemberLinkDTO;
          this.individualInvitationLink.set(link);
          switch (link.status) {
            case MemberStatus.ACTIVE:
              this.individualInvitationStatus.set(InvitationStatus.ACCEPTED);
              break;
            case MemberStatus.PENDING:
              this.individualInvitationStatus.set(InvitationStatus.PENDING);
              break;
            case MemberStatus.INACTIVE:
              this.individualInvitationStatus.set(InvitationStatus.NO_INVITE);
              break;
          }
        }
      },
      (_error) => {
        this.individualInvitationStatus.set(InvitationStatus.NO_INVITE);
      },
    );
  }

  /** Without a manager on a company's record, any account linked or invited to it counts. */
  loadInvitationStatusManager(id: number, email: string | null): void {
    this.managerInvitationStatus.set(InvitationStatus.LOADING);
    this.memberService.getMemberLink(id, email ? { email } : {}).subscribe(
      (response) => {
        if (response) {
          const link = response.data as MemberLinkDTO;
          this.managerInvitationLink.set(link);
          switch (link.status) {
            case MemberStatus.ACTIVE:
              this.managerInvitationStatus.set(InvitationStatus.ACCEPTED);
              break;
            case MemberStatus.PENDING:
              this.managerInvitationStatus.set(InvitationStatus.PENDING);
              break;
            case MemberStatus.INACTIVE:
              this.managerInvitationStatus.set(InvitationStatus.NO_INVITE);
              break;
          }
        }
      },
      (_error) => {
        this.managerInvitationStatus.set(InvitationStatus.NO_INVITE);
      },
    );
  }

  /** The banner's button: the same edit wizard, opened on what is missing. */
  protected completeRecord(): void {
    this.toModify(this.missingFields());
  }

  toModify(missing: readonly MemberMissingField[] = []): void {
    const member = this.member();
    if (!member) return;
    const data: MemberCreationUpdateData = { member, missing_fields: missing };
    this.ref = this.dialogService.open(MemberCreationUpdate, {
      modal: true,
      closable: true,
      closeOnEscape: true,
      width: '900px',
      breakpoints: { '1024px': '90vw', '640px': '100vw' },
      styleClass: 'responsive-dialog',
      header: this.translate.instant('MEMBER.VIEW.UPDATE_A_MEMBER_HEADER') as string,
      // The wizard puts the focus on the first missing field itself.
      focusOnShow: missing.length === 0,
      data,
    });
    if (this.ref) {
      this.ref.onClose.subscribe((response) => {
        if (response) {
          this.snackbar.openSnackBar(
            this.translate.instant('MEMBER.VIEW.MEMBER_UPDATE_SUCCESSFULLY_LABEL') as string,
            VALIDATION_TYPE,
          );
          this.loadMember();
        }
      });
    }
  }

  setStatus(status: number): void {
    if (this.status() === MemberStatus.ACTIVE) {
      let found = false;
      const meters = this.metersPartialList();
      if (meters && meters.length > 0) {
        // Check if there is something else than inactif
        for (const meter of meters) {
          if (meter.status !== MeterDataStatus.INACTIVE) {
            found = true;
            break;
          }
        }
        if (found) {
          this.alertPopupVisible.set(true);
          return;
        }
      }
    }
    this.memberService.patchMemberStatus({ status: status, id_member: this.id() }).subscribe({
      next: (response) => {
        if (response) {
          this.snackbar.openSnackBar(
            this.translate.instant('MEMBER.VIEW.MEMBER_STATUS_UPDATE_SUCCESSFULLY_LABEL') as string,
            VALIDATION_TYPE,
          );
          this.loadMember();
        }
      },
      error: (error: HttpErrorResponse) => {
        const body = error.error as { error_code?: number; data?: string } | null;
        if (body?.error_code === MEMBER_HAS_ACTIVE_METERS_CODE) {
          // Backend blocked the deactivation because the member still has active meters:
          // surface the existing "cannot deactivate" alert dialog so the manager knows to
          // deactivate the meters first.
          this.alertPopupVisible.set(true);
          return;
        }
        this.errorHandler.handleError(body?.data ?? null);
      },
    });
  }

  /** The address an invitation goes to: the manager's, or the individual's own. */
  private invitationEmail(manager: boolean): string | null {
    return (manager ? this.manager()?.email : this.individual()?.email) || null;
  }

  private reloadInvitationStatus(id: number, manager: boolean): void {
    const email = this.invitationEmail(manager);
    if (manager) {
      this.loadInvitationStatusManager(id, email);
    } else {
      this.loadInvitationStatusIndividual(id, email);
    }
  }

  invite(manager = false): void {
    const email = this.invitationEmail(manager);
    const id = this.member()?.id;
    if (!id || !email) return;
    this.memberService.patchMemberLink({ id_member: id, user_email: email }).subscribe({
      next: (response) => {
        if (response) this.reloadInvitationStatus(id, manager);
      },
      error: (error: unknown) => {
        this.errorHandler.handleError(extractApiErrorMessage(error));
      },
    });
  }

  cancel(memberLink: MemberLinkDTO, manager = false): void {
    const id = this.member()?.id;
    if (!id || !memberLink.id) return;
    this.invitationService.cancelMemberInvitation(memberLink.id).subscribe((response) => {
      if (response) this.reloadInvitationStatus(id, manager);
    });
  }

  delete(memberLink: MemberLinkDTO, manager = false): void {
    const id = this.member()?.id;
    if (!id || !memberLink.id) return;
    this.memberService.deleteMemberLink(id).subscribe((response) => {
      if (response) this.reloadInvitationStatus(id, manager);
    });
  }

  protected readonly MemberType = MemberType;
  protected readonly MemberStatus = MemberStatus;
  protected readonly InvitationStatus = InvitationStatus;
}
