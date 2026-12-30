import { setImmediate } from 'node:timers/promises';
import { Injectable, Logger } from '@nestjs/common';
import { ProblemException } from '../../shared/problem.js';
import { type MatchingInput, type Profile, type Proposal, RoundMatcher } from '../rounds/candidates.js';
import { bestSubject, type Components, type Edge, edgeBetween } from './edges.js';
import { optionsFor, type Run, runsOf, type Slot, startsFor, trim } from './schedule.js';

/** `components` explains each session, in the same order. It is for debugging and never leaves the service. */
export interface Candidate extends Proposal {
  components: Components[];
}

interface Exchange {
  key: string;
  kind: Proposal['kind'];
  edges: Edge[];
  members: string[];
  score: number;
  tie: number;
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// Ties need a fixed order that favours nobody. Sorting them by ID would leave the same people out of every large round.
function shuffled(key: string) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  return hash;
}
const mean = (scores: number[]) => Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);

/** Bounds for a large round. A cut is logged because the selection is then only the best among what it received. */
export const limits = { edgesPerPerson: 24, exchangesPerPerson: 12, schedules: 6 };

@Injectable()
export class CycleMatcher extends RoundMatcher {
  override async generate(input: MatchingInput): Promise<Candidate[]> {
    const pause = pacer(input.renew);
    const people = input.profiles.filter(p => input.venues.get(p.id) && input.roster.has(p.id));
    const byId = new Map(people.map(p => [p.id, p]));
    const graph = await edgesOf(people, input, pause);
    const exchanges = await enumerate(people, graph, pause);

    const accepted = new Map<string, number>();
    const count = (id: string) => accepted.get(id) ?? 0;
    const layers: Set<string>[] = [];
    const candidates: { exchange: Exchange; layer: number; turn: number; candidate: Omit<Candidate, 'id'> }[] = [];
    const chosen: { exchange: Exchange; layer: number; runs: Run[] }[] = [];
    const options = (exchange: Exchange) => {
      const { minutes } = byId.get(exchange.members[0]!)!;
      return optionsFor(exchange.edges.map(edge => startsFor(edge, minutes, input)), minutes, slots => qualityOf(exchange, slots));
    };
    const accept = (exchange: Exchange) => {
      const runs = runsOf(options(exchange));
      if (!runs.length) return;
      // Exchanges in one layer share nobody. A search that runs out of time has then covered more people.
      let layer = layers.findIndex(used => !exchange.members.some(id => used.has(id)));
      if (layer < 0) layer = layers.push(new Set()) - 1;
      for (const id of exchange.members) {
        accepted.set(id, count(id) + 1);
        layers[layer]!.add(id);
      }
      chosen.push({ exchange, layer, runs });
    };
    const left: Exchange[] = [];
    for (const exchange of exchanges) {
      await pause();
      if (exchange.members.some(id => count(id) >= limits.exchangesPerPerson)) left.push(exchange);
      else accept(exchange);
    }
    // Someone whose partners were all taken still gets an option.
    for (const exchange of left) {
      await pause();
      if (exchange.members.some(id => !count(id))) accept(exchange);
    }
    // Which hours are worth keeping depends on the other exchanges of the same people, so choose them at the end.
    // The options are calculated again because keeping all of them for a large round takes too much memory.
    const byPerson = new Map(people.map(p => [p.id, new Set<(typeof chosen)[number]>()]));
    for (const item of chosen) for (const id of item.exchange.members) byPerson.get(id)!.add(item);
    for (const item of chosen) {
      await pause();
      const { exchange, layer } = item;
      const others = new Set(exchange.members.flatMap(id => [...byPerson.get(id)!]));
      others.delete(item);
      const schedules = trim(options(exchange), limits.schedules, [...others].flatMap(other => other.runs));
      for (const [turn, slots] of schedules.entries()) candidates.push({ exchange, layer, turn, candidate: candidateOf(exchange, slots) });
    }
    if (graph.cut || left.length) Logger.warn(`Round of ${people.length} people: weaker exchanges were left out`, CycleMatcher.name);
    // The selector breaks ties and starts its search in ID order, so the ID carries the rank.
    return candidates
      .sort((a, b) => a.layer - b.layer || a.turn - b.turn || b.candidate.quality - a.candidate.quality ||
        a.exchange.tie - b.exchange.tie || order(a.exchange.key, b.exchange.key))
      .map(({ candidate }, rank) => ({ ...candidate, id: String(rank).padStart(6, '0') }));
  }
}

