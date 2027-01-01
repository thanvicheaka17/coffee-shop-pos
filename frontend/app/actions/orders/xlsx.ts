import { crc32 } from 'node:zlib'

import type { OrderListItem } from '../../api/types.ts'
import { orderTable } from './export-table.ts'

// Column widths in characters, in the order of the export's columns.
const WIDTHS = [26, 21, 24, 12, 12, 18, 10, 13, 13, 13]
const DATE = 1
const FIRST_AMOUNT = 7

// Positions in <cellXfs> below.
const STYLE = { text: 0, bold: 1, date: 2, amount: 3, boldAmount: 4 }

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'

const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd\\ h:mm\\ AM/PM"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">${[
  [0, 0],
  [0, 1],
  [164, 0],
  [4, 0],
  [4, 1],
]
  .map(
    ([format, font]) =>
      `<xf numFmtId="${format}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`,
  )
  .join('')}</cellXfs></styleSheet>`

/** An Excel file of orders, with the header and the sums in bold. */
export function ordersXlsx(orders: OrderListItem[], timeZone: string): Uint8Array<ArrayBuffer> {
  let { header, totals, rows } = orderTable(orders, timeZone)
  let top = totals.length + 1
  let lines = [
    header.map((value) => text(value, STYLE.bold)),
    ...totals.map((row) =>
      row.map((value, column) =>
        column >= FIRST_AMOUNT ? number(value, STYLE.boldAmount) : text(value, STYLE.bold),
      ),
    ),
    ...rows.map((row) =>
      row.map((value, column) => {
        if (column === DATE) return number(dateNumber(value), STYLE.date)
        return column >= FIRST_AMOUNT ? number(value, STYLE.amount) : text(value, STYLE.text)
      }),
    ),
  ]
  let widths = WIDTHS.map(
    (width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
  )
  // The header and the sums stay in view while the orders scroll.
  let sheet = `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="${top}" topLeftCell="A${top + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.join('')}</cols><sheetData>${lines.map((cells) => `<row>${cells.join('')}</row>`).join('')}</sheetData></worksheet>`

  return zip({
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/></Types>`,
    '_rels/.rels': `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${DOC}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${XML}<workbook xmlns="${MAIN}" xmlns:r="${DOC}"><sheets><sheet name="Orders" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${DOC}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${DOC}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES,
    'xl/worksheets/sheet1.xml': sheet,
  })
}

// Text cells are never run as formulas.
function text(value: string, style: number): string {
  let safe = value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .toWellFormed()
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
  return `<c s="${style}" t="inlineStr"><is><t xml:space="preserve">${safe}</t></is></c>`
}

let number = (value: string | number, style: number) => `<c s="${style}"><v>${value}</v></c>`

/** "2027-01-01 6:00 PM" -> 46388.75. Excel counts days from 30 December 1899. */
function dateNumber(value: string): number {
  let [, day, hour, minute, half] = /^(\S+) (\d+):(\d+) (AM|PM)$/.exec(value)!
  let minutes = (Number(hour) % 12) * 60 + Number(minute) + (half === 'PM' ? 720 : 0)
  return Date.parse(`${day}T00:00:00Z`) / 86_400_000 + 25_569 + minutes / 1440
}

/** A zip file, which is what an .xlsx is. Its files are stored without compression. */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  let parts: Buffer[] = []
  let directory: Buffer[] = []
  let offset = 0
  for (let [path, content] of Object.entries(files)) {
    let name = Buffer.from(path)
    let data = Buffer.from(content)
    // The fields that both headers share: version, flags, method, time, 1 Jan 1980, sizes.
    let shared = Buffer.alloc(26)
    shared.writeUInt16LE(20, 0)
    shared.writeUInt16LE(0x21, 8)
    shared.writeUInt32LE(crc32(data), 10)
    shared.writeUInt32LE(data.length, 14)
    shared.writeUInt32LE(data.length, 18)
    shared.writeUInt16LE(name.length, 22)
    let position = Buffer.alloc(14)
    position.writeUInt32LE(offset, 10)
    parts.push(Buffer.from('PK\x03\x04'), shared, name, data)
    directory.push(Buffer.from('PK\x01\x02\x14\x00'), shared, position, name)
    offset += 30 + name.length + data.length
  }
  let end = Buffer.alloc(18)
  let count = Object.keys(files).length
  end.writeUInt16LE(count, 4)
  end.writeUInt16LE(count, 6)
  end.writeUInt32LE(Buffer.concat(directory).length, 8)
  end.writeUInt32LE(offset, 12)
  return new Uint8Array(Buffer.concat([...parts, ...directory, Buffer.from('PK\x05\x06'), end]))
}
