/**
 * The category filter of the page's grids, as an XState machine with a single state. It asks the
 * grids for their categories when it starts; a grid that loads later tells them by itself.
 */
import { assign, fromCallback, setup } from 'xstate';
import { guardEffects } from '../../state/guard-effects';

export type GridFilterEvent =
  | { type: 'categories'; categories: readonly string[] }
  | { type: 'choose'; category: string };

export interface GridFilterEffects {
  /** Listens for the categories, until the function it returns is called, and asks for them. */
  readonly listen: (send: (event: GridFilterEvent) => void) => () => void;
  readonly tell: (category: string) => void;
}

export function createGridFilterMachine(effects: GridFilterEffects) {
  const { listen, tell } = guardEffects(effects);
  return setup({
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as {
      context: { categories: readonly string[]; category: string };
      events: GridFilterEvent;
    },
    actors: { listen: fromCallback<GridFilterEvent>(({ sendBack }) => listen(sendBack)) },
    actions: {
      tell: (_, category: string) => {
        tell(category);
      },
    },
  }).createMachine({
    id: 'gridFilter',
    context: { categories: [], category: '' },
    invoke: { src: 'listen' },
    on: {
      categories: { actions: assign({ categories: ({ event }) => event.categories }) },
      choose: {
        actions: [
          assign({ category: ({ event }) => event.category }),
          { type: 'tell', params: ({ event }) => event.category },
        ],
      },
    },
  });
}
