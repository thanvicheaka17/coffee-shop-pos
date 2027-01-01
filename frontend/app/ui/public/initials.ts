const segmenter = new Intl.Segmenter()

/** "Iced latte" -> "IL". A Khmer letter keeps its vowel signs and subscripts. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...segmenter.segment(word)][0].segment.toUpperCase())
    .join('')
}
