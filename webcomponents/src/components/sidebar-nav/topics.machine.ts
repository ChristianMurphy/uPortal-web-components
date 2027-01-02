/**
 * Which topics of the navigation are open, by their number, as an XState machine with a single
 * state. Topics of another `source` start closed.
 */
import { setup, types } from 'xstate';
import { eventsOf } from '../../state/schemas';

export type TopicsEvent = { type: 'toggle'; topic: number } | { type: 'source'; source: string };

export const topicsMachine = setup({
  schemas: {
    context: types<{ source: string | undefined; open: readonly number[] }>(),
    events: eventsOf<TopicsEvent>(),
  },
}).createMachine({
  id: 'topics',
  context: { source: undefined, open: [] },
  on: {
    toggle: ({ context: { open }, event: { topic } }) => ({
      context: {
        open: open.includes(topic) ? open.filter((other) => other !== topic) : [...open, topic],
      },
    }),
    source: ({ context, event: { source } }) =>
      source === context.source ? undefined : { context: { source, open: [] } },
  },
});
