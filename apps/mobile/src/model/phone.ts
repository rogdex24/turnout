// The zero of each run of ten Unicode decimal digits (\p{Nd}) in the Basic Multilingual Plane: Arabic-Indic, Devanagari, Bengali,
// Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam and the rest, through fullwidth. Listed rather than matched with \p{Nd},
// which Hermes compiles only when its Unicode property tables are built in.
const DIGIT_ZEROS = [
  0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6, 0xe50, 0xed0, 0xf20, 0x1040, 0x1090, 0x17e0,
  0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10,
];

/** Decimal digits from any script as ASCII, so a number typed on a Devanagari or Telugu keyboard reads the same. */
export function asciiDigits(input: string): string {
  return input.replace(/[\u0660-\uff19]/g, (char) => {
    const code = char.charCodeAt(0);
    const zero = DIGIT_ZEROS.find((start) => code >= start && code < start + 10);
    return zero === undefined ? char : String(code - zero);
  });
}

export function digitsOnly(input: string): string {
  return asciiDigits(input).replace(/\D/g, "");
}
