import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import de from '../../../../assets/i18n/de.json';
import en from '../../../../assets/i18n/en.json';
import fr from '../../../../assets/i18n/fr.json';
import nl from '../../../../assets/i18n/nl.json';
import { KeyConformityDTO } from '../../dtos/key.dtos';
import { KeyConformity } from './key-conformity';

const CWAPE = 'BE-WAL-CWAPE';

/** Every code of crm-backend's `keys/conformity`: what no key can do, then the CWaPE's rules. */
const COMMON_CODES = [
  'NO_ITERATION',
  'NO_PARTICIPANT',
  'NEGATIVE_SHARE',
  'FIXED_TOTAL_ABOVE_100',
  'INJECTION_OUT_OF_RANGE',
];
const CWAPE_CODES = [
  'TOO_MANY_ITERATIONS',
  'MIXED_ITERATION',
  'KEY_TYPE_NOT_ALLOWED',
  'INJECTION_NOT_FULL',
  'FIXED_TOTAL_BELOW_100',
  'SPECIFIC_SHARES_DIFFER',
];

function key(overrides: Partial<KeyConformityDTO>): KeyConformityDTO {
  return { status: 'STANDARD', regulator: CWAPE, reasons: [], iterations: [], ...overrides };
}

/** The figures' no-break spaces, as a test writes them. */
function plain(text: string | null | undefined): string {
  return (text ?? '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

describe('KeyConformity', () => {
  let fixture: ComponentFixture<KeyConformity>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [KeyConformity, TranslateModule.forRoot()],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    for (const [lang, bundle] of Object.entries({ fr, en, nl, de })) {
      translate.setTranslation(lang, { KEY: bundle.KEY });
    }
    translate.use('fr');
    fixture = TestBed.createComponent(KeyConformity);
  });

  async function render(
    conformity: KeyConformityDTO | null,
    state: { pending?: boolean; unavailable?: boolean } = {},
  ): Promise<HTMLElement> {
    fixture.componentRef.setInput('conformity', conformity);
    fixture.componentRef.setInput('pending', state.pending ?? false);
    fixture.componentRef.setInput('unavailable', state.unavailable ?? false);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  function reasons(element: HTMLElement): string[] {
    return [...element.querySelectorAll('li')].map((item) => plain(item.textContent));
  }

  function textOf(element: HTMLElement, testId: string): string {
    return plain(element.querySelector(`[data-testid="${testId}"]`)?.textContent);
  }
  const status = (element: HTMLElement): string => textOf(element, 'key-conformity__badge');
  const summary = (element: HTMLElement): string => textOf(element, 'key-conformity__summary');

  it('says a key is standard, and never that it is accepted', async () => {
    const text = plain((await render(key({}))).textContent);
    expect(text).toContain('Clé standard');
    expect(text).toContain('liste des clés de répartition standards de la CWaPE');
    expect(text).not.toMatch(/accept|approuv/i);
  });

  it('says what follows from a non-standard key, with every reason', async () => {
    const element = await render(
      key({
        status: 'NON_STANDARD',
        reasons: [
          {
            code: 'INJECTION_NOT_FULL',
            severity: 'NON_STANDARD',
            iteration: 1,
            params: { share: 0.5 },
          },
          {
            code: 'FIXED_TOTAL_BELOW_100',
            severity: 'NON_STANDARD',
            iteration: 2,
            params: { total: 0.9 },
          },
          {
            code: 'SPECIFIC_SHARES_DIFFER',
            severity: 'NON_STANDARD',
            iteration: 3,
            params: { other: 2, participants: ['Anne', ''] },
          },
        ],
      }),
    );
    expect(status(element)).toBe('Clé non standard');
    expect(summary(element)).toBe(
      'Elle doit être décrite dans une annexe du formulaire de partage et le GRD doit en étudier la faisabilité. Il peut la refuser.',
    );
    expect(reasons(element)).toEqual([
      "Itération 1 : elle ne répartit que 50 % de l'injection disponible. Une clé standard en répartit 100 %.",
      "Itération 2 : le total des parts est de 90 %. Celui d'une clé standard est de 100 %.",
      "Itération 3 : les pourcentages ne sont pas ceux de l'itération 2 (Anne, un participant sans nom). Une clé fixe spécifique garde les mêmes à chaque itération.",
    ]);
  });

  it('names the participant at fault in an invalid key', async () => {
    const element = await render(
      key({
        status: 'INVALID',
        reasons: [
          { code: 'TOO_MANY_ITERATIONS', severity: 'INVALID', params: { count: 4, max: 3 } },
          {
            code: 'NEGATIVE_SHARE',
            severity: 'INVALID',
            iteration: 2,
            participant: 'Anne',
            params: { share: -0.125 },
          },
        ],
      }),
    );
    expect(status(element)).toBe('Clé invalide');
    expect(summary(element)).toBe('Elle ne peut être ni enregistrée ni simulée.');
    expect(reasons(element)).toEqual([
      'La clé compte 4 itérations. La CWaPE en autorise 3 au maximum.',
      'Itération 2 : la part de Anne est négative (-12,5 %).',
    ]);
  });

  it('counts the participants past the fifth instead of listing hundreds of them', async () => {
    const element = await render(
      key({
        status: 'NON_STANDARD',
        reasons: [
          {
            code: 'SPECIFIC_SHARES_DIFFER',
            severity: 'NON_STANDARD',
            iteration: 2,
            params: { other: 1, participants: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] },
          },
        ],
      }),
    );
    expect(reasons(element)[0]).toContain('(a, b, c, d, e et 2 autre(s))');
  });

  it('says a key is not evaluated without holding it to the rules of the CWaPE', async () => {
    const text = plain(
      (await render(key({ status: 'NOT_EVALUATED', regulator: 'BE-BRU-BRUGEL' }))).textContent,
    );
    expect(text).toContain('Conformité non évaluée');
    expect(text).not.toContain('CWaPE');
    expect(text).not.toContain('annexe');
  });

  it('gives a code it does not know a sentence all the same', async () => {
    const element = await render(
      key({ status: 'INVALID', reasons: [{ code: 'NEW_RULE', severity: 'INVALID' }] }),
    );
    expect(reasons(element)).toEqual(["Une règle n'est pas respectée (NEW_RULE)."]);
  });

  it('keeps the previous status while the next one is on its way', async () => {
    const element = await render(key({}), { pending: true });
    expect(plain(element.textContent)).toContain('Clé standard');
    expect(plain(element.textContent)).toContain('Évaluation en cours');
  });

  it('says the status is unavailable', async () => {
    const element = await render(null, { unavailable: true });
    expect(plain(element.textContent)).toContain('Statut indisponible');
  });

  it('follows the language of the reader', async () => {
    const conformity = key({
      status: 'NON_STANDARD',
      reasons: [
        {
          code: 'FIXED_TOTAL_BELOW_100',
          severity: 'NON_STANDARD',
          iteration: 1,
          params: { total: 0.905 },
        },
      ],
    });
    await render(conformity);
    TestBed.inject(TranslateService).use('en');
    await fixture.whenStable();
    expect(reasons(fixture.nativeElement as HTMLElement)).toEqual([
      'Iteration 1: the shares add up to 90.5%. Those of a standard key add up to 100%.',
    ]);
  });

  it('has a sentence for every code and every status in the four languages', () => {
    const statuses = ['INVALID', 'NON_STANDARD', 'NOT_EVALUATED', 'STANDARD'];
    for (const bundle of [fr, en, nl, de]) {
      const texts = bundle.KEY.CONFORMITY;
      expect(Object.keys(texts.STATUS).sort()).toEqual(statuses);
      expect(Object.keys(texts.REASONS).sort()).toEqual([...COMMON_CODES, 'UNKNOWN'].sort());
      expect(Object.keys(texts.REGULATORS)).toEqual([CWAPE]);
      expect(Object.keys(texts.REGULATORS[CWAPE].REASONS).sort()).toEqual([...CWAPE_CODES].sort());
      expect(Object.keys(texts.REGULATORS[CWAPE].SUMMARY).sort()).toEqual([
        'NON_STANDARD',
        'STANDARD',
      ]);
    }
  });
});
