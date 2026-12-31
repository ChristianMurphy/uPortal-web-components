import { parseUrl } from './parse-url';

/** Functions of CSS that take the address of an image as a text. */
const ADDRESSES = new Set([
  'image',
  'image-set',
  '-webkit-image-set',
  'cross-fade',
  '-webkit-cross-fade',
  'src',
  'attr',
]);

/** The parts of a list of selectors: commas in brackets and quotes do not count. */
function splitSelectors(text: string): string[] {
  const parts = [''];
  let depth = 0;
  let quote = '';
  for (const [character] of text.matchAll(/\\?[\s\S]/g)) {
    if (quote) {
      quote = character === quote ? '' : quote;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === '(' || character === '[') {
      depth += 1;
    } else if (character === ')' || character === ']') {
      depth -= 1;
    }
    if (character === ',' && depth === 0 && !quote) {
      parts.push('');
    } else {
      parts.push((parts.pop() ?? '') + character);
    }
  }
  return parts;
}

/** The address of an image as `url()`, when it is of the page's own origin or in the address itself. */
function cleanUrl(text: string, base: string): string | undefined {
  const address = parseUrl(text, base);
  const isWanted =
    address !== undefined &&
    (/^data:image\//i.test(address.href) ||
      (address.origin === location.origin && /^https?:$/.test(address.protocol)));
  return isWanted ? `url("${address.href.replaceAll('"', '%22')}")` : undefined;
}

/**
 * A value with its addresses made absolute, or undefined when it has one that is not wanted. It is read
 * token by token, once from start to end: an address in a text is none, and a text in an address does
 * not end it. A value with an escape or a comment, which a style sheet can do without, goes.
 */
