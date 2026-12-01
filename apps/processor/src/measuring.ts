// The balancer reports an isolate that sits in quarantine only to be measured
// as `measuring` (a new isolate without a stored load, one a bisect moved
// there), and its way out as a `measured` move. `quarantined` and `steady`
// are for offenders only (isoloop/isoloop#346). The pages show the two apart.

import type { PlacementState } from '@isoloop/balancer';

/**
 * Whether a placement is only being measured, not serving a quarantine. One a
 * bisect is still moving in (`moving`, its last move's reason `bisect`) is
 * on its way to be measured: until it arrives the balancer reports it as
 * `moving`, and its quarantine column would read as an offender's for that
 * moment (web#372).
 */
export const isMeasuring = (state: PlacementState | undefined, lastMove?: string): boolean =>
  state === 'measuring' || (state === 'moving' && lastMove === 'bisect');

/**
 * What a quarantine pool's column is called: `measuring` while every member is
 * only being measured, `quarantine` once an offender is in it.
 */
export const quarantineKind = (
  members: readonly { measuring: boolean }[],
): 'quarantine' | 'measuring' => (members.every((m) => m.measuring) ? 'measuring' : 'quarantine');
