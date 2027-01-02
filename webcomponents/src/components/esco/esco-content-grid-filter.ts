import { css, unsafeCSS, type TemplateResult } from 'lit';
import { define } from '../../lib/define';
import { detailOf, listIn } from '../../lib/guards';
import { ActorController } from '../../state/actor-controller';
import { EscoElement } from './esco-element';
import { createGridFilterMachine } from './grid-filter.machine';
import { categorySelect, selectArrow, selectStyles } from './select';

/** `<esco-content-grid-filter>`: the category filter of the page's grids, anywhere on the page. */
export class EscoContentGridFilter extends EscoElement {
  readonly #filter = new ActorController(
    this,
    createGridFilterMachine({
      listen: (send) => {
        const onCategories = (event: Event) => {
          const categories = listIn(detailOf(event));
          send({
            type: 'categories',
            categories: categories.filter((category) => typeof category === 'string'),
          });
        };
        window.addEventListener('gridCategories', onCategories);
        window.dispatchEvent(new Event('gridNeedCategories'));
        return () => {
          window.removeEventListener('gridCategories', onCategories);
        };
      },
      tell: (detail) => {
        window.dispatchEvent(new CustomEvent('gridCategoryFilter', { bubbles: true, detail }));
      },
    }),
  );

  static override styles = [
    ...EscoElement.styles,
    selectStyles,
    css`
      select {
        background-image: ${unsafeCSS(selectArrow)};
      }
    `,
  ];

  protected override render(): TemplateResult {
    const { categories, category: selected } = this.#filter.snapshot.context;
    return categorySelect('grid-categories', categories, selected, (category) => {
      this.#filter.send({ type: 'choose', category });
    });
  }
}

define('esco-content-grid-filter', EscoContentGridFilter);
