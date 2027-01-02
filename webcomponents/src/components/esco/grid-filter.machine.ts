/**
 * The category filter of the page's grids, as an XState machine with a single state. It asks the
 * grids for their categories when it starts; a grid that loads later tells them by itself.
 */
import { createCallbackLogic, setup, types } from 'xstate';
import { eventsOf } from '../../state/schemas';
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
    schemas: {
      context: types<{ categories: readonly string[]; category: string }>(),
      events: eventsOf<GridFilterEvent>(),
    },
    actors: { listen: createCallbackLogic<GridFilterEvent>(({ sendBack }) => listen(sendBack)) },
  }).createMachine({
    id: 'gridFilter',
    context: { categories: [], category: '' },
    invoke: { src: 'listen' },
    on: {
      categories: ({ event: { categories } }) => ({ context: { categories } }),
      choose: ({ event: { category } }, enq) => {
        enq(tell, category);
        return { context: { category } };
      },
    },
  });
}
