/**
 * The canonical consumption CSV: what `POST /sharing_operations/consumptions/normalize`
 * makes of a RESA, ORES or generic file, and what the simulation and generation
 * services read.
 *
 *   #optimce-consumption-v1;format=resa;restored_cells=0
 *   timestamp,consumption:<EAN>,injection:<EAN>,series:<label>
 *   2025-03-01T00:00:00Z,0.125,0.000,1.5
 *
 * One row per quarter-hour (its start, in UTC), kWh per quarter-hour. The
 * `timestamp` cells are empty when the source table has no date column.
 */

const FORMAT_MARKER = '#optimce-consumption-v1';

const FORMATS = ['resa', 'ores', 'table'] as const;
export type ConsumptionFileFormat = (typeof FORMATS)[number];

/** `series` is a column of a generic table: nothing says whether it draws or injects. */
export type ConsumptionSeriesKind = 'consumption' | 'injection' | 'series';

export interface ConsumptionSeries {
  /** The column's header, which is how a {@link ColumnMappingDTO} names it. */
  id: string;
  kind: ConsumptionSeriesKind;
  /** The meter's EAN, or the column's label in a generic table. */
  label: string;
  totalKwh: number;
}

export interface CanonicalConsumption {
  format: ConsumptionFileFormat;
  /** Numbers whose decimal separator the file had lost, and the server put back. */
  restoredCells: number;
  /** Quarter-hours one meter lacked inside the period, which the server wrote as 0. */
  filledCells: number;
  /** Data columns of a RESA workbook that name no EAN, left out of the series. */
  columnsWithoutEan: number;
  rowCount: number;
  /** Start of the first and of the last quarter-hour; null when the file has no dates. */
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  series: ConsumptionSeries[];
}

/**
 * Which column of the file feeds what, as both services take it (`column_mapping`).
 *
 * Simulation: the names are the key's participants, all of them present.
 * Generation: the names are the ones the generated key will carry.
 */
export interface ColumnMappingDTO {
  consumers: Record<string, string>;
  /** Summed into the production profile. */
  injection: string[];
}

/** The canonical CSV described, or null when the text is not one. */
export function parseCanonicalConsumption(text: string): CanonicalConsumption | null {
  const hasByteOrderMark = text.charCodeAt(0) === 0xfeff;
  const lines = (hasByteOrderMark ? text.slice(1) : text).split(/\r?\n/);
  const properties = parseMarker(lines[0]);
  const format = FORMATS.find((candidate) => candidate === properties?.get('format'));
  if (!properties || !format) return null;

  const [timestampHeader, ...headers] = splitCsvLine(lines[1] ?? '');
  const series = headers.map(parseSeriesHeader);
  if (timestampHeader !== 'timestamp' || !series.length || !series.every((s) => s !== null)) {
    return null;
  }

  const totals = new Array<number>(series.length).fill(0);
  let rowCount = 0;
  let firstTimestamp: string | null = null;
  let lastTimestamp: string | null = null;
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i]) continue;
    // A data row is a date and plain numbers: nothing in it can be quoted.
    const cells = lines[i].split(',');
    rowCount++;
    if (cells[0]) {
      firstTimestamp ??= cells[0];
      lastTimestamp = cells[0];
    }
    for (let column = 0; column < totals.length; column++) {
      const value = Number(cells[column + 1]);
      if (Number.isFinite(value)) totals[column] += value;
    }
  }

  return {
    format,
    restoredCells: Number(properties.get('restored_cells')) || 0,
    filledCells: Number(properties.get('filled_cells')) || 0,
    columnsWithoutEan: Number(properties.get('columns_without_ean')) || 0,
    rowCount,
    firstTimestamp,
    lastTimestamp,
    series: series.map((s, column) => ({ ...s, totalKwh: totals[column] })),
  };
}

/** `consumption:5414…` -> `5414…`: a column as the reader knows it. */
export function seriesLabel(column: string): string {
  return parseSeriesHeader(column)?.label ?? column;
}

function parseMarker(line: string): Map<string, string> | null {
  const [marker, ...properties] = line.trim().split(';');
  if (marker !== FORMAT_MARKER) return null;
  return new Map(
    properties.map((property) => {
      const at = property.indexOf('=');
      return [property.slice(0, at).trim(), property.slice(at + 1).trim()];
    }),
  );
}

function parseSeriesHeader(header: string): Omit<ConsumptionSeries, 'totalKwh'> | null {
  const match = /^(consumption|injection|series):(.*)$/s.exec(header);
  if (!match) return null;
  return { id: header, kind: match[1] as ConsumptionSeriesKind, label: match[2].trim() };
}

/** One CSV record, with RFC 4180 quotes: a generic table's label can hold a comma. */
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (line[i + 1] === '"') cell += line[++i];
      else quoted = false;
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      cells.push(cell);
      cell = '';
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  return cells;
}
