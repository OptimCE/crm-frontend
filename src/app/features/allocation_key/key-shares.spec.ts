import { formatShare, parseShare } from './key-shares';

describe('formatShare', () => {
  it('shows whole percentages without floating-point noise', () => {
    // 0.07 * 100 is 7.000000000000001, 0.29 * 100 is 28.999999999999996.
    expect(formatShare(0.07)).toBe('7%');
    expect(formatShare(0.29)).toBe('29%');
    expect(formatShare(0.57)).toBe('57%');
    expect(formatShare(0.5)).toBe('50%');
    expect(formatShare(1)).toBe('100%');
    expect(formatShare(0)).toBe('0%');
  });

  it('keeps the decimals a user typed, with a dot the grid can parse back', () => {
    expect(formatShare(0.3333)).toBe('33.33%');
    expect(formatShare(0.33333)).toBe('33.333%');
  });

  it('rounds an equal split to four decimals', () => {
    expect(formatShare(1 / 7)).toBe('14.2857%');
  });
});

describe('parseShare', () => {
  it.each([
    ['33.5', 0.335],
    ['33,5', 0.335],
    ['33.5 %', 0.335],
    ['0', 0],
    ['-20', -0.2],
    ['110%', 1.1],
  ])('reads %s', (typed, share) => {
    expect(parseShare(typed)).toBeCloseTo(share, 10);
  });

  it.each(['', 'abc', '1.2.3', '12a', null, undefined])('refuses %s', (typed) => {
    expect(parseShare(typed)).toBeNull();
  });
});
