import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { dateRange, formatDate, startOfDay, today, userTimeZone } from './dates.ts'

describe('dates', () => {
  it('shows times with AM and PM in the time zone', () => {
    assert.equal(formatDate('2027-01-01T02:55:28Z', 'Asia/Phnom_Penh'), '1 Jan 2027, 9:55 AM')
    assert.equal(formatDate('2027-01-01T02:55:28Z', 'America/New_York'), '31 Dec 2026, 9:55 PM')
    assert.equal(formatDate('2027-01-01T17:05:00Z', 'Asia/Phnom_Penh'), '2 Jan 2027, 12:05 AM')
  })
  it("uses the browser's time zone when it is known", () => {
    let zone = (cookie: string) => userTimeZone(new Headers({ Cookie: cookie }), 'Asia/Phnom_Penh')
    assert.equal(zone('pos_session=x; tz=America%2FNew_York'), 'America/New_York')
    for (let cookie of ['', 'pos_session=x', 'tz=Nowhere', 'tz=%2B07%3A00', 'tz=%', 'xtz=UTC']) {
      assert.equal(zone(cookie), 'Asia/Phnom_Penh')
    }
  })
  it('uses the local day, not the UTC day', () => {
    assert.equal(startOfDay('2026-01-31', 'Asia/Phnom_Penh'), '2026-01-30T17:00:00.000Z')
    assert.equal(today('Asia/Phnom_Penh', new Date('2026-01-30T18:00:00Z')), '2026-01-31')
  })
  it('handles a daylight saving change', () => {
    assert.equal(startOfDay('2026-03-08', 'America/New_York'), '2026-03-08T05:00:00.000Z')
    assert.equal(startOfDay('2026-03-09', 'America/New_York'), '2026-03-09T04:00:00.000Z')
  })
  it('includes the last day and ignores invalid text', () => {
    let range = dateRange(new URLSearchParams('from=nope&to=2026-01-31'), 'UTC')
    assert.deepEqual(range, { date_from: null, date_to: '2026-02-01T00:00:00.000Z' })
  })
})
