import { DestroyRef, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, forkJoin, map, Observable, of, take } from 'rxjs';

import { CommunityServicesStore } from '../../../core/services/community-services.store';
import { RealtimeService } from '../../../core/services/realtime/realtime.service';
import {
  REALTIME_RECONNECTED,
  REALTIME_TOPICS,
} from '../../../core/services/realtime/realtime.types';
import { ProcedureStatus } from '../../dtos/administrative-procedure.dtos';
import { MetersDataDTO, MetersDTO, PartialMeterDTO } from '../../dtos/meter.dtos';
import {
  RegulatoryStatus,
  RegulatoryStatusDTO,
  RegulatorySubjectType,
} from '../../dtos/regulatory-status.dtos';
import { AdministrativeProcedureService } from '../../services/administrative-procedure.service';
import { RegulatoryStatusService } from '../../services/regulatory-status.service';
import { belgianToday, dayBefore, neighbourRecords } from '../../utils/meter-timeline.utils';

const REALTIME_DEBOUNCE_MS = 400;

/** The map key of a subject: `1:<EAN>`, `2:<key id>`. */
export function regulatoryKey(type: RegulatorySubjectType, ref: string | number): string {
  return `${type}:${ref}`;
}

/**
 * The regulatory status of an operation's meters and keys as of today, for the
 * badges of a screen: a meter in force reads in force, whatever is filed for
 * later. For what concerns ONE record, see `recordRegulatoryStatus`. Call it in an injection context (a field initialiser).
 *
 * Loads when the operation changes, and again on the annexe's hints
 * (`admin.dossier.updated`, `admin.change.detected`) and on a reconnection: the
 * annexe writes the rows straight into the core's database, so nothing else
 * would tell this screen they moved. Asks nothing while the administrative
 * module is not reachable, and an error simply shows no badge: a badge never
 * gets in the way of the screen it sits on.
 */
export function operationRegulatoryStatus(
  operation: () => number | null | undefined,
): Signal<ReadonlyMap<string, RegulatoryStatusDTO>> {
  const service = inject(RegulatoryStatusService);
  const services = inject(CommunityServicesStore);
  const realtime = inject(RealtimeService);
  const destroyRef = inject(DestroyRef);
  const rows = signal<ReadonlyMap<string, RegulatoryStatusDTO>>(new Map());

  const load = (): void => {
    const id = untracked(operation);
    if (!id || !untracked(() => services.canReach('administrative-document'))) {
      rows.set(new Map());
      return;
    }
    service
      .status({ id_sharing_operation: id })
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe({
        next: (response) => {
          const data = Array.isArray(response.data) ? response.data : [];
          rows.set(
            new Map(data.map((row) => [regulatoryKey(row.subject_type, row.subject_ref), row])),
          );
        },
        error: () => rows.set(new Map()),
      });
  };

  effect(() => {
    operation();
    services.canReach('administrative-document');
    untracked(load);
  });
  realtime
    .on(
      REALTIME_TOPICS.ADMIN_DOSSIER_UPDATED,
      REALTIME_TOPICS.ADMIN_CHANGE_DETECTED,
      REALTIME_RECONNECTED,
    )
    .pipe(debounceTime(REALTIME_DEBOUNCE_MS), takeUntilDestroyed(destroyRef))
    .subscribe(() => load());

  return rows.asReadonly();
}

/** The map key of a meter in an operation: `<operation>:<EAN>`. */
export function meterInOperationKey(operation: number, ean: string): string {
  return `${operation}:${ean}`;
}

/**
 * The regulatory status of meters across the community's operations, for a
 * screen listing meters of several operations (the global meters list, a
 * member's meters): one request for the visible EANs, keyed by
 * `meterInOperationKey` so each row picks the episode of its CURRENT
 * operation, as of today. Same refresh rules as `operationRegulatoryStatus`.
 */
