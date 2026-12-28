/**
 * An iteration's injection percentage, stored and read.
 *
 * It is stored as a fraction of the WHOLE injection, and what an iteration leaves always goes to
 * the next one in full. A key that hands out everything at every iteration is stored 1 / 0 / 0.
 * People read and type the other figure: the share of the injection still in reserve that the
 * iteration hands out, 100 % / 100 % / 100 % for that key.
 *
 * Mirrors `injectionShares` in crm-backend (`src/modules/keys/conformity/shares.ts`).
 */

/** Rounding allowed on a total, as the backend allows it when no regulator says otherwise. */
const TOLERANCE = 0.001;

/** Stored fractions, in the order the iterations run, to the shares people read. */
export function injectionShares(stored: number[]): number[] {
  let released = 0;
  return stored.map((share) => {
    const reserve = 1 - released;
    released += share;
    if (share >= 0 && Math.abs(released - 1) <= TOLERANCE) return 1;
    // Nothing left to hand out: only 0 is right, and it reads 100 %.
    if (reserve <= TOLERANCE) return share > 0 ? 1 + share : share < 0 ? share : 1;
    return share / reserve;
  });
}

/** The shares people read to the stored fractions: what `injectionShares` undoes. */
export function storedShares(read: number[]): number[] {
  let reserve = 1;
  return read.map((share) => {
    const stored =
      reserve > TOLERANCE ? share * reserve : share > 1 ? share - 1 : share < 0 ? share : 0;
    reserve -= stored;
    return stored;
  });
}

/**
 * For each iteration, whether the previous ones already hand out the whole injection. It then
 * receives their whole surplus, and there is nothing left to choose.
 */
export function settledIterations(read: number[]): boolean[] {
  const stored = storedShares(read);
  let reserve = 1;
  return read.map((share, index) => {
    const settled = index > 0 && reserve <= TOLERANCE && share === 1;
    reserve -= stored[index];
    return settled;
  });
}
