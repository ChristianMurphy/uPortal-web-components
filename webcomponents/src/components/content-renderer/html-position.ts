/** Elements whose content is text up to their end tag. */
const TEXT_ELEMENTS = /^(?:style|script|textarea|title|xmp|iframe|noembed|noframes|plaintext)$/;

export type Position =
  | 'text'
  /** After `<`, or in the name of a tag. */
  | 'name'
  /** In a tag, between attributes or in the name of one. */
  | 'tag'
  /** After the `=` of an attribute, or in a value without quotes. */
  | 'value'
  | '"'
  | "'"
  | 'comment'
  /** In an element whose content is text. */
  | 'raw';

/**
 * Follows where the end of a growing text of HTML is, by the rules of the HTML standard for a
 * tokenizer. The pieces can end anywhere, also in a tag.
 */
export class HtmlPosition {
  at: Position = 'text';
  /** The name of the tag, and then of the element whose content is text. */
  name = '';
  /** The last characters, for the end of a comment or of an element with text. */
  #last = '';

  read(text: string): void {
    for (const character of text) {
      this.#next(character);
    }
  }

  #next(character: string): void {
    const isSpace = /\s/.test(character);
    switch (this.at) {
      case 'text':
        if (character === '<') {
          this.at = 'name';
          this.name = '';
        }
        break;
      case 'name':
        this.#nextOfName(character, isSpace);
        break;
      case 'tag':
        if (character === '>') {
          this.#endTag();
        } else if (character === '=') {
          this.at = 'value';
          this.#last = '';
        }
        break;
      case 'value':
        if (character === '>') {
          this.#endTag();
        } else if (this.#last === '' && (character === '"' || character === "'")) {
          this.at = character;
        } else if (!isSpace) {
          this.#last = character;
        } else if (this.#last !== '') {
          this.at = 'tag';
        }
        break;
      case '"':
      case "'":
        if (character === this.at) {
          this.at = 'tag';
        }
        break;
      case 'comment':
        this.#last = (this.#last + character).slice(-4);
        // `<!-->` and `<!--->` are whole comments, and one that does not start with `--` ends with `>`
        if (character === '>' && (!this.name.startsWith('!--') || /--!?>$/.test(this.#last))) {
          this.at = 'text';
        }
        break;
      case 'raw':
        this.#last = (this.#last + character).slice(-(this.name.length + 3)).toLowerCase();
        if (/[\s/>]$/.test(character) && this.#last.startsWith(`</${this.name}`)) {
          this.name = '';
          this.at = 'tag';
          if (character === '>') {
            this.#endTag();
          }
        }
        break;
    }
  }

  #nextOfName(character: string, isSpace: boolean): void {
    if (this.name === '' && !/[a-z/!?]/i.test(character)) {
      // A `<` that is only a character
      this.at = character === '<' ? 'name' : 'text';
    } else if (this.name === '/' && !/[a-z]/i.test(character)) {
      // `</>` is nothing, and `</` before another character starts a comment
      this.at = character === '>' ? 'text' : 'comment';
    } else if (/^[!?]/.test(this.name)) {
      this.name += character;
      if (character === '>') {
        this.at = 'text';
      } else if (this.name === '!--' || !'!--'.startsWith(this.name)) {
        this.at = 'comment';
        this.#last = this.name.slice(1);
      }
    } else if (character === '>') {
      this.#endTag();
    } else if (isSpace || (character === '/' && this.name !== '')) {
      this.at = 'tag';
    } else {
      this.name += character.toLowerCase();
    }
  }

  #endTag(): void {
    this.at = TEXT_ELEMENTS.test(this.name) ? 'raw' : 'text';
    this.#last = '';
  }
}

const escape = (value: string, characters: RegExp) =>
  value.replaceAll(characters, (character) => `&#${character.charCodeAt(0)};`);

/**
 * What a value of a template becomes so that it stays where it is. In a text it can be markup, for
 * `clean`; elsewhere it cannot end the attribute, tag, comment or element that it is in.
 */
export function placeValue(
  value: string,
  { at, name }: Readonly<HtmlPosition>,
  clean: (markup: string) => string,
): string {
  switch (at) {
    case 'text':
      return value.includes('<') ? clean(value) : value;
    case '"':
    case "'":
      return escape(value, /["'<>]/g);
    case 'comment':
      return value.replaceAll('>', '');
    case 'raw':
      return /^(?:textarea|title)$/.test(name)
        ? value.replaceAll('<', '&lt;')
        : value.replaceAll('<', '');
    case 'tag':
      // Whole attributes, such as `checked class="a"`
      if (/^\s*(?:[-\w]+(?:="[^"<>]*")?(?:\s+|$))*$/.test(value)) {
        return value;
      }
      break;
    default:
  }
  return escape(value, /[\s"'<>=`/]/g);
}
