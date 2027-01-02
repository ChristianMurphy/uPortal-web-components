import type { LitElement } from 'lit';
import { ActorController } from '../state/actor-controller';
import { createFillMachine, isMadeFrom } from '../state/fill.machine';
import { sendCurrent } from '../state/send-current';
import { cleanCss } from './clean-css';
import { cleanHtml, stylesIn, type FoundStyle } from './clean-html';
import { parseHtml } from './parse-html';
import { runAgain, startWork, type Work } from './patience';
import { fetchStyles } from './portal-api';

export interface MarkupOptions {
  /** Shows it as it is. */
  readonly isRaw: boolean;
  /** Whether it comes from the page's own origin. Then forms, styles and named elements stay. */
  readonly isOwn: boolean;
  /** The other origins that forms may post to, separated by spaces. */
  readonly formOrigins: string;
  /** Names of custom elements that the page lets the markup use, separated by spaces. */
  readonly customElements: string;
}

/** A portlet that shows portlets could show itself, and its templates could read what the user can. */
const RENDERERS = /^(?:content-(?:portlet|widget)-renderer|dashboard-(?:carousel|content-grid))$/;

/** The style sheets of one portlet that count. */
const SHEETS = 50;

function clean(
  html: string | DocumentFragment,
  { isOwn, formOrigins, customElements }: MarkupOptions,
  isInForm: boolean,
  checkTime: Work,
): DocumentFragment {
  const named = customElements.split(/\s+/);
  return cleanHtml(
    html,
    {
      profile: 'portlet',
      fieldsOnly: !isOwn || isInForm,
      formOrigins,
      keepsElement: (name) => isOwn && named.includes(name) && !RENDERERS.test(name),
    },
    checkTime,
  );
}

/**
 * Cleans a part of the markup by itself. What it leaves open ends there, and so it cannot make the
 * markup after it a part of an address.
 */
export function cleanPart(
  html: string,
  options: MarkupOptions,
  isInForm: boolean,
  checkTime: Work,
): string {
  const container = document.implementation.createHTMLDocument().createElement('div');
  container.append(clean(html, options, isInForm, checkTime));
  for (const field of container.querySelectorAll('[form]')) {
    // It could join a form of the markup around it. A field in a form can hide the method
    Element.prototype.removeAttribute.call(field, 'form');
  }
  for (const form of container.querySelectorAll('form[id]')) {
    // Fields of the markup around it could join this one.
    Element.prototype.removeAttribute.call(form, 'id');
  }
  return container.innerHTML;
}

const isSame = (one: FoundStyle, other: FoundStyle) =>
  one.href !== undefined && one.href === other.href && one.media === other.media;

/** The text of a style sheet with where it is, or undefined for one of another origin. */
async function loadStyle({ css, href = '' }: FoundStyle) {
  return css === undefined ? fetchStyles(href) : { css, base: document.baseURI };
}

/** Cleans a style sheet, later when only others used up the time. Undefined when it cannot be. */
async function cleanStyle(
  { css, base }: { readonly css: string; readonly base: string },
  isShown: () => boolean,
  isAgain = false,
): Promise<CSSStyleSheet | undefined> {
  try {
    return cleanCss(css, base, '.foreign-content', startWork(isAgain));
  } catch (error) {
    console.error(error);
    return new Promise((resolve) => {
      const isQueued = runAgain(error, () => {
        resolve(isShown() ? cleanStyle({ css, base }, isShown, true) : undefined);
      });
      if (!isQueued) {
        resolve(undefined);
      }
    });
  }
}

/**
 * Fills the element with the class `foreign-content` in a component's shadow root with markup from
 * elsewhere: cleaned, or as it is when the page wants it raw. The nodes stay until the markup or an
 * option changes, so a form keeps what the user typed.
 */
export class Markup {
  readonly #host: LitElement;
  readonly #failure: () => string;
  readonly #actor: ActorController<
    ReturnType<typeof createFillMachine<readonly FoundStyle[]>>,
    undefined
  >;
  /** The style sheets of the markup, among those of the component and of elements in the markup. */
  #sheets: readonly CSSStyleSheet[] = [];
  /** Another object after the element was emptied, so that it is filled again. */
  #emptied = {};
  readonly #loads = new WeakMap<readonly FoundStyle[], Promise<void>>();

  /** `failure` gives the text for markup that cannot be shown. */
  constructor(host: LitElement, failure: () => string) {
    this.#host = host;
    this.#failure = failure;
    this.#actor = new ActorController(
      host,
      createFillMachine<readonly FoundStyle[]>(async (styles = []) => {
        // After a move it goes on with what is under way
        const before = this.#loads.get(styles);
        const load = before ?? this.#showStyles(styles);
        this.#loads.set(styles, load);
        await load;
      }),
      // It fills an element that is there, so the host has nothing to render
      { selector: () => undefined },
    );
  }

  /** For `updated`: the content that the component rendered an element for. */
  show(html: string, options: MarkupOptions): void {
    const element = this.#host.renderRoot.querySelector('.foreign-content');
    if (!element) {
      return;
    }
    const values = [element, JSON.stringify([html, options]), this.#emptied];
    sendCurrent(this.#actor, {
      type: 'fill',
      values,
      make: (isAgain) => this.#fill(element, html, options, isAgain),
    });
    if (!isMadeFrom(this.#actor.snapshot.context, values)) {
      // Out of the page: nothing of before goes back into it
      this.#adopt([]);
      element.replaceChildren();
      this.#emptied = {};
    }
  }

  /** Gives the style sheets that the markup has. */
  #fill(
    element: Element,
    html: string,
    options: MarkupOptions,
    isAgain: boolean,
  ): readonly FoundStyle[] {
    this.#adopt([]);
    if (options.isRaw) {
      element.innerHTML = html;
      return [];
    }
    try {
      const checkTime = startWork(isAgain);
      const parsed = parseHtml(html, checkTime);
      element.replaceChildren(clean(parsed, options, false, checkTime));
      return options.isOwn ? stylesIn(parsed) : [];
    } catch (error) {
      const notice = document.createElement('p');
      notice.className = 'notice';
      notice.setAttribute('role', 'alert');
      notice.textContent = this.#failure();
      element.replaceChildren(notice);
      throw error;
    }
  }

  /** Adopts each style sheet as soon as it is there, in the order of the markup. */
  async #showStyles(styles: readonly FoundStyle[]): Promise<void> {
    const isShown = () => this.#actor.snapshot.context.result?.value === styles;
    const found = styles
      // The last of the same counts
      .filter((style, index) => !styles.slice(index + 1).some((later) => isSame(style, later)))
      .slice(0, SHEETS);
    const sheets: (CSSStyleSheet | undefined)[] = found.map(() => undefined);
    await Promise.all(
      found.map(async (style, index) => {
        const loaded = await loadStyle(style).catch(console.error);
        const sheet = loaded && isShown() ? await cleanStyle(loaded, isShown) : undefined;
        if (sheet && isShown()) {
          sheet.media.mediaText = style.media;
          sheets[index] = sheet;
          this.#adopt(sheets.filter((known) => known !== undefined));
        }
      }),
    );
  }

  #adopt(sheets: readonly CSSStyleSheet[]): void {
    const root = this.#host.shadowRoot;
    if (root) {
      const others = root.adoptedStyleSheets.filter((sheet) => !this.#sheets.includes(sheet));
      this.#sheets = sheets;
      root.adoptedStyleSheets = [...others, ...sheets];
    }
  }
}
