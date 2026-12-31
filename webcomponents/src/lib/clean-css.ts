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

function cleanDeclarations(style: CSSStyleDeclaration, base: string): void {
  // The parts of `margin: var(--a)` are empty, and only the text of all says what is in it
  const isWhole = cleanValue(style.cssText, base) !== undefined;
  for (const name of Array.from(style)) {
    const value = style.getPropertyValue(name);
    const isPlace = name === 'position' && !/^(?:static|relative|absolute|sticky)$/.test(value);
    const clean = isPlace || (value === '' && !isWhole) ? undefined : cleanValue(value, base);
    if (clean === undefined) {
      style.removeProperty(name);
    } else if (clean !== value) {
      style.setProperty(name, clean, style.getPropertyPriority(name));
    }
  }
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
  const sheet = new CSSStyleSheet();
  // It leaves out @import by itself
  sheet.replaceSync(css);
  cleanRules(sheet, base, scope);
  return sheet;
}
