import { QUOTES, type Quote } from '../data/quotes'

/** Day 0 of the rotation. */
const FIRST_DAY = Date.UTC(2026, 0, 1)
const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Step between two days, coprime with the number of quotes: every quote
 * comes once before any comes back, and the themes, grouped in the
 * catalogue, alternate.
 */
const STRIDE = 37

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}

/**
 * Quote of the local day, the same for everyone on that date
 * (docs/reference/quotes.md). Pure function, tested in
 * dailyQuote.test.ts.
 */
export function quoteOfTheDay(date: Date, quotes: Quote[] = QUOTES): Quote {
  const day = Math.round(
    (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
      FIRST_DAY) /
      DAY_MS,
  )
  let stride = STRIDE

  // A catalogue that grew to a multiple of the stride: the next coprime.
  while (gcd(stride, quotes.length) !== 1) {
    stride += 1
  }

  const count = quotes.length
  const index = (((day * stride) % count) + count) % count

  return quotes[index]
}
