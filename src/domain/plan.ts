// ============================================================
// Changing a route's shape as a whole: running it the other way.
// (The planner's own edits live with the planner.)
// ============================================================

import type { PlanLeg, PlannedRoute } from './model';

/** The same route the other way round: its line, its climb and descent, and its plan. */
export function reversedRoute(r: PlannedRoute): PlannedRoute {
  const plan = r.plan?.length ? reversePlan(r.plan) : null;
  return {
    ...r,
    coordinates: [...r.coordinates].reverse(),
    elevationGainMeters: r.elevationLossMeters,
    elevationLossMeters: r.elevationGainMeters,
    plan,
    updatedAt: Date.now(),
  };
}

/** A plan's legs the other way: each leg ends where the one before it began. */
export function reversePlan(plan: readonly PlanLeg[]): PlanLeg[] {
  const last = plan[plan.length - 1]!;
  const out: PlanLeg[] = [{ to: last.to, mode: plan[0]!.mode, coordinates: [[last.to[0], last.to[1]]] }];
  for (let i = plan.length - 1; i >= 1; i--) {
    out.push({ to: plan[i - 1]!.to, mode: plan[i]!.mode, coordinates: [...plan[i]!.coordinates].reverse() });
  }
  return out;
}

