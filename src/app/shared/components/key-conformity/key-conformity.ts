import { Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import { LocaleService } from '../../../core/services/language/locale.service';
import { KeyConformityDTO } from '../../dtos/key.dtos';
import { KeyConformityBadge } from './key-conformity-badge';
import { reasonText, regulatorText } from './key-conformity.format';

/**
 * A key's status with everything behind it: what it means, what follows from it, and every
 * reason, each naming its iteration or participant. The same on every screen that shows a key.
 */
@Component({
  selector: 'app-key-conformity',
  standalone: true,
  imports: [TranslatePipe, KeyConformityBadge],
  templateUrl: './key-conformity.html',
  styleUrl: './key-conformity.css',
})
export class KeyConformity {
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LocaleService).locale;

  readonly conformity = input<KeyConformityDTO | null | undefined>(null);
  /** The key has changed since `conformity`; the new answer is on its way. */
  readonly pending = input(false);
  readonly unavailable = input(false);

  readonly reasons = computed(() => {
    const conformity = this.conformity();
    const locale = this.locale();
    return (conformity?.reasons ?? []).map((reason) => ({
      blocking: reason.severity === 'INVALID',
      text: reasonText(this.translate, locale, conformity?.regulator ?? null, reason),
    }));
  });

  /** What the status means for the reader. A key refused without rules says so too. */
  readonly summary = computed(() => {
    this.locale();
    const conformity = this.conformity();
    if (!conformity) return null;
    const blocked = conformity.reasons.some((reason) => reason.severity === 'INVALID');
    const lines = [
      regulatorText(this.translate, conformity.regulator, `SUMMARY.${conformity.status}`),
      conformity.status === 'NOT_EVALUATED'
        ? (this.translate.instant('KEY.CONFORMITY.SUMMARY.NOT_EVALUATED') as string)
        : null,
      blocked ? (this.translate.instant('KEY.CONFORMITY.SUMMARY.INVALID') as string) : null,
    ];
    return lines.filter((line) => line !== null).join(' ');
  });
}
