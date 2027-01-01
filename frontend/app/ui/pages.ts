/** Rows on one page of a list. */
const PAGE_SIZE = 10
/** What the user can choose instead. The API allows at most 100. */
export const PAGE_SIZES = [10, 20, 50, 100]

/** The chosen number of rows. */
export function readPageSize(params: URLSearchParams): number {
  let size = Number(params.get('show'))
  return PAGE_SIZES.includes(size) ? size : PAGE_SIZE
}

/** The number of the first row on a page: 11 on page 2 of a list with 10 rows a page. */
export function firstRow(list: { page: number; page_size: number }): number {
  return (list.page - 1) * list.page_size + 1
}

/** The page numbers to offer: first, last and those around the current one. `null` is a gap. */
export function pageNumbers(page: number, pages: number): (number | null)[] {
  let range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => from + index)
  if (pages <= 7) return range(1, pages)
  if (page <= 4) return [...range(1, 5), null, pages]
  if (page >= pages - 3) return [1, null, ...range(pages - 4, pages)]
  return [1, null, ...range(page - 1, page + 1), null, pages]
}
