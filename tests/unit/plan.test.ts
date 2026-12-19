import { describe, expect, it } from 'vitest';
import type { PlanLeg, PlannedRoute } from '../../src/domain/model';
import { reversedRoute, reversePlan } from '../../src/domain/plan';

const plan: PlanLeg[] = [
  { to: [0, 0], mode: 'trail', coordinates: [[0, 0]] },
  { to: [1, 0], mode: 'trail', coordinates: [[0, 0], [0.5, 0.1], [1, 0]] },
  { to: [1, 1], mode: 'free', coordinates: [[1, 0], [1, 1]] },
];

describe('reversing a route', () => {
  it('runs each leg of a plan the other way, keeping how it was drawn', () => {
    const back = reversePlan(plan);
    expect(back.map((l) => l.to)).toEqual([[1, 1], [1, 0], [0, 0]]);
    expect(back[1]).toEqual({ to: [1, 0], mode: 'free', coordinates: [[1, 1], [1, 0]] });
    expect(back[2]).toEqual({ to: [0, 0], mode: 'trail', coordinates: [[1, 0], [0.5, 0.1], [0, 0]] });
    expect(reversePlan(back)).toEqual(plan);
  });

  it('swaps climb and descent and turns the line round', () => {
    const r: PlannedRoute = { id: 'r', name: 'Loop', source: 'planned', distanceMeters: 100, elevationGainMeters: 50, elevationLossMeters: 20, coordinates: [[0, 0, 10], [1, 0, 60]], plan: null, createdAt: 1, updatedAt: 1 };
    const back = reversedRoute(r);
    expect(back.coordinates).toEqual([[1, 0, 60], [0, 0, 10]]);
    expect(back.elevationGainMeters).toBe(20);
    expect(back.elevationLossMeters).toBe(50);
    expect(back.id).toBe('r');
  });
});
