import DOMPurify from 'dompurify';
import { safeAction, safeImage, safeUrl } from './safe-url';

const words = (...lines: string[]): string[] => lines.flatMap((line) => line.split(' '));

const ELEMENTS = words(
  // Text
  'a abbr b bdi bdo big br cite code del dfn em font i ins kbd mark q s samp small span strike',
  'strong sub sup time tt u var wbr',
  // Structure
  'address article aside blockquote center dd details div dl dt figcaption figure footer h1 h2 h3',
  'h4 h5 h6 header hr img li main nav ol p pre section summary ul',
  'caption table tbody td tfoot th thead tr',
  // Forms
  'button datalist fieldset input label legend meter optgroup option output progress select',
  'textarea',
);

const ATTRIBUTES = words(
  'cite color datetime dir lang open reversed start style title',
  'align alt border cellpadding cellspacing colspan headers height href rowspan scope src',
  'target valign width',
  'action autocomplete checked cols disabled enctype for id list max maxlength method min',
  'minlength multiple name pattern placeholder readonly required rows selected size step type',
  'value',
);

const PORTLET_ATTRIBUTES = words(
  'class role tabindex',
  'aria-atomic aria-busy aria-checked aria-controls aria-current aria-describedby aria-details',
  'aria-disabled aria-errormessage aria-expanded aria-haspopup aria-hidden aria-invalid',
  'aria-keyshortcuts aria-label aria-labelledby aria-level aria-live aria-modal aria-multiline',
  'aria-multiselectable aria-orientation aria-owns aria-placeholder aria-posinset aria-pressed',
  'aria-readonly aria-relevant aria-required aria-roledescription aria-selected aria-setsize',
  'aria-sort aria-valuemax aria-valuemin aria-valuenow aria-valuetext',
);

/** Elements that go together with what is in them. Of any other element only the tag goes. */
const DROPPED = words(
  'audio colgroup embed head iframe math noembed noframes noscript object plaintext script style',
  'svg template title video xmp',
);

/** The parts of a `style` attribute that stay: how text looks, but not where anything is. */
const TEXT_STYLES =
  /^(?:color|background-color|font-(?:size|style|weight)|text-align|text-decoration(?:-(?:color|line|style))?)$/;
/** These stay as well on an image and in a table. */
const SIZES = /^(?:width|height)$/;
/** What a portlet can set besides: the look of a box, but not a place over the page. */
const BOX_STYLES =
  /^(?:font-family|line-height|text-(?:indent|transform)|vertical-align|white-space(?:-collapse)?|text-wrap(?:-mode)?|list-style-type|display|float|clear|(?:min-|max-)?(?:width|height)|(?:margin|padding)-\w+|border-(?:top|right|bottom|left)-(?:color|style|width)|border-[\w-]+-radius|border-(?:collapse|spacing))$/;

interface Profile {
  readonly attributes: readonly string[];
  readonly data: boolean;
  readonly keepsStyle: (name: string, element: Element) => boolean;
}

/**
 * `strict` is for short texts of another system, such as a notification. `portlet` is for the
 * markup of a portlet or a widget: it keeps classes, roles, ARIA and data attributes, and the look of
 * boxes.
 */
const PROFILES = {
  strict: {
    attributes: ATTRIBUTES,
    data: false,
    keepsStyle: (name, element) =>
      TEXT_STYLES.test(name) ||
      (SIZES.test(name) && Element.prototype.matches.call(element, 'img, table, td, th')),
  },
  portlet: {
    attributes: [...ATTRIBUTES, ...PORTLET_ATTRIBUTES],
    data: true,
    keepsStyle: (name) => TEXT_STYLES.test(name) || BOX_STYLES.test(name),
  },
} as const satisfies Record<string, Profile>;

export interface CleanHtmlOptions {
  readonly profile: keyof typeof PROFILES;
  /** Leaves out `<form>` tags but keeps what is in them, for markup of another origin. */
  readonly fieldsOnly?: boolean;
}

/** The part of the HTML Sanitizer API used here, which TypeScript's DOM types do not have yet. */
interface SanitizingElement extends HTMLElement {
  setHTML(
    html: string,
    options: {
      sanitizer: {
        elements: string[];
        attributes: string[];
        replaceWithChildrenElements: string[];
        comments: boolean;
        dataAttributes: boolean;
      };
    },
  ): void;
}