export function metersRegulatoryStatus(
  eans: () => readonly string[],
): Signal<ReadonlyMap<string, RegulatoryStatusDTO>> {
  const service = inject(RegulatoryStatusService);
  const services = inject(CommunityServicesStore);
  const realtime = inject(RealtimeService);
  const destroyRef = inject(DestroyRef);
  const rows = signal<ReadonlyMap<string, RegulatoryStatusDTO>>(new Map());

  const load = (): void => {
    const refs = untracked(eans);
    if (refs.length === 0 || !untracked(() => services.canReach('administrative-document'))) {
      rows.set(new Map());
      return;
    }
    service
      .status({ subject_type: RegulatorySubjectType.METER, subject_ref: [...refs] })
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe({
        next: (response) => {
          const data = Array.isArray(response.data) ? response.data : [];
          rows.set(
            new Map(
              data.map((row) => [
                meterInOperationKey(row.id_sharing_operation, row.subject_ref),
                row,
              ]),
            ),
          );
        },
        error: () => rows.set(new Map()),
      });
  };

  effect(() => {
    eans();
    services.canReach('administrative-document');
    untracked(load);
  });
  realtime
    .on(
      REALTIME_TOPICS.ADMIN_DOSSIER_UPDATED,
      REALTIME_TOPICS.ADMIN_CHANGE_DETECTED,
      REALTIME_RECONNECTED,
    )
    .pipe(debounceTime(REALTIME_DEBOUNCE_MS), takeUntilDestroyed(destroyRef))
    .subscribe(() => load());

  return rows.asReadonly();
}

/** A meter's status per operation, on one day. */
export type StatusIn = (operation: number) => RegulatoryStatusDTO | undefined;

/**
 * A meter's status per operation on a given day, for a dialog about one record. Read when asked,
 * once. Nothing (no status anywhere) while the administrative module is not reachable, and on an
 * error: a warning never keeps a dialog from opening. Call the function itself in an injection
 * context (a field initialiser).
 */
export function meterRegulatoryStatusOn(): (ean: string, date: string) => Observable<StatusIn> {
  const service = inject(RegulatoryStatusService);
  const services = inject(CommunityServicesStore);
  return (ean, date) =>
    services.canReach('administrative-document')
      ? service.status({ subject_type: RegulatorySubjectType.METER, subject_ref: ean, date }).pipe(
          take(1),
          map(({ data }): StatusIn => {
            const rows = Array.isArray(data) ? data : [];
            return (operation) => rows.find((row) => row.id_sharing_operation === operation);
          }),
          catchError(() => of<StatusIn>(() => undefined)),
        )
      : of<StatusIn>(() => undefined);
}

/**
 * The statuses a record of a meter is about, which are not those of today when the meter has
 * several stays in an operation: in the operation it enters, on its own first day; in the one it
 * leaves, on the day before, the last one there. A day no operation needs is not asked for.
 */
export function recordRegulatoryStatus(): (
  meter: MetersDTO,
  record: MetersDataDTO,
) => Observable<StatusIn> {
  const statusOn = meterRegulatoryStatusOn();
  const nowhere = of<StatusIn>(() => undefined);
  return (meter, record) => {
    const entered = record.sharing_operation?.id;
    const previous = neighbourRecords(meter, record).previous?.sharing_operation?.id;
    const left = previous === entered ? undefined : previous;
    return forkJoin({
      onStart: entered === undefined ? nowhere : statusOn(meter.EAN, record.start_date),
      theDayBefore:
        left === undefined ? nowhere : statusOn(meter.EAN, dayBefore(record.start_date)),
    }).pipe(
      map(
        ({ onStart, theDayBefore }): StatusIn =>
          (operation) =>
            operation === left ? theDayBefore(operation) : onStart(operation),
      ),
    );
  };
}

/** Whether what a subject reads today is a stay in progress, not one to come. */
function coversToday(row: RegulatoryStatusDTO | undefined): boolean {
  const today = belgianToday();
  return (
    !!row?.valid_from &&
    row.regulatory_status <= RegulatoryStatus.ENDED &&
    row.valid_from <= today &&
    (!row.valid_to || row.valid_to >= today)
  );
}

/**
 * What each row to come of an operation's list says. Usually what the meter reads today (`today`,
 * keyed by `regulatoryKey`), its only episode. But when that is a stay in progress, the row is a
 * comeback: it says where the meter stands on its own first day, asked for once per distinct day.
 * Nothing until the answer, and on an error: the screen then shows the CRM's own status. Asks again
 * when `rows` or `today` change, so on the annexe's hints too. Call it in an injection context.
 */
