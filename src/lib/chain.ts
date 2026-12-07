import type { Commitment, Consequence } from '../types';

/**
 * Chain rule (SPEC §6):
 * - Commitments never display a chain.
 * - Consequence chain_length = count of consequences in its ancestry including itself,
 *   plus 1 if the root is a standalone consequence (standalone counts).
 * - A standalone consequence itself is 1 (hidden). Linked-on-standalone is 2.
 * - Commitment root counts 0: first linked consequence is 1 (hidden), next is 2 ("2nd time missed").
 */

export function chainLength(
  target: Consequence,
  consequences: Consequence[],
  commitments: Commitment[],
): number {
  const byId = new Map(consequences.map((c) => [c.id, c]));
  let count = 0;
  let cur: Consequence | undefined = target;
  let rootIsStandalone = false;
  while (cur) {
    count += 1;
    if (cur.parentConsequenceId) {
      cur = byId.get(cur.parentConsequenceId);
      if (!cur) break;
    } else if (cur.parentCommitmentId) {
      const parent = commitments.find((c) => c.id === cur!.parentCommitmentId);
      rootIsStandalone = false;
      void parent;
      break;
    } else {
      // standalone root — this cur already counted
      rootIsStandalone = true;
      break;
    }
  }
  // Standalone already counted in loop; just return count.
  // (Root-standalone counting is inherent: standalone is a consequence in the chain.)
  void rootIsStandalone;
  return count;
}

export function chainOrdinal(
  target: Consequence,
  consequences: Consequence[],
  commitments: Commitment[],
): string | null {
  const n = chainLength(target, consequences, commitments);
  if (n <= 1) return null;
  const suffix = n === 2 ? 'nd' : n === 3 ? 'rd' : 'th';
  return `${n}${suffix} time missed`;
}
