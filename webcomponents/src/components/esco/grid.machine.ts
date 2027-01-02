/**
 * What the user looks for in a grid of portlets, as an XState machine.
 *
 * ```
 * closed   "toggleSearch" opens the search of a narrow grid
 * open     "toggleSearch" closes it, and clears the filters that nobody would see
 * ```
 *
 * In both states it listens to the other elements of the page, and tells them the categories that it
 * has not told yet.
 */
import { assign, emit, fromCallback, setup } from 'xstate';
import { guardEffects } from '../../state/guard-effects';

interface Categories {
  readonly categories: readonly string[];
  /** Whether a filter elsewhere on the page shows them. */
  readonly isShared: boolean;
}

export type GridEvent =
  | { type: 'search'; search: string }
  | { type: 'category'; category: string }
  | { type: 'toggleSearch' }
  | { type: 'width'; width: number }
  /** The grid's categories after it rendered. */
  | ({ type: 'categories' } & Categories)
  /** A filter on the page asks for them. */
  | ({ type: 'asked' } & Categories)
  /** Another element of the page changed the favorites. */
  | { type: 'changedElsewhere' };

export interface GridContext {
  search: string;
  category: string;
  width: number | undefined;
  told: readonly string[];
}

export interface GridEffects {
  /** Tells what happens on the page and to the grid, until the function it returns is called. */
  readonly listen: (send: (event: GridEvent) => void) => () => void;
  readonly tell: (categories: readonly string[]) => void;
  readonly reload: () => void;
}

export function createGridMachine(effects: GridEffects) {
  const { listen, tell, reload } = guardEffects(effects);
  return setup({
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion, typescript/no-unsafe-type-assertion -- XState reads the machine's types from it
    types: {} as {
      context: GridContext;
      events: GridEvent;
      /** The search has to get the focus once it is there. */
      emitted: { type: 'searchOpened' };
    },
    actors: { listen: fromCallback<GridEvent>(({ sendBack }) => listen(sendBack)) },
    actions: {
      reload,
      tell: (_, { categories, isShared }: Categories) => {
        if (isShared && categories.length > 0) {
          tell(categories);
        }
      },
    },
  }).createMachine({
    id: 'grid',
    context: { search: '', category: '', width: undefined, told: [] },
    invoke: { src: 'listen' },
    initial: 'closed',
    on: {
      search: { actions: assign({ search: ({ event }) => event.search }) },
      category: { actions: assign({ category: ({ event }) => event.category }) },
      width: { actions: assign({ width: ({ event }) => event.width }) },
      categories: {
        guard: ({ context, event }) =>
          JSON.stringify(event.categories) !== JSON.stringify(context.told),
        actions: [
          assign({ told: ({ event }) => event.categories }),
          { type: 'tell', params: ({ event }) => event },
        ],
      },
      asked: {
        actions: [
          assign({ told: ({ event }) => event.categories }),
          { type: 'tell', params: ({ event }) => event },
        ],
      },
      changedElsewhere: { actions: 'reload' },
    },
    states: {
      closed: { on: { toggleSearch: { target: 'open', actions: emit({ type: 'searchOpened' }) } } },
      open: {
        on: {
          toggleSearch: { target: 'closed', actions: assign({ search: '', category: '' }) },
        },
      },
    },
  });
}