function cleanValue(value: string, base: string): string | undefined {
  if (value.includes('\\') || value.includes('/*')) {
    return undefined;
  }
  let clean = '';
  let at = 0;
  /** The text in quotes from here on, or undefined when it does not end on its line. */
  const quoted = (): string | undefined => {
    const end = value.indexOf(value[at] ?? '', at + 1);
    const text = value.slice(at, end + 1);
    at = end + 1;
    return end === -1 || /[\n\r\f]/.test(text) ? undefined : text;
  };
  const skipSpace = () => {
    while (/\s/.test(value[at] ?? '')) {
      at += 1;
    }
  };
  const word = /[-\w\u0080-\uFFFF]+\(?/y;
  while (at < value.length) {
    word.lastIndex = at;
    const [found] = word.exec(value) ?? [];
    if (value[at] === '"' || value[at] === "'") {
      const text = quoted();
      if (text === undefined) {
        return undefined;
      }
      clean += text;
    } else if (found?.toLowerCase() === 'url(') {
      at += found.length;
      skipSpace();
      let text: string | undefined;
      if (value[at] === '"' || value[at] === "'") {
        text = quoted()?.slice(1, -1);
        skipSpace();
      } else {
        const end = value.indexOf(')', at);
        text = value.slice(at, end === -1 ? undefined : end).trim();
        at = end === -1 ? value.length : end;
        text = /["'(\s]/.test(text) ? undefined : text;
      }
      const url = text === undefined || value[at] !== ')' ? undefined : cleanUrl(text, base);
      if (url === undefined) {
        return undefined;
      }
      at += 1;
      clean += url;
    } else {
      if (found?.endsWith('(') && ADDRESSES.has(found.slice(0, -1).toLowerCase())) {
        return undefined;
      }
      clean += found ?? value[at] ?? '';
      at += found?.length ?? 1;
    }
  }
  return clean;
}

/** The declarations of a rule, as the browser writes them. */
function splitDeclarations(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  for (const { 0: token, index } of text.matchAll(
    /"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|\\[\s\S]|[;()[\]{}]/g,
  )) {
    if (/^[([{]$/.test(token)) {
      depth += 1;
    } else if (/^[)\]}]$/.test(token)) {
      depth -= 1;
    } else if (token === ';' && depth === 0) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  return [...parts, text.slice(start)];
}

/** Whether a property may have a value: nothing is placed over the window. */
function keepsDeclaration(name: string, value: string): boolean {
  // Without `!important`
  const word = (value.split('!')[0] ?? '').trim();
  if (name === 'position') {
    return /^(?:static|relative|absolute|sticky)$/i.test(word);
  }
  // `base-select` shows the options of a list in a layer over the page, with the styles of the author
  return !/^(?:-\w+-)?appearance$/.test(name) || (/^[a-z-]+$/i.test(word) && !/base/i.test(word));
}

/**
 * Writes the declarations anew from the text of each that is wanted. Those that the browser cannot
 * write go: of `background: var(--a) url(b); background-color: red` it keeps the address, but shows
 * only an empty `background-image`.
 */
function cleanDeclarations(style: CSSStyleDeclaration, base: string): void {
  const clean: string[] = [];
  for (const declaration of splitDeclarations(style.cssText)) {
    const colon = declaration.indexOf(':');
    const name = declaration.slice(0, Math.max(colon, 0)).trim();
    const value = cleanValue(declaration.slice(colon + 1).trim(), base);
    if (
      /^[-\w\u0080-\uFFFF]+$/.test(name) &&
      value !== undefined &&
      (value !== '' || name.startsWith('--')) &&
      keepsDeclaration(name, value)
    ) {
      clean.push(`${name}: ${value};`);
    }
  }
  style.cssText = clean.join(' ');
}

/** The parts of an element that a portlet can style. Some others are in a layer over the page. */
const PSEUDO_ELEMENTS =
  /^::(?:before|after|first-line|first-letter|marker|placeholder|selection|file-selector-button|slotted|part|-webkit-[\w-]+|-moz-[\w-]+)$/i;

/** Whether a rule may have these selectors. `:has()` can take a browser very long. */
function keepsSelector(selector: string): boolean {
  const plain = selector.replaceAll(/"(?:\\[\s\S]|[^"\\])*"|\\[\s\S]/g, '_');
  return (
    !/:has\(/i.test(plain) &&
    (plain.match(/::[-\w]*/g) ?? []).every((name) => PSEUDO_ELEMENTS.test(name))
  );
}

/** How many brackets can be open at a time. With thousands a browser fails. */
const DEPTH = 50;

/** Whether the browser can read a style sheet without going very deep. */
function isShallow(css: string): boolean {
  const closing: Readonly<Record<string, string>> = { '{': '}', '(': ')', '[': ']' };
  const open: string[] = [];
  const tokens =
    /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n\r\f])*"?|'(?:\\[\s\S]|[^'\\\n\r\f])*'?|(?:\\[\da-f]{1,6}\s?|\\[^\n\r\f]|[-\w\u0080-\uFFFF])+\(?|[{}()[\]]/gi;
  for (let found = tokens.exec(css); found; found = tokens.exec(css)) {
    const [token] = found;
    if (
      /^url\($/i.test(token) &&
      !/^\s*["']/.test(css.slice(tokens.lastIndex, tokens.lastIndex + 100))
    ) {
      // An address without quotes: what is in it is no bracket
      const end = /(?:\\[\s\S]|[^)\\])*\)?/y;
      end.lastIndex = tokens.lastIndex;
      end.exec(css);
      tokens.lastIndex = end.lastIndex;
    } else if (/^[^"'/].*\($|^[{([]$/s.test(token)) {
      if (token.length > 1 && token.includes('\\')) {
        // The name could be `url`
        return false;
      }
      open.push(closing[token.slice(-1)] ?? '');
    } else if (token === open.at(-1)) {
      open.pop();
    }
    if (open.length > DEPTH) {
      return false;
    }
  }
  return true;
}

interface RuleList {
  readonly cssRules: CSSRuleList;
  deleteRule(index: number): void;
}

/** Cleans a rule in place. False when it has to go. */
function cleanRule(rule: CSSRule, base: string, scope: string): boolean {
  if (rule instanceof CSSStyleRule) {
    // A rule inside a rule can have `&` where it means what is outside the scope
    const nested = 'cssRules' in rule && 'deleteRule' in rule ? rule : undefined;
    for (let index = (nested?.cssRules.length ?? 0) - 1; index >= 0; index--) {
      nested?.deleteRule(index);
    }
    const before = rule.selectorText;
    if (!keepsSelector(before)) {
      return false;
    }
    rule.selectorText = splitSelectors(before)
      .map((selector) => `${scope} ${selector}`)
      .join(', ');
    if (rule.selectorText === before) {
      // The browser did not take it
      return false;
    }
    cleanDeclarations(rule.style, base);
    return true;
  }
  if (rule instanceof CSSKeyframesRule) {
    for (const frame of rule.cssRules) {
      if (frame instanceof CSSKeyframeRule) {
        cleanDeclarations(frame.style, base);
      }
    }
    return true;
  }
  if (rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule) {
    cleanRules(rule, base, scope);
    return true;
  }
  return false;
}

function cleanRules(list: RuleList, base: string, scope: string): void {
  for (let index = list.cssRules.length - 1; index >= 0; index--) {
    const rule = list.cssRules[index];
    // A namespace can only go when nothing else is left, and does nothing without other names
    if (rule && !(rule instanceof CSSNamespaceRule) && !cleanRule(rule, base, scope)) {
      list.deleteRule(index);
    }
  }
}

/**
 * A style sheet from elsewhere for what is inside `scope`, a selector. Images come from the page's own
 * origin or are in the sheet, and nothing is fixed to the window. Imports, fonts, rules inside rules and
 * other rules than those of styles, media, support and keyframes go. `base` is where the sheet comes
 * from.
 */
export function cleanCss(css: string, base: string, scope: string): CSSStyleSheet {
  if (!isShallow(css)) {
    throw new TypeError('a style sheet of a portlet has too many brackets in brackets');
  }
  const sheet = new CSSStyleSheet();
  // It leaves out @import by itself
  sheet.replaceSync(css);
  cleanRules(sheet, base, scope);
  return sheet;
}
