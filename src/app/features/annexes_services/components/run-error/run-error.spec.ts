import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import de from '../../../../../assets/i18n/de.json';
import en from '../../../../../assets/i18n/en.json';
import fr from '../../../../../assets/i18n/fr.json';
import nl from '../../../../../assets/i18n/nl.json';
import { FileRunOutcomeDTO } from '../../../../shared/dtos/simulation.dtos';
import { RunError } from './run-error';

const EAN = '541448000000000001';

function failure(overrides: Partial<FileRunOutcomeDTO>): FileRunOutcomeDTO {
  return { error_message: 'parse_failed: raw detail', ...overrides };
}

describe('RunError', () => {
  let fixture: ComponentFixture<RunError>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RunError, TranslateModule.forRoot()],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('fr', { CONSUMPTION_FILE: fr.CONSUMPTION_FILE });
    translate.use('fr');
    fixture = TestBed.createComponent(RunError);
  });

  async function textOf(outcome: FileRunOutcomeDTO | null | undefined): Promise<string> {
    fixture.componentRef.setInput('outcome', outcome);
    await fixture.whenStable();
    return (fixture.nativeElement as HTMLElement).textContent.trim();
  }

  it('names the columns as the reader knows them', async () => {
    expect(
      await textOf(
        failure({
          error_code: 'FILE_CONSUMER_COLUMNS_MISSING',
          error_params: { columns: [`consumption:${EAN}`, 'Conso2'] },
        }),
      ),
    ).toBe(`Colonnes de consommateurs introuvables dans le fichier : ${EAN}, Conso2`);
  });

  it('names the participants the key gained after the launch, which have no column', async () => {
    expect(
      await textOf(
        failure({
          error_code: 'FILE_CONSUMER_COLUMNS_MISSING',
          error_params: { columns: [], consumers: ['Anne', EAN] },
        }),
      ),
    ).toBe(
      `La clé a changé depuis le lancement : ces participants n'ont pas de colonne : Anne, ${EAN}. Relancez la simulation.`,
    );
  });

  it('says where the value that is not a number is', async () => {
    expect(
      await textOf(
        failure({
          error_code: 'FILE_NON_NUMERIC_VALUE',
          error_params: { column: `consumption:${EAN}`, row: 12 },
        }),
      ),
    ).toBe(`Une valeur n'est pas un nombre : colonne ${EAN}, ligne de données 12.`);
  });

  it('needs no parameter for a file that is empty', async () => {
    expect(await textOf(failure({ error_code: 'FILE_EMPTY', error_params: null }))).toBe(
      'Le fichier ne contient aucun relevé.',
    );
  });

  it.each([
    ['no code, as for a solver failure', {}],
    ['a null code', { error_code: null, error_params: null }],
    ['a code this version does not know', { error_code: 'FILE_ENCRYPTED' }],
    ['a code without what it should name', { error_code: 'FILE_NON_NUMERIC_VALUE' }],
    [
      'missing columns that nothing names',
      { error_code: 'FILE_CONSUMER_COLUMNS_MISSING', error_params: { columns: [] } },
    ],
  ])("falls back on the service's text for %s", async (_case, overrides) => {
    expect(await textOf(failure(overrides))).toBe('parse_failed: raw detail');
  });

  it('shows nothing before the run is loaded', async () => {
    expect(await textOf(undefined)).toBe('');
  });

  it('has a sentence for every code in the four languages', () => {
    const codes = [
      'FILE_UNSUPPORTED_FORMAT',
      'FILE_EMPTY',
      'FILE_INJECTION_COLUMN_NOT_FOUND',
      'FILE_CONSUMER_COLUMNS_MISSING',
      'FILE_NON_NUMERIC_VALUE',
      'FILE_UNREADABLE',
      'PARTICIPANTS_WITHOUT_COLUMN',
    ];
    for (const bundle of [fr, en, nl, de]) {
      expect(Object.keys(bundle.CONSUMPTION_FILE.RUN_ERRORS).sort()).toEqual([...codes].sort());
    }
  });
});
