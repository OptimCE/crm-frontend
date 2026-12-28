import { injectionShares, settledIterations, storedShares } from './injection-share.utils';

function close(actual: number[], expected: number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index], 9));
}

describe('injection shares', () => {
  it.each([
    ['one iteration', [1], [1]],
    ['everything at every iteration', [1, 0, 0], [1, 1, 1]],
    ['60 %, then the rest', [0.6, 0.4], [0.6, 1]],
    ['a half each time, then the rest', [0.5, 0.25, 0.25], [0.5, 0.5, 1]],
    ['some injection never handed out', [0.5, 0], [0.5, 0]],
    ['more than there is', [1, 0.2], [1, 1.2]],
    ['a negative share', [-0.2, 1.2], [-0.2, 1]],
  ])('%s', (_case, stored, read) => {
    close(injectionShares(stored), read);
    close(storedShares(read), stored);
  });

  it('allows for rounding: three stored thirds hand out everything', () => {
    close(injectionShares([0.3333, 0.3333, 0.3333]), [0.3333, 0.3333 / 0.6667, 1]);
  });

  it('settles the iterations that follow one handing out everything', () => {
    expect(settledIterations([1, 1, 1])).toEqual([false, true, true]);
    expect(settledIterations([0.6, 1, 1])).toEqual([false, false, true]);
    expect(settledIterations([0.6, 0.5, 1])).toEqual([false, false, false]);
    // Over 100 %: still to be corrected, so still open.
    expect(settledIterations([1, 1.2])).toEqual([false, false]);
  });
});
