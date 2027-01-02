/** An address against a base, or undefined when it is not one. */
export function parseUrl(value: string, base?: string | URL): URL | undefined {
  // URL.canParse and URL.parse are newer than the oldest browsers in README.md
  try {
    return new URL(value, base);
  } catch {
    return undefined;
  }
}

/**
 * The full address of what an element loads, as it is now. The same relative address is another one
 * after the page's own has changed, and what it gives has to be loaded again.
 */
export function fullUrl(address: string): string {
  return address === '' ? '' : (parseUrl(address, document.baseURI)?.href ?? address);
}
