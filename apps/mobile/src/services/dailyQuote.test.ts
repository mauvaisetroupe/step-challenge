import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { QUOTES } from '../data/quotes'
import { quoteOfTheDay } from './dailyQuote'

describe('quoteOfTheDay', () => {
  it('keeps the same quote all day long', () => {
    assert.equal(
      quoteOfTheDay(new Date(2026, 10, 29, 0, 5)).id,
      quoteOfTheDay(new Date(2026, 10, 29, 23, 55)).id,
    )
  })

  it('shows every quote once before any comes back', () => {
    const seen = new Set(
      QUOTES.map((_, offset) => quoteOfTheDay(new Date(2026, 10, 1 + offset)).id),
    )

    assert.equal(seen.size, QUOTES.length)
  })

  it('changes theme from one day to the next', () => {
    const theme = (offset: number) =>
      quoteOfTheDay(new Date(2026, 10, 1 + offset)).id[0]

    assert.notEqual(theme(0), theme(1))
  })

  it('works before the first day of the rotation', () => {
    assert.ok(quoteOfTheDay(new Date(2025, 5, 1)))
  })

  it('has unique ids and both languages', () => {
    assert.equal(new Set(QUOTES.map((quote) => quote.id)).size, QUOTES.length)
    assert.ok(QUOTES.every((quote) => quote.fr && quote.en && quote.author.en))
  })
})