export function plannedRowStatus(
  operation: () => number,
  rows: () => readonly PartialMeterDTO[],
  today: Signal<ReadonlyMap<string, RegulatoryStatusDTO>>,
): (row: PartialMeterDTO) => RegulatoryStatusDTO | undefined {
  const service = inject(RegulatoryStatusService);
  const answers = signal<ReadonlyMap<string, RegulatoryStatusDTO>>(new Map());
  const todayOf = ({ EAN }: PartialMeterDTO): RegulatoryStatusDTO | undefined =>
    today().get(regulatoryKey(RegulatorySubjectType.METER, EAN));
  const answerKey = (ean: string, date: string): string => `${date}:${ean}`;
  /** The comebacks' EANs, per first day. */
  const comebacks = computed(() => {
    const byDay = new Map<string, string[]>();
    for (const row of rows()) {
      if (row.start_date && coversToday(todayOf(row))) {
        byDay.set(row.start_date, [...(byDay.get(row.start_date) ?? []), row.EAN]);
      }
    }
    return byDay;
  });

  effect((onCleanup) => {
    answers.set(new Map());
    const reads = [...comebacks()].map(([date, eans]) =>
      service
        .status({
          id_sharing_operation: untracked(operation),
          subject_type: RegulatorySubjectType.METER,
          subject_ref: eans,
          date,
        })
        .pipe(
          take(1),
          map(({ data }) =>
            (Array.isArray(data) ? data : []).map(
              (row) => [answerKey(row.subject_ref, date), row] as const,
            ),
          ),
          catchError(() => of([])),
        ),
    );
    if (reads.length === 0) return;
    const reading = forkJoin(reads).subscribe((found) => answers.set(new Map(found.flat())));
    onCleanup(() => reading.unsubscribe());
  });

  return (row) => {
    const now = todayOf(row);
    return row.start_date && coversToday(now)
      ? answers().get(answerKey(row.EAN, row.start_date))
      : now;
  };
}

/** The changes of an operation still to notify: its open drafts' changes. */
export interface Unnotified {
  count: number;
  /** The draft that holds them (the first, when several families do). */
  procedureId: number;
}

/**
 * « N changements pas encore notifiés » for an operation's page: the open
 * drafts the annexe filed its changes into (its inbox, `todo`). Same refresh
 * rules as `operationRegulatoryStatus`; the inbox is cached for a minute, so a
 * hint drops that cache first.
 */
export function operationUnnotified(
  operation: () => number | null | undefined,
): Signal<Unnotified | null> {
  const procedures = inject(AdministrativeProcedureService);
  const services = inject(CommunityServicesStore);
  const realtime = inject(RealtimeService);
  const destroyRef = inject(DestroyRef);
  const state = signal<Unnotified | null>(null);

  const load = (): void => {
    const id = untracked(operation);
    if (!id || !untracked(() => services.canReach('administrative-document'))) {
      state.set(null);
      return;
    }
    procedures
      .getInbox({ operation_id: id, bucket: 'todo' })
      .pipe(takeUntilDestroyed(destroyRef))
      .subscribe({
        next: (response) => {
          const drafts = (response.data?.groups?.todo ?? []).filter(
            (item) =>
              (item.status === ProcedureStatus.DRAFT || item.status === ProcedureStatus.READY) &&
              item.changes_count > 0,
          );
          const count = drafts.reduce((sum, item) => sum + item.changes_count, 0);
          state.set(count > 0 ? { count, procedureId: drafts[0].id } : null);
        },
        error: () => state.set(null),
      });
  };

  effect(() => {
    operation();
    services.canReach('administrative-document');
    untracked(load);
  });
  realtime
    .on(
      REALTIME_TOPICS.ADMIN_DOSSIER_UPDATED,
      REALTIME_TOPICS.ADMIN_CHANGE_DETECTED,
      REALTIME_RECONNECTED,
    )
    .pipe(debounceTime(REALTIME_DEBOUNCE_MS), takeUntilDestroyed(destroyRef))
    .subscribe(() => {
      procedures.invalidate();
      load();
    });

  return state.asReadonly();
}
