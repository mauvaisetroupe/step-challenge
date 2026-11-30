import type { DayStat } from '../api/steps'
import { SLICE_MINUTES, type StepSlice } from './inactivity'

/**
 * Request and response of the Health Kit REST API used to read the
 * daily steps of Huawei Health (ADR 0013): the data comes from Huawei's
 * cloud, so HMS Core is only needed to sign in. Pure functions, tested
 * in huaweiRest.test.ts; the call itself is in huaweiHealth.ts.
 */

export const POLYMERIZE_URL =
  'https://health-api.cloud.huawei.com/healthkit/v2/sampleSet:polymerize'

/** Huawei refuses more than 31 days in one request. */
export const MAX_POLYMERIZE_DAYS = 31

export type PolymerizeRequest = {
  polymerizeWith: { dataTypeName: string }[]
  startTime: number
  endTime: number
  groupByTime: {
    groupPeriod: { timeZone: string; unit: 'day'; value: 1 }
  }
}

type PolymerizeResponse = {
  group?: {
    startTime?: number
    sampleSet?: {
      samplePoints?: {
        value?: { fieldName?: string; integerValue?: number }[]
      }[]
    }[]
  }[]
}

/**
 * Daily step totals from `start` (inclusive, from its local midnight) to
 * `end`, grouped by day at the phone's current UTC offset.
 */
export function buildPolymerizeRequest(
  start: Date,
  end: Date,
): PolymerizeRequest {
  const midnight = new Date(start)
  midnight.setHours(0, 0, 0, 0)

  return {
    polymerizeWith: [{ dataTypeName: 'com.huawei.continuous.steps.delta' }],
    startTime: midnight.getTime(),
    endTime: end.getTime(),
    groupByTime: {
      groupPeriod: {
        timeZone: formatUtcOffset(getUtcOffsetMinutes(end)),
        unit: 'day',
        value: 1,
      },
    },
  }
}

/**
 * One DayStat per day of the response; a day without sample point has
 * 0 steps.
 *
 * The date is read in the offset of the request, not in the phone's
 * time zone of that day: around a daylight saving change, a midnight at
 * +01:00 is 23:00 the day before at +02:00.
 */
export function parsePolymerizeResponse(
  response: unknown,
  request: PolymerizeRequest,
): DayStat[] {
  const offsetMinutes = parseUtcOffset(
    request.groupByTime.groupPeriod.timeZone,
  )

  return ((response as PolymerizeResponse)?.group ?? [])
    .filter((group) => typeof group.startTime === 'number')
    .map((group) => ({
      date: toDateKey(group.startTime as number, offsetMinutes),
      steps: groupSteps(group),
    }))
}

/**
 * Steps grouped by hour, from the local midnight of `end` to `end`.
 * Depends on the device that counts: a Huawei watch uploads hourly
 * data, a Pixel counting with Huawei Health only daily totals, and
 * every hour then comes back empty.
 */
export function buildHourlyRequest(end: Date) {
  return buildDetailRequest(startOfDay(end), end, 3_600_000)
}

/**
 * Steps grouped by minute, from `start` (the local midnight of `end` by
 * default) to `end`: the 1-day curve, the inactive periods and the
 * activity minutes (ADR 0013, amendment of 2026-11-30).
 */
export function buildMinuteRequest(end: Date, start = startOfDay(end)) {
  return buildDetailRequest(start, end, SLICE_MINUTES * 60_000)
}

function buildDetailRequest(start: Date, end: Date, duration: number) {
  return {
    polymerizeWith: [{ dataTypeName: 'com.huawei.continuous.steps.delta' }],
    startTime: start.getTime(),
    endTime: end.getTime(),
    groupByTime: { duration },
  }
}

function startOfDay(date: Date) {
  const midnight = new Date(date)
  midnight.setHours(0, 0, 0, 0)

  return midnight
}

/**
 * One slice per minute from `start` to `end`, the shape Health Connect
 * gives (stepSlices.ts); a minute missing from the response has 0 steps.
 */
