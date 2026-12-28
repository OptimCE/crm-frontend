import { Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { Button } from 'primeng/button';
import { Skeleton } from 'primeng/skeleton';

import {
  AllocationKeyDetailDTO,
  AllocationKeyPartialDTO,
  GenerationDetailDTO,
  GenerationPartialDTO,
  GenerationStatus,
} from '../../../../../../shared/dtos/allocation_generation.dtos';
import { KeyConformityDTO } from '../../../../../../shared/dtos/key.dtos';
import { Tooltip } from 'primeng/tooltip';

import { RunError } from '../../../../components/run-error/run-error';
import { RunFileMapping } from '../../../../components/run-file-mapping/run-file-mapping';
import { KeysPanel } from '../keys-panel/keys-panel';
import { GenerationTimelineDot } from './generation-timeline-dot/generation-timeline-dot';

export interface KeyExpandState {
  expandedKeyId: number | null;
  detailById: ReadonlyMap<number, AllocationKeyDetailDTO>;
  loadingId: number | null;
  /** What the regulator's rules say of each key; null when the service did not answer. */
  conformityById: ReadonlyMap<number, KeyConformityDTO | null>;
}

@Component({
  selector: 'app-generation-row',
  standalone: true,
  imports: [
    TranslatePipe,
    Button,
    Skeleton,
    GenerationTimelineDot,
    Tooltip,
    GenerationTimelineDot,
    KeysPanel,
    RunError,
    RunFileMapping,
  ],
  templateUrl: './generation-row.html',
  styleUrl: './generation-row.css',
})
export class GenerationRow {
  readonly generation = input.required<GenerationPartialDTO>();
  readonly expanded = input.required<boolean>();
  /** Why it failed and what it read of its file; undefined until loaded. */
  readonly detail = input<GenerationDetailDTO | undefined>(undefined);
  readonly keys = input<AllocationKeyPartialDTO[] | undefined>(undefined);
  readonly keysLoading = input<boolean>(false);
  readonly keyExpandState = input<KeyExpandState>({
    expandedKeyId: null,
    detailById: new Map(),
    loadingId: null,
    conformityById: new Map(),
  });

  readonly toggled = output<number>();
  readonly deleteGeneration = output<number>();
  readonly toggleKey = output<number>();
  readonly saveKey = output<number>();
  readonly deleteKey = output<number>();

  readonly failed = computed(() => this.generation().status === GenerationStatus.FAILED);

  readonly statusKey = computed<string>(() => {
    switch (this.generation().status) {
      case GenerationStatus.SUCCESS:
        return 'ALGORITHM_HUB.STATUS.SUCCESS';
      case GenerationStatus.FAILED:
        return 'ALGORITHM_HUB.STATUS.FAILED';
      default:
        return 'ALGORITHM_HUB.STATUS.PENDING';
    }
  });

  onToggle(): void {
    this.toggled.emit(this.generation().id);
  }

  onDelete(event: MouseEvent): void {
    event.stopPropagation();
    this.deleteGeneration.emit(this.generation().id);
  }

  onToggleKey(idKey: number): void {
    this.toggleKey.emit(idKey);
  }

  onSaveKey(idKey: number): void {
    this.saveKey.emit(idKey);
  }

  onDeleteKey(idKey: number): void {
    this.deleteKey.emit(idKey);
  }

  isKeyExpanded(idKey: number): boolean {
    return this.keyExpandState().expandedKeyId === idKey;
  }

  detailFor(idKey: number): AllocationKeyDetailDTO | undefined {
    return this.keyExpandState().detailById.get(idKey);
  }

  conformityFor(idKey: number): KeyConformityDTO | null | undefined {
    return this.keyExpandState().conformityById.get(idKey);
  }

  isKeyLoading(idKey: number): boolean {
    return this.keyExpandState().loadingId === idKey;
  }
}
