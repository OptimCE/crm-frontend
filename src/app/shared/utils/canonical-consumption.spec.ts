import { parseCanonicalConsumption, seriesLabel } from './canonical-consumption';

const EAN_A = '541448000000000001';
const EAN_B = '541448000000000002';

const RESA = [
  '#optimce-consumption-v1;format=resa;restored_cells=3',
  `timestamp,consumption:${EAN_A},injection:${EAN_A},consumption:${EAN_B}`,
  '2025-02-28T23:00:00Z,0.125,0.000,1.5',
  '2025-02-28T23:15:00Z,0.375,2.250,0.5',
  '',
].join('\n');

describe('parseCanonicalConsumption', () => {
  it('describes the file: format, restored cells, rows and period', () => {
    expect(parseCanonicalConsumption(RESA)).toMatchObject({
      format: 'resa',
      restoredCells: 3,
      filledCells: 0,
      rowCount: 2,
      firstTimestamp: '2025-02-28T23:00:00Z',
      lastTimestamp: '2025-02-28T23:15:00Z',
    });
  });

  it('gives each series its column id, kind, label and total', () => {
    expect(parseCanonicalConsumption(RESA)?.series).toEqual([
      { id: `consumption:${EAN_A}`, kind: 'consumption', label: EAN_A, totalKwh: 0.5 },
      { id: `injection:${EAN_A}`, kind: 'injection', label: EAN_A, totalKwh: 2.25 },
      { id: `consumption:${EAN_B}`, kind: 'consumption', label: EAN_B, totalKwh: 2 },
    ]);
  });

  it('reads the labels of a generic table, quoted ones included', () => {
    const parsed = parseCanonicalConsumption(
      [
        '#optimce-consumption-v1;format=table;restored_cells=0',
        'timestamp,series:Maison: avant,"series:Dupont, Anne","series:dit ""le chat"""',
        '2025-03-01T00:00:00Z,1,2,3',
      ].join('\n'),
    );
    expect(parsed?.series.map((s) => [s.kind, s.label, s.totalKwh])).toEqual([
      ['series', 'Maison: avant', 1],
      ['series', 'Dupont, Anne', 2],
      ['series', 'dit "le chat"', 3],
    ]);
    // The id is the unquoted header: what the services read back from the CSV.
    expect(parsed?.series[1].id).toBe('series:Dupont, Anne');
  });

  it('accepts a byte order mark and Windows line endings', () => {
    const parsed = parseCanonicalConsumption(
      String.fromCharCode(0xfeff) + RESA.replace(/\n/g, '\r\n'),
    );
    expect(parsed?.rowCount).toBe(2);
    expect(parsed?.series[2].totalKwh).toBe(2);
  });

  it('skips a cell that is not a number rather than spoil the total', () => {
    const parsed = parseCanonicalConsumption(
      '#optimce-consumption-v1;format=ores;restored_cells=0\n' +
        `timestamp,consumption:${EAN_A}\n2025-03-01T00:00:00Z,\n2025-03-01T00:15:00Z,n/a\n` +
        '2025-03-01T00:30:00Z,0.25',
    );
    expect(parsed?.series[0].totalKwh).toBe(0.25);
    expect(parsed?.rowCount).toBe(3);
  });

  it('counts the readings the server had to fill in', () => {
    const parsed = parseCanonicalConsumption(
      '#optimce-consumption-v1;format=ores;restored_cells=0;filled_cells=12\n' +
        `timestamp,consumption:${EAN_A}\n2025-03-01T00:00:00Z,1\n`,
    );
    expect(parsed?.filledCells).toBe(12);
  });

  it('counts the RESA columns that were left out for lack of an EAN', () => {
    const parsed = parseCanonicalConsumption(
      '#optimce-consumption-v1;format=resa;restored_cells=0;columns_without_ean=2\n' +
        `timestamp,consumption:${EAN_A}\n2025-03-01T00:00:00Z,1\n`,
    );
    expect(parsed).toMatchObject({ columnsWithoutEan: 2, filledCells: 0 });
  });

  it('ignores a comment key it does not know', () => {
    const parsed = parseCanonicalConsumption(
      `#optimce-consumption-v1;format=resa;later=7;flag\ntimestamp,consumption:${EAN_A}\n,1\n`,
    );
    expect(parsed).toMatchObject({ format: 'resa', restoredCells: 0, filledCells: 0, rowCount: 1 });
  });

  // A table without a date column works: its rows count, its period is unknown.
  it('gives no period when the rows carry no date', () => {
    const parsed = parseCanonicalConsumption(
      '#optimce-consumption-v1;format=table;restored_cells=0\n' +
        'timestamp,series:Production,series:Conso1\n,1000,160\n,500,80\n',
    );
    expect(parsed).toMatchObject({ rowCount: 2, firstTimestamp: null, lastTimestamp: null });
    expect(parsed?.series.map((s) => s.totalKwh)).toEqual([1500, 240]);
  });

  it('describes a file without rows', () => {
    expect(
      parseCanonicalConsumption(
        `#optimce-consumption-v1;format=ores\ntimestamp,injection:${EAN_A}\n`,
      ),
    ).toEqual({
      format: 'ores',
      restoredCells: 0,
      filledCells: 0,
      columnsWithoutEan: 0,
      rowCount: 0,
      firstTimestamp: null,
      lastTimestamp: null,
      series: [{ id: `injection:${EAN_A}`, kind: 'injection', label: EAN_A, totalKwh: 0 }],
    });
  });

  it.each([
    ['an empty text', ''],
    ['an HTML page', '<!doctype html>\n<html></html>'],
    ['another version', '#optimce-consumption-v2;format=resa\ntimestamp,series:a\n'],
    ['an unknown format', '#optimce-consumption-v1;format=sibelga\ntimestamp,series:a\n'],
    ['no header line', '#optimce-consumption-v1;format=resa'],
    ['no series', '#optimce-consumption-v1;format=resa\ntimestamp\n'],
    ['no timestamp column', '#optimce-consumption-v1;format=resa\ndate,series:a\n'],
    ['a column of no known kind', '#optimce-consumption-v1;format=resa\ntimestamp,net:a\n'],
  ])('refuses %s', (_case, text) => {
    expect(parseCanonicalConsumption(text)).toBeNull();
  });
});

describe('seriesLabel', () => {
  it('drops the prefix of a canonical column', () => {
    expect(seriesLabel(`consumption:${EAN_A}`)).toBe(EAN_A);
    expect(seriesLabel('series:Toiture: sud')).toBe('Toiture: sud');
  });

  it('keeps any other text as it is', () => {
    expect(seriesLabel('production')).toBe('production');
  });
});
