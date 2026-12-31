import type { LitElement, ReactiveController } from 'lit';
import { cleanCss } from './clean-css';
import { cleanHtml, stylesIn, type FoundStyle } from './clean-html';

export interface MarkupOptions {
  /** Shows it as it is. */
  readonly isRaw: boolean;
  /** Whether it comes from the page's own origin. Then forms, custom elements and styles stay. */
  readonly isOwn: boolean;
  /** Names of custom elements that stay before the page defines them, separated by spaces. */
  readonly customElements: string;
}

/** Another site could ask for a password with a form, or look like the portal. */
async function loadSheet(found: FoundStyle, scope: string): Promise<CSSStyleSheet[]> {
  if ('css' in found) {
    return [cleanCss(found.css, document.baseURI, scope)];
  }
  try {
    const address = new URL(found.href, document.baseURI);
    if (address.origin !== location.origin) {
      return [];
    }
    const response = await fetch(address.href, { credentials: 'same-origin' });
    const isOwn = !response.url || new URL(response.url).origin === location.origin;
    return response.ok && isOwn ? [cleanCss(await response.text(), address.href, scope)] : [];
  } catch (error) {
    console.error(error);
    return [];
  }
}

/**
 * Fills the element with the class `foreign-content` in a component's shadow root with markup from
 * elsewhere: cleaned, or as it is when the page wants it raw. The nodes stay until the markup or an
 * option changes, so a form keeps what the user typed.
 */
export class Markup implements ReactiveController {
  readonly #host: LitElement;
  #filled: Element | undefined;
  #shown = '';
  #own: readonly CSSStyleSheet[] | undefined;

  constructor(host: LitElement) {
    this.#host = host;
    host.addController(this);
  }

  // A controller has to have a method of its life cycle
  hostConnected(): void {}

  /** For `updated`: the content that the component rendered an element for. */
  show(html: string, options: MarkupOptions): void {
    const root = this.#host.renderRoot;
    const element = root.querySelector('.foreign-content');
    const shown = JSON.stringify([html, options]);
    if (
      !element ||
      !(root instanceof ShadowRoot) ||
      (element === this.#filled && shown === this.#shown)
    ) {
      return;
    }
    this.#filled = element;
    this.#shown = shown;
    this.#own ??= [...root.adoptedStyleSheets];
    const own = this.#own;
    root.adoptedStyleSheets = [...own];
    if (options.isRaw) {
      element.innerHTML = html;
      return;
    }
    const listed = options.customElements.split(/\s+/);
    element.replaceChildren(
      cleanHtml(html, {
        profile: 'portlet',
        fieldsOnly: !options.isOwn,
        keepsElement: (name) =>
          options.isOwn && (customElements.get(name) !== undefined || listed.includes(name)),
      }),
    );
    if (options.isOwn) {
      void Promise.all(stylesIn(html).map((found) => loadSheet(found, '.foreign-content'))).then(
        (sheets) => {
          if (this.#shown === shown && this.#filled === element) {
            root.adoptedStyleSheets = [...own, ...sheets.flat()];
          }
        },
      );
    }
  }
}
