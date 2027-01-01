/** "Iced Latte" -> "iced-latte". Empty when the name has no Latin letters or digits. */
export function toSku(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f'’]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 94)
    .replace(/^-|-$/g, '')
}
