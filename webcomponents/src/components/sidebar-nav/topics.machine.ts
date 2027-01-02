/**
 * Which topics of the navigation are open, by their number, as an XState machine with a single
 * state. Topics of another `source` start closed.
 */
import { assign, setup } from 'xstate';

export type TopicsEvent = { type: 'toggle'; topic: number } | { type: 'source'; source: string };

export const topicsMachine = setup({
  // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
  types: {} as {
    context: { source: string | undefined; open: readonly number[] };
    events: TopicsEvent;
  },
}).createMachine({
  id: 'topics',
  context: { source: undefined, open: [] },
  on: {
    toggle: {
      actions: assign({
        open: ({ context: { open }, event: { topic } }) =>
          open.includes(topic) ? open.filter((other) => other !== topic) : [...open, topic],
      }),
    },
    source: {
      guard: ({ context, event }) => event.source !== context.source,
      actions: assign({ source: ({ event }) => event.source, open: [] }),
    },
  },
});
