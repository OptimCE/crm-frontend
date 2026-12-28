import { Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { TagModule } from 'primeng/tag';

import { KeyConformityDTO } from '../../dtos/key.dtos';
import { CONFORMITY_LOOK } from './key-conformity.format';

/**
 * Whether a key is standard, on one line. Not `app-regulatory-badge`, which says where a
 * procedure stands with the operator. Renders nothing for a key that carries no conformity.
 */
@Component({
  selector: 'app-key-conformity-badge',
  standalone: true,
  imports: [TranslatePipe, TagModule],
  template: `
    @if (look(); as l) {
      <p-tag
        [value]="'KEY.CONFORMITY.STATUS.' + conformity()!.status | translate"
        [severity]="l.severity"
        [icon]="l.icon"
        styleClass="whitespace-nowrap"
        [attr.data-testid]="testId()"
        [attr.data-status]="conformity()!.status"
      />
    }
  `,
})
export class KeyConformityBadge {
  readonly conformity = input<KeyConformityDTO | null | undefined>(null);
  readonly testId = input<string>('key-conformity__badge');

  readonly look = computed(() => {
    const conformity = this.conformity();
    return conformity ? CONFORMITY_LOOK[conformity.status] : null;
  });
}