/** Chrome had an earlier form of the API behind a flag, without this method. */
function hasSanitizer(element: HTMLElement): element is SanitizingElement {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- not in the DOM types yet
  const { Sanitizer } = window as unknown as { Sanitizer?: { prototype: object } };
  return (
    Sanitizer !== undefined &&
    'replaceElementWithChildren' in Sanitizer.prototype &&
    'setHTML' in element
  );
}

/** The elements that are not allowed, but whose content is wanted. */
function unwrapped(container: HTMLElement, html: string, elements: string[]): string[] {
  container.innerHTML = html;
  const names = Array.from(container.querySelectorAll('*'), (element) =>
    element.namespaceURI === container.namespaceURI ? element.localName : '',
  );
  return [...new Set(names)].filter(
    (name) => name !== '' && !elements.includes(name) && !DROPPED.includes(name),
  );
}

function sanitize(
  html: string,
  elements: string[],
  { attributes, data }: Profile,
): DocumentFragment {
  // In a document of its own nothing loads or runs before the cleaning is done
  const container = document.implementation.createHTMLDocument().createElement('div');
  if (hasSanitizer(container)) {
    const replaceWithChildrenElements = unwrapped(container, html, elements);
    container.setHTML(html, {
      sanitizer: {
        elements,
        attributes: [...attributes],
        replaceWithChildrenElements,
        comments: false,
        dataAttributes: data,
      },
    });
    // Not one of the page, where an image loads before its address is checked
    const cleaned = container.ownerDocument.createDocumentFragment();
    cleaned.append(...container.childNodes);
    return cleaned;
  }
  // Safari has no Sanitizer API yet. Without this branch the library can go.
  const cleaned: DocumentFragment | null = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: elements,
    ALLOWED_ATTR: [...attributes],
    FORBID_CONTENTS: DROPPED,
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: data,
    // It would drop fields with names such as "title", to protect properties of the document that
    // elements in a shadow root do not hide
    SANITIZE_DOM: false,
    RETURN_DOM_FRAGMENT: true,
  });
  return cleaned ?? document.createDocumentFragment();
}

// A field of a form can hide the methods of the form
const read = (element: Element, name: string): string | null =>
  Element.prototype.getAttribute.call(element, name);
const write = (element: Element, name: string, value: string | undefined): void => {
  if (value === undefined) {
    Element.prototype.removeAttribute.call(element, name);
  } else {
    Element.prototype.setAttribute.call(element, name, value);
  }
};

/** Leaves only the styles of the profile, with plain values and colors. */
function cleanStyle(element: Element, { keepsStyle }: Profile): string | undefined {
  const { style } = document.createElement('span');
  style.cssText = read(element, 'style') ?? '';
  for (const name of Array.from(style)) {
    const value = style.getPropertyValue(name);
    const functions = value.replaceAll(/\b(?:rgb|hsl)a?\(/gi, '');
    // A negative margin could move it over what is around it
    if (!keepsStyle(name, element) || functions.includes('(') || value.startsWith('-')) {
      style.removeProperty(name);
    }
  }
  return style.cssText || undefined;
}

/**
 * Turns markup from elsewhere into nodes that are safe to show in a shadow root: formatting, links,
 * images, tables and forms. The browser's Sanitizer API cleans it, or DOMPurify where there is none,
 * with the same lists. The nodes are not part of the page's document yet.
 */
export function cleanHtml(
  html: string,
  { profile: name, fieldsOnly = false }: CleanHtmlOptions,
): DocumentFragment {
  const profile = PROFILES[name];
  const fragment = sanitize(html, fieldsOnly ? ELEMENTS : [...ELEMENTS, 'form'], profile);
  for (const element of fragment.querySelectorAll('[style]')) {
    write(element, 'style', cleanStyle(element, profile));
  }
  for (const [attribute, safe] of [
    ['href', safeUrl],
    ['src', safeImage],
    ['action', safeAction],
  ] as const) {
    for (const element of fragment.querySelectorAll(`[${attribute}]`)) {
      write(element, attribute, safe(read(element, attribute)));
    }
  }
  for (const link of fragment.querySelectorAll('a[target]')) {
    // The page behind the link gets no way back to this one
    write(link, 'rel', 'noopener noreferrer');
  }
  for (const form of fragment.querySelectorAll('form[target]')) {
    if (!/^_(?:self|parent|top)$/i.test(read(form, 'target') ?? '')) {
      write(form, 'target', '_blank');
    }
  }
  return fragment;
}
