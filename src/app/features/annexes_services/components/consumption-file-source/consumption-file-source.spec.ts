import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { ApiResponsePaginated, Pagination } from '../../../../core/dtos/api.response';
import { ConsumptionFileService } from '../../../../shared/services/consumption-file.service';
import { MeterService } from '../../../../shared/services/meter.service';
import { ConsumptionFileSelection, ConsumptionFileSource } from './consumption-file-source';

const EAN_A = '541448000000000001';
const EAN_P = '541448000000000003';

const CONSUMPTION_ONLY = [
  '#optimce-consumption-v1;format=ores;restored_cells=2;filled_cells=4',
  `timestamp,consumption:${EAN_A}`,
  '2025-02-28T23:00:00Z,0.5',
  '2025-03-31T21:45:00Z,0.5',
].join('\n');

const WITH_PRODUCTION = [
  '#optimce-consumption-v1;format=ores;restored_cells=0',
  `timestamp,consumption:${EAN_A},injection:${EAN_P}`,
  '2025-02-28T23:00:00Z,0.5,1.5',
  '2025-03-31T21:45:00Z,0.5,2.5',
].join('\n');

const NO_DATES = '#optimce-consumption-v1;format=table\ntimestamp,series:a,series:b\n,1,2\n,3,4\n';

function makeFile(name: string, size = 1024): File {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

/** jsdom has no `Blob.text()`. */
function textOf(file: File | undefined): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('no file'));
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(file);
  });
}

