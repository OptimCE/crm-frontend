import { formatPercent } from '@angular/common';
import { TranslateService } from '@ngx-translate/core';

import { ConformityStatus, KeyConformityReasonDTO } from '../../dtos/key.dtos';

export type ConformitySeverity = 'success' | 'warn' | 'danger' | 'secondary';

/** A status's look. Never "approved": a standard key still goes through the operator. */
export const CONFORMITY_LOOK: Record<
  ConformityStatus,
  { severity: ConformitySeverity; icon: string }
> = {
  STANDARD: { severity: 'success', icon: 'pi pi-check-circle' },
  NON_STANDARD: { severity: 'warn', icon: 'pi pi-exclamation-triangle' },
  INVALID: { severity: 'danger', icon: 'pi pi-times-circle' },
  NOT_EVALUATED: { severity: 'secondary', icon: 'pi pi-minus-circle' },
};

/** Beyond this, a sentence says how many other participants there are. */
const NAMED_PARTICIPANTS = 5;

/** A sentence that belongs to one regulator; null when the translations have none. */
export function regulatorText(
  translate: TranslateService,
  regulator: string | null | undefined,
  name: string,
  params?: Record<string, unknown>,
): string | null {
  if (!regulator) return null;
  const key = `KEY.CONFORMITY.REGULATORS.${regulator}.${name}`;
  const text = translate.instant(key, params) as string;
  return text === key ? null : text;
}

/** A reason in plain words: the regulator's sentence, else the common one. */
export function reasonText(
  translate: TranslateService,
  locale: string,
  regulator: string | null,
  reason: KeyConformityReasonDTO,
): string {
  const name = (participant: string | undefined): string =>
    participant?.trim() ? participant : (translate.instant('KEY.CONFORMITY.UNNAMED') as string);

  const params: Record<string, unknown> = {
    ...reason.params,
    iteration: reason.iteration,
    participant: name(reason.participant),
    code: reason.code,
  };
  for (const share of ['share', 'total']) {
    const value = reason.params?.[share];
    if (typeof value === 'number') params[share] = formatPercent(value, locale, '1.0-2');
  }
  const participants = reason.params?.['participants'];
  if (Array.isArray(participants)) {
    const named = participants.slice(0, NAMED_PARTICIPANTS).map(name).join(', ');
    const others = participants.length - NAMED_PARTICIPANTS;
    params['participants'] =
      others > 0
        ? (translate.instant('KEY.CONFORMITY.AND_OTHERS', { named, count: others }) as string)
        : named;
  }

  const own = regulatorText(translate, regulator, `REASONS.${reason.code}`, params);
  if (own !== null) return own;
  const key = `KEY.CONFORMITY.REASONS.${reason.code}`;
  const text = translate.instant(key, params) as string;
  return text === key
    ? (translate.instant('KEY.CONFORMITY.REASONS.UNKNOWN', params) as string)
    : text;
}
