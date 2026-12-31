import { noChange, type ElementPart } from 'lit';
import { directive, Directive } from 'lit/directive.js';
import { cleanHtml } from './clean-html';

export type MarkupMode = 'raw' | 'with-forms' | 'without-forms';

/**
 * Fills an element with markup, as `<div ${markup(html, mode)}>`: cleaned, with forms or without, or as
 * it is for `raw`. The nodes stay until one of them changes, so a form keeps what the user typed.
 */
class MarkupDirective extends Directive {
  #shown: string | undefined;
  #mode: MarkupMode | undefined;

  render(_html: string, _mode: MarkupMode): typeof noChange {
    return noChange;
  }

  override update(
    { element }: ElementPart,
    [html, mode]: [html: string, mode: MarkupMode],
  ): typeof noChange {
    if (html !== this.#shown || mode !== this.#mode) {
      this.#shown = html;
      this.#mode = mode;
      if (mode === 'raw') {
        element.innerHTML = html;
      } else {
        const fieldsOnly = mode === 'without-forms';
        element.replaceChildren(cleanHtml(html, { profile: 'portlet', fieldsOnly }));
      }
    }
    return this.render(html, mode);
  }
}

export const markup = directive(MarkupDirective);
