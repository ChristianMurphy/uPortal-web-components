import { parseUrl } from './parse-url';

/** Notations of an image that can name an address without `url()`. */
const OTHER_IMAGES = /\b(?:-webkit-)?(?:image-set|image|cross-fade|src)\(/i;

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

/** A value with its addresses made absolute, or undefined when it has one that is not wanted. */
function cleanValue(value: string, base: string): string | undefined {
  let isClean = !value.includes('\\');
  const rest = value.replaceAll(
    /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')]*))\s*\)/gi,
    (_url, ...addresses: (string | undefined)[]) => {
      const address = parseUrl(
        addresses.slice(0, 3).find((found) => found !== undefined) ?? '',
        base,
      );
      const isWanted =
        address !== undefined &&
        (/^data:image\//i.test(address.href) ||
          (address.origin === location.origin && /^https?:$/.test(address.protocol)));
      isClean &&= isWanted;
      return isWanted ? `url("${address.href.replaceAll('"', '%22')}")` : '';
    },
  );
  const others = rest.replaceAll(/url\("[^"]*"\)/g, '');
  return isClean && !/url\(/i.test(others) && !OTHER_IMAGES.test(others) ? rest : undefined;
}

function cleanDeclarations(style: CSSStyleDeclaration, base: string): void {
  // The parts of `margin: var(--a)` are empty, and only the text of all says what is in it
  const isWhole = cleanValue(style.cssText, base) !== undefined;
  for (const name of Array.from(style)) {
    const value = style.getPropertyValue(name);
    const clean =
      name === 'position' && !/^(?:static|relative|absolute|sticky)$/.test(value)
        ? undefined
        : value === ''
          ? isWhole
            ? value
            : undefined
          : cleanValue(value, base);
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
    if (scope) {
      const wanted = splitSelectors(rule.selectorText).map((selector) => `${scope} ${selector}`);
      const before = rule.selectorText;
      rule.selectorText = wanted.join(', ');
      if (rule.selectorText === before) {
        // The browser did not take it
        return false;
      }
    }
    cleanDeclarations(rule.style, base);
    // Newer browsers have rules inside rules, which are in the scope already
    if ('cssRules' in rule && 'deleteRule' in rule) {
      cleanRules(rule, base, '');
    }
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
    if (rule && !cleanRule(rule, base, scope)) {
      list.deleteRule(index);
    }
  }
}

/**
 * A style sheet from elsewhere for what is inside `scope`, a selector. Images come from the page's own
 * origin or are in the sheet, and nothing is fixed to the window. Imports, fonts and other rules
 * than those of styles, media, support and keyframes go. `base` is where the sheet comes from.
 */
export function cleanCss(css: string, base: string, scope: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet();
  // It leaves out @import by itself
  sheet.replaceSync(css);
  cleanRules(sheet, base, scope);
  return sheet;
}
