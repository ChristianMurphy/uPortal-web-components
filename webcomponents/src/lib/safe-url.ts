import { parseUrl } from './parse-url';

const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

/**
 * The address for a link, or undefined when it is not a relative, http, https, mailto or tel URL.
 * The URL parser decides, so an address counts as what the browser would open.
 */
export function safeUrl(value: string | null | undefined): string | undefined {
  // trim() removes more kinds of space than the URL parser, so it comes first
  const url = typeof value === 'string' ? value.trim() : '';
  // A relative URL takes the protocol of this base
  const base = 'https://portal.invalid/';
  return url && LINK_PROTOCOLS.has(parseUrl(url, base)?.protocol ?? '') ? url : undefined;
}

/** A CSS `url()` for an image address, with the characters that could end the string escaped. */
export function cssUrl(value: string): string {
  return `url("${value.replaceAll(/["\\\n\r\f]/g, (character) => `\\${character.charCodeAt(0).toString(16)} `)}")`;
}