describe('ConsumptionFileSource', () => {
  let fixture: ComponentFixture<ConsumptionFileSource>;
  let component: ConsumptionFileSource;
  let normalize: ReturnType<typeof vi.fn>;
  let selection: ConsumptionFileSelection | null | undefined;

  beforeEach(async () => {
    normalize = vi.fn().mockReturnValue(of(WITH_PRODUCTION));
    await TestBed.configureTestingModule({
      imports: [ConsumptionFileSource, TranslateModule.forRoot()],
      providers: [
        { provide: ConsumptionFileService, useValue: { normalize } },
        {
          provide: MeterService,
          useValue: {
            getMetersList: vi
              .fn()
              .mockReturnValue(of(new ApiResponsePaginated([], new Pagination()))),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ConsumptionFileSource);
    component = fixture.componentInstance;
    selection = undefined;
    component.selectionChange.subscribe((value) => (selection = value));
    fixture.componentRef.setInput('mode', 'simulation');
    fixture.componentRef.setInput('testId', 'simulation-hub');
    fixture.componentRef.setInput('participants', [EAN_A]);
    await fixture.whenStable();
  });

  function element(name: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="simulation-hub__${name}"]`,
    );
  }

  async function pick(...files: File[]): Promise<void> {
    component.onFileSelected({ target: { files, value: 'x' } } as unknown as Event);
    await fixture.whenStable();
  }

  describe('reading the files', () => {
    it('sends what is dropped to the server and takes over from the browser', async () => {
      const preventDefault = vi.fn();
      const file = makeFile('mars.csv');
      component.onFileDropped({
        preventDefault,
        dataTransfer: { files: [file] },
      } as unknown as DragEvent);
      await fixture.whenStable();
      expect(preventDefault).toHaveBeenCalled();
      expect(normalize).toHaveBeenCalledWith([file]);
    });

    it('empties the input, so that the same file can be picked again', () => {
      const target = { files: [makeFile('mars.csv')], value: 'C:\\fakepath\\mars.csv' };
      component.onFileSelected({ target } as unknown as Event);
      expect(target.value).toBe('');
    });

    it('hands over the canonical CSV unchanged, with its mapping', async () => {
      await pick(makeFile('mars.xlsx'));
      expect(selection?.file.name).toBe('mars.csv');
      expect(await textOf(selection?.file)).toBe(WITH_PRODUCTION);
      expect(selection?.mapping).toEqual({
        consumers: { [EAN_A]: `consumption:${EAN_A}` },
        injection: [`injection:${EAN_P}`],
      });
    });

    it('reads every file together when one is added, and keeps the selection back meanwhile', async () => {
      normalize.mockReturnValueOnce(of(CONSUMPTION_ONLY));
      const consumption = makeFile('consumption.csv');
      const production = makeFile('production.csv');
      await pick(consumption);
      expect(selection).toBeNull();

      const answer = new Subject<string>();
      normalize.mockReturnValueOnce(answer);
      await pick(production);
      expect(normalize).toHaveBeenLastCalledWith([consumption, production]);
      expect(element('file-reading')).not.toBeNull();
      expect(element('file-summary')).toBeNull();

      answer.next(WITH_PRODUCTION);
      await fixture.whenStable();
      expect(selection?.mapping.injection).toEqual([`injection:${EAN_P}`]);
    });

    it('ignores the answer about files that have changed since', async () => {
      const late = new Subject<string>();
      normalize.mockReturnValueOnce(late);
      await pick(makeFile('a.csv'));
      await pick(makeFile('b.csv'));
      late.next(NO_DATES);
      await fixture.whenStable();
      expect(component.read()?.content.format).toBe('ores');
    });

    it('replaces a file by a newer one of the same name', async () => {
      const newer = makeFile('mars.csv', 2048);
      await pick(makeFile('mars.csv'));
      await pick(newer);
      expect(component.files()).toEqual([newer]);
    });

    it('reads the rest again when a file is removed, and nothing when none is left', async () => {
      const first = makeFile('a.csv');
      const second = makeFile('b.csv');
      await pick(first, second);
      element('btn--remove-file--0')?.click();
      await fixture.whenStable();
      expect(normalize).toHaveBeenLastCalledWith([second]);

      normalize.mockClear();
      element('btn--remove-file--0')?.click();
      await fixture.whenStable();
      expect(normalize).not.toHaveBeenCalled();
      expect(selection).toBeNull();
      expect(component.read()).toBeNull();
      expect(component.reading()).toBe(false);
    });

    it('tells its host whether there are files at all', async () => {
      const heard: boolean[] = [];
      component.hasFilesChange.subscribe((value) => heard.push(value));
      normalize.mockReturnValue(throwError(() => new Error('offline')));
      await pick(makeFile('a.csv'));
      component.clear();
      await fixture.whenStable();
      expect(heard).toEqual([true, false]);
    });
  });

  describe('what was read', () => {
    it('gives the days covered in Belgian time, not in UTC', async () => {
      await pick(makeFile('mars.csv'));
      // 28/02 23:00 UTC is the first quarter-hour of March in Brussels.
      expect(component.period()).toEqual({ from: '01/03/2025', to: '31/03/2025' });
    });

    it('counts the series', async () => {
      normalize.mockReturnValue(of(CONSUMPTION_ONLY));
      await pick(makeFile('mars.csv'));
      expect(component.consumptionCount()).toBe(1);
      expect(component.injectionCount()).toBe(0);
      expect(element('file-summary')?.textContent).toContain('CONSUMPTION_FILE.FORMAT.ores');
    });

    // Two series of 500 rows: 1000 values. ORES's repairs are counted in its own table.
    function withGaps(filled: number, restored: number): string {
      const rows = Array.from({ length: 500 }, () => '2025-03-01T00:00:00Z,1,1');
      return [
        `#optimce-consumption-v1;format=ores;restored_cells=${restored};filled_cells=${filled}`,
        `timestamp,consumption:${EAN_A},injection:${EAN_P}`,
        ...rows,
      ].join('\n');
    }

    it('warns apart, with the share, that missing readings count as 0, and still lets the run go', async () => {
      normalize.mockReturnValue(of(withGaps(125, 0)));
      await pick(makeFile('mars.csv'));
      expect(component.warnings()).toEqual([
        {
          key: 'CONSUMPTION_FILE.WARNINGS.FILLED',
          params: { count: '125', share: expect.stringMatching(/^12,5\s%$/) as string },
        },
      ]);
      const warning = element('file-warnings');
      expect(warning?.classList).toContain('p-message-warn');
      expect(warning?.textContent).toContain('CONSUMPTION_FILE.WARNINGS.FILLED');
      expect(element('file-summary')?.contains(warning)).toBe(false);
      expect(selection).not.toBeNull();
    });

    it('warns about the values that were repaired, without a share that would mean nothing', async () => {
      normalize.mockReturnValue(of(withGaps(0, 2400)));
      await pick(makeFile('mars.csv'));
      expect(component.warnings()).toEqual([
        {
          key: 'CONSUMPTION_FILE.WARNINGS.RESTORED',
          params: { count: expect.stringMatching(/^2\s400$/) as string },
        },
      ]);
    });

    it('warns that columns without an EAN are not in the data', async () => {
      const csv = CONSUMPTION_ONLY.replace(
        /;restored.*/,
        ';restored_cells=0;columns_without_ean=2',
      );
      normalize.mockReturnValue(of(csv));
      await pick(makeFile('resa.xlsx'));
      expect(component.warnings()).toEqual([
        { key: 'CONSUMPTION_FILE.WARNINGS.WITHOUT_EAN', params: { count: '2' } },
      ]);
    });

    it('never rounds a share down to nothing', async () => {
      normalize.mockReturnValue(of(withGaps(0.5, 0)));
      await pick(makeFile('mars.csv'));
      expect(component.warnings()[0].params['share']).toMatch(/^< 0,1\s%$/);
    });

    it('has nothing to warn about for a complete file', async () => {
      await pick(makeFile('mars.csv'));
      expect(element('file-summary')).not.toBeNull();
      expect(element('file-warnings')).toBeNull();
    });

    it('accepts a table without dates, and shows no period', async () => {
      normalize.mockReturnValue(of(NO_DATES));
      await pick(makeFile('tableau.csv'));
      expect(component.period()).toBeNull();
      expect(component.unknownCount()).toBe(2);
      const summary = element('file-summary')?.textContent;
      expect(summary).toContain('CONSUMPTION_FILE.SUMMARY.NO_PERIOD');
      expect(summary).toContain('CONSUMPTION_FILE.SUMMARY.SERIES_UNKNOWN');
    });
  });

  describe('refusals', () => {
    it.each([
      ['another kind of file', [makeFile('notes.pdf')], 'CONSUMPTION_FILE.ERRORS.TYPE'],
      ['an empty file', [makeFile('vide.csv', 0)], 'CONSUMPTION_FILE.ERRORS.EMPTY'],
      // The reverse proxy caps the whole request at 50 MB, what surrounds the files included.
      [
        'a file of 50 MB',
        [makeFile('annee.csv', 50 * 1024 * 1024)],
        'CONSUMPTION_FILE.ERRORS.TOO_LARGE',
      ],
      [
        'files over 50 MB together',
        ['a', 'b', 'c'].map((name) => makeFile(`${name}.csv`, 17 * 1024 * 1024)),
        'CONSUMPTION_FILE.ERRORS.TOO_LARGE',
      ],
      [
        'a fourth file',
        ['a', 'b', 'c', 'd'].map((name) => makeFile(`${name}.csv`)),
        'CONSUMPTION_FILE.ERRORS.TOO_MANY',
      ],
    ])('stops %s before sending it', async (_case, files, message) => {
      await pick(...files);
      expect(normalize).not.toHaveBeenCalled();
      expect(component.files()).toEqual([]);
      expect(element('file-error')?.textContent).toContain(message);
    });

    it('takes files of just under 50 MB in total, whatever the case of their extension', async () => {
      await pick(makeFile('A.XLSX', 25 * 1024 * 1024), makeFile('b.csv', 24.9 * 1024 * 1024));
      expect(normalize).toHaveBeenCalled();
    });

    it('counts the files already there when one is added', async () => {
      await pick(makeFile('a.csv', 30 * 1024 * 1024));
      await pick(makeFile('b.csv', 30 * 1024 * 1024));
      expect(component.files().map(({ name }) => name)).toEqual(['a.csv']);
      expect(element('file-error')?.textContent).toContain('CONSUMPTION_FILE.ERRORS.TOO_LARGE');
    });

    it('keeps the files already read when the one added is refused', async () => {
      await pick(makeFile('mars.csv'));
      await pick(makeFile('notes.pdf'));
      expect(element('file-error')).not.toBeNull();
      expect(selection?.mapping.injection).toEqual([`injection:${EAN_P}`]);
    });

    it("shows the server's own message", async () => {
      normalize.mockReturnValue(
        throwError(
          () =>
            new HttpErrorResponse({
              status: 400,
              error: { data: 'Les fichiers ne couvrent pas la même période', error_code: 70055 },
            }),
        ),
      );
      await pick(makeFile('a.csv'));
      expect(element('file-error')?.textContent).toContain('ne couvrent pas la même période');
      expect(selection).toBeNull();
      expect(component.reading()).toBe(false);
    });

    it.each([
      [413, 'CONSUMPTION_FILE.ERRORS.TOO_LARGE'],
      [504, 'CONSUMPTION_FILE.ERRORS.FAILED'],
    ])('explains a %i that the proxy answered itself', async (status, message) => {
      normalize.mockReturnValue(
        throwError(() => new HttpErrorResponse({ status, error: '<html></html>' })),
      );
      await pick(makeFile('a.csv'));
      expect(element('file-error')?.textContent).toContain(message);
    });

    it('still reads the next file after a failure', async () => {
      normalize.mockReturnValueOnce(throwError(() => new Error('offline')));
      await pick(makeFile('a.csv'));
      await pick(makeFile('a.csv'));
      expect(component.error()).toBeNull();
      expect(selection).not.toBeNull();
    });

    it.each([
      ['an answer it does not understand', '<html></html>', 'CONSUMPTION_FILE.ERRORS.UNREADABLE'],
      [
        'a file without a reading',
        '#optimce-consumption-v1;format=table\ntimestamp,series:a\n',
        'CONSUMPTION_FILE.ERRORS.EMPTY',
      ],
    ])('says so on %s', async (_case, csv, message) => {
      normalize.mockReturnValue(of(csv));
      await pick(makeFile('a.csv'));
      expect(element('file-error')?.textContent).toContain(message);
      expect(selection).toBeNull();
    });

    // A compressed workbook under the limit can give a CSV over it, refused at the launch.
    it('stops a canonical CSV that could not be sent', async () => {
      const row = '2025-03-01T00:00:00Z,1\n';
      const csv =
        `#optimce-consumption-v1;format=resa\ntimestamp,consumption:${EAN_A}\n` +
        row.repeat(Math.ceil((50 * 1024 * 1024) / row.length));
      normalize.mockReturnValue(of(csv));
      await pick(makeFile('annee.xlsx'));
      expect(element('file-error')?.textContent).toContain('CONSUMPTION_FILE.ERRORS.TOO_LARGE');
      expect(selection).toBeNull();
    });

    it('asks for a file when the form was submitted without one', async () => {
      expect(element('file-missing')).toBeNull();
      fixture.componentRef.setInput('missing', true);
      await fixture.whenStable();
      expect(element('file-missing')).not.toBeNull();
    });
  });
});