const qualityOf = ({ edges }: Exchange, slots: Slot[]) => mean(edges.map((edge, i) => bestSubject(edge, slots[i]!.end).score));

function candidateOf({ key, kind, edges }: Exchange, slots: Slot[]): Omit<Candidate, 'id'> {
  const chosen = edges.map((edge, i) => bestSubject(edge, slots[i]!.end));
  return {
    exchangeKey: key, kind, components: chosen.map(({ components }) => components), quality: mean(chosen.map(({ score }) => score)),
    sessions: edges.map(({ teacherId, learnerId }, i) => {
      const { subjectId, topicIds } = chosen[i]!;
      const { start, end, campusId } = slots[i]!;
      return { teacherId, learnerId, subjectId, topicIds, start, end, campusId, modality: campusId === null ? 'online' : 'in_person' };
    }),
  };
}

/** Yields to the event loop and renews the job lease during long calculations. */
function pacer(renew: MatchingInput['renew']) {
  let yielded = performance.now();
  let renewed = yielded;
  return async () => {
    if (performance.now() - yielded < 10) return;
    await setImmediate();
    yielded = performance.now();
    if (yielded - renewed < 10_000) return;
    if (!await renew()) throw new ProblemException('STATE_CONFLICT');
    renewed = performance.now();
  };
}

interface Graph {
  /** Every edge, by teacher and then by learner. */
  all: Map<string, Map<string, Edge>>;
  /** The ones used to look for groups of three: the best of each teacher and the best of each learner. */
  best: Map<string, Edge[]>;
  cut: boolean;
}

async function edgesOf(people: Profile[], input: MatchingInput, pause: () => Promise<void>): Promise<Graph> {
  const all = new Map(people.map(p => [p.id, new Map<string, Edge>()]));
  const teaching = new Map(people.map(p => [p.id, [] as { edge: Edge; tie: number }[]]));
  const learning = new Map(people.map(p => [p.id, [] as { edge: Edge; tie: number }[]]));
  for (const teacher of people) {
    for (const learner of people) {
      await pause();
      const edge = edgeBetween(teacher, learner, input);
      if (!edge) continue;
      const ranked = { edge, tie: shuffled(teacher.id + '>' + learner.id) };
      all.get(teacher.id)!.set(learner.id, edge);
      teaching.get(teacher.id)!.push(ranked);
      learning.get(learner.id)!.push(ranked);
    }
  }
  const kept = new Set<Edge>();
  for (const lists of [teaching, learning]) {
    for (const list of lists.values()) {
      list.sort((a, b) => b.edge.score - a.edge.score || a.tie - b.tie);
      for (const { edge } of list.slice(0, limits.edgesPerPerson)) kept.add(edge);
    }
  }
  const best = new Map([...all].map(([id, edges]) => [id, [...edges.values()].filter(edge => kept.has(edge))]));
  return { all, best, cut: [...all.values()].some(edges => [...edges.values()].some(edge => !kept.has(edge))) };
}

/** Pairs, trios and chains that start with a volunteer tutor, best first. Rotations of a cycle are the same exchange. */
async function enumerate(people: Profile[], { all, best }: Graph, pause: () => Promise<void>) {
  const exchanges: Exchange[] = [];
  const add = (kind: Exchange['kind'], edges: Edge[]) => {
    const members = [...new Set(edges.flatMap(edge => [edge.teacherId, edge.learnerId]))];
    const key = JSON.stringify([kind, ...members]);
    exchanges.push({ key, kind, edges, members, score: mean(edges.map(edge => edge.score)), tie: shuffled(key) });
  };
  for (const { id, role } of people) {
    for (const first of all.get(id)!.values()) {
      await pause();
      if (role === 'volunteer_tutor') add('chain', [first]);
      else {
        const back = all.get(first.learnerId)!.get(id);
        if (back && id < first.learnerId) add('cycle', [first, back]);
      }
    }
    for (const first of best.get(id)!) {
      for (const second of best.get(first.learnerId)!) {
        await pause();
        if (role === 'volunteer_tutor') {
          add('chain', [first, second]);
          continue;
        }
        const back = all.get(second.learnerId)!.get(id);
        // Start each trio at its smallest ID. Both orientations remain, they are different exchanges.
        if (back && id < first.learnerId && id < second.learnerId) add('cycle', [first, second, back]);
      }
    }
  }
  return exchanges.sort((a, b) => b.score - a.score || a.tie - b.tie || order(a.key, b.key));
}
