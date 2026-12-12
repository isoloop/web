// What the query box publishes on `query` (decision 88): the plan with a
// fresh `planId`, so the engine stamps each progress record with the plan
// it's made under, and the output viewer can tell a late record of the last
// plan from one of the new plan.
import { newPlanId } from 'editor-contracts';
import type { QueryPlan } from '../../../engine/src/contract/plan.ts';

/** A `query` record's value: the plan and a fresh id. */
export const withPlanId = (plan: QueryPlan): QueryPlan & { planId: string } => ({
  ...plan,
  planId: newPlanId(),
});
