import { describe, expect, it } from 'vitest';
import { destination } from '../../src/domain/geo';
import { junctionCues } from '../../src/domain/junctions';
import type { Coord } from '../../src/domain/model';
import { buildGraph, type WayLine } from '../../src/domain/router';
import { straight, wanderingTrack } from './fixtures';

const START: [number, number] = [57.1, -3.6];
const at = (m: number, b = 0, from = START) => destination(from[0], from[1], b, m);
const way = (coords: [number, number][]): WayLine => ({ coords, cost: 1 });
const said = (turns: { announce: boolean; direction: string }[]) => turns.filter((t) => t.announce).map((t) => t.direction);

/** A path 1 km north with a side path leaving east at 400 m. */
function tee() {
  const junction = at(400);
  return {
    junction,
    graph: buildGraph([way(straight(START, 0, 400)), way(straight(junction, 0, 600)), way(straight(junction, 90, 500))]),
  };
}

describe('junction calls', () => {
  it('says nothing going straight on past a side path', () => {
    const { graph } = tee();
    const route: Coord[] = straight(START, 0, 1000);
    expect(said(junctionCues(route, graph).forward)).toEqual([]);
  });

  it('calls the turn where the route takes the side path', () => {
    const { graph, junction } = tee();
    const route: Coord[] = [...straight(START, 0, 400), ...straight(junction, 90, 500).slice(1)];
    const cues = junctionCues(route, graph);
    expect(said(cues.forward)).toEqual(['right']);
    expect(cues.forward.find((t) => t.announce)!.along).toBeCloseTo(400, -1);
    // The other way round, the same junction is a left turn.
    expect(said(cues.reverse)).toEqual(['left']);
  });

  it('says which branch at a fork', () => {
    const fork = at(400);
    const graph = buildGraph([way(straight(START, 0, 400)), way(straight(fork, 340, 500)), way(straight(fork, 20, 500))]);
    const left: Coord[] = [...straight(START, 0, 400), ...straight(fork, 340, 500).slice(1)];
    const right: Coord[] = [...straight(START, 0, 400), ...straight(fork, 20, 500).slice(1)];
    expect(said(junctionCues(left, graph).forward)).toEqual(['keep-left']);
    expect(said(junctionCues(right, graph).forward)).toEqual(['keep-right']);
  });

  it('shows a bend on a path with nowhere else to go, without saying it', () => {
    const corner = at(500);
    const path = [...straight(START, 0, 500), ...straight(corner, 90, 500).slice(1)];
    const cues = junctionCues(path, buildGraph([way(path)]));
    expect(cues.forward).toHaveLength(1);
    expect(cues.forward[0]!.announce).toBe(false);
  });

  it('says the bends of a stretch off the network', () => {
    const corner = at(500);
    const path = [...straight(START, 0, 500), ...straight(corner, 90, 500).slice(1)];
    // The network is somewhere else entirely.
    const elsewhere = buildGraph([way(straight(at(5000, 180), 0, 500))]);
    expect(said(junctionCues(path, elsewhere).forward)).toEqual(['right']);
  });

  it('makes no false calls along a wandering forest track', () => {
    // A straight path with side paths every 500 m, walked under trees.
    const lines: WayLine[] = [way(straight(START, 0, 3000))];
    for (let m = 250; m < 3000; m += 500) lines.push(way(straight(at(m), m % 1000 === 250 ? 90 : 270, 300)));
    const graph = buildGraph(lines);
    for (const seed of [7, 11, 13, 17, 19]) {
      const track = wanderingTrack(8, seed);
      expect(said(junctionCues(track, graph).forward)).toEqual([]);
    }
  });
});