export function parseMinuteSlices(
  response: unknown,
  start: Date,
  end: Date,
): StepSlice[] {
  const sliceMs = SLICE_MINUTES * 60_000
  const count = Math.ceil((end.getTime() - start.getTime()) / sliceMs)
  const slices = Array.from({ length: count }, (_, index) => ({
    start: new Date(start.getTime() + index * sliceMs),
    steps: 0,
  }))

  for (const group of (response as PolymerizeResponse)?.group ?? []) {
    if (typeof group.startTime !== 'number') {
      continue
    }

    const index = Math.floor((group.startTime - start.getTime()) / sliceMs)

    if (index >= 0 && index < slices.length) {
      slices[index].steps += groupSteps(group)
    }
  }

  return slices
}

/**
 * Beyond this in one minute, the device uploads coarser samples credited
 * to a single minute: the fastest running stays under ~220 steps a
 * minute.
 */
export const MAX_STEPS_PER_MINUTE = 250

/**
 * Whether the minutes can be trusted for the cadence (ADR 0013,
 * amendment of 2026-11-30): not when they are all empty although the
 * day has steps (a phone's step counter uploads daily totals only), nor
 * when a minute has more steps than anyone can walk or run.
 */
export function isMinuteDetailUsable(slices: StepSlice[], daySteps: number) {
  const total = slices.reduce((sum, slice) => sum + slice.steps, 0)

  if (total === 0 && daySteps > 0) {
    return false
  }

  return slices.every((slice) => slice.steps <= MAX_STEPS_PER_MINUTE)
}

/**
 * Minutes with steps in the response, and the most steps in one of
 * them. A walk gives at most about 200 steps a minute: far more means
 * the device uploads coarser samples, credited to a single minute.
 */
export function countMinutesWithSteps(response: unknown) {
  const steps = ((response as PolymerizeResponse)?.group ?? [])
    .map(groupSteps)
    .filter((value) => value > 0)

  return {
    withSteps: steps.length,
    maxSteps: steps.length > 0 ? Math.max(...steps) : 0,
  }
}

/** Number of hours in the response, and of hours with steps. */
export function countHoursWithSteps(response: unknown) {
  const groups = (response as PolymerizeResponse)?.group ?? []

  return {
    hours: groups.length,
    withSteps: groups.filter((group) => groupSteps(group) > 0).length,
  }
}

/**
 * What the user must do after a failed read, or null when it is not up
 * to them (network, server error): a rejected token means the consent
 * was withdrawn; a refusal that mentions the privacy switch means the
 * HUAWEI Health Kit switch is off in the HUAWEI Health app.
 */
export function huaweiAccessReasonOf(
  status: number,
  body: string,
): 'notAuthorized' | 'switchOff' | null {
  if (status === 401) {
    return 'notAuthorized'
  }

  if (status === 403) {
    return /switch|privacy/i.test(body) ? 'switchOff' : 'notAuthorized'
  }

  return null
}

type Group = NonNullable<PolymerizeResponse['group']>[number]

function groupSteps(group: Group) {
  return (group.sampleSet ?? [])
    .flatMap((set) => set.samplePoints ?? [])
    .flatMap((point) => point.value ?? [])
    .filter((field) => field.fieldName === 'steps')
    .reduce((total, field) => total + (field.integerValue ?? 0), 0)
}

/** Minutes east of UTC (+60 in Paris in winter). */
function getUtcOffsetMinutes(date: Date) {
  return -date.getTimezoneOffset()
}

/** +60 → "+0100", -330 → "-0530". */
export function formatUtcOffset(minutes: number) {
  const sign = minutes < 0 ? '-' : '+'
  const absolute = Math.abs(minutes)
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0')
  const rest = String(absolute % 60).padStart(2, '0')

  return `${sign}${hours}${rest}`
}

function parseUtcOffset(offset: string) {
  const sign = offset.startsWith('-') ? -1 : 1
  const hours = Number(offset.slice(1, 3))
  const minutes = Number(offset.slice(3, 5))

  return sign * (hours * 60 + minutes)
}

/** YYYY-MM-DD of `time` at the given UTC offset. */
function toDateKey(time: number, offsetMinutes: number) {
  return new Date(time + offsetMinutes * 60_000).toISOString().slice(0, 10)
}
