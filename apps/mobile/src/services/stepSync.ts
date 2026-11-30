import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import {
  aggregateGroupByPeriod,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  openHealthConnectSettings,
  SdkAvailabilityStatus,
  requestPermission,
  type BackgroundAccessPermission,
  type Permission,
} from 'react-native-health-connect'

import { getMySteps, postMySteps, type DayStat } from '../api/steps'
import { computeDayActivity } from './activity'
import {
  getHuaweiLast30Days,
  getHuaweiStepSlices,
  type HuaweiSession,
} from './huaweiHealth'
import { isMinuteDetailUsable } from './huaweiRest'
import type { StepSlice } from './inactivity'
import { syncPhoneSteps } from './phoneSteps'
import { loadSleepHours } from './sleepHours'
import { getHealthConnectStepSlices } from './stepSlices'
import { planReplacement } from './stepReplacePlan'
import { loadStepSource } from './stepSource'

export type { DayStat }

const HISTORY_DAYS = 30

/**
 * Days whose activity minutes are sent with the steps (ADR 0010): one
 * Health Connect read per minute and per day, so only the last days,
 * which can still change. "Sync now" recomputes the 30 days.
 */
const ACTIVITY_DAYS = 3

/**
 * Set once the activity minutes of the 30 days were sent: until then
 * (first sync after the update, or new sleep hours), every sync sends
 * them for the 30 days, not only the last ones.
 */
// Versioned: a new version of the calculation recomputes the 30 days
// once (v2: inactivity broken by 100 steps instead of 200; v3: the
// minutes of HUAWEI Health, ADR 0013).
const ACTIVITY_BACKFILL_KEY = '@step-challenge/activity-backfill-done-v3'

/** Sends the activity minutes of the 30 days again at the next sync. */
export async function requestActivityBackfill() {
  await AsyncStorage.removeItem(ACTIVITY_BACKFILL_KEY)
}

async function defaultActivityDays() {
  const done = await AsyncStorage.getItem(ACTIVITY_BACKFILL_KEY)

  return done ? ACTIVITY_DAYS : HISTORY_DAYS
}

/**
 * Health Connect permissions of Step Challenge: read steps, also when
 * the app is not on screen. Since Android 14, Health Connect refuses
 * reads from an app in the background without the background access
 * permission: the periodic sync (backgroundSync.ts) would always fail.
 */
export const HEALTH_PERMISSIONS: (Permission | BackgroundAccessPermission)[] = [
  { accessType: 'read', recordType: 'Steps' },
  { accessType: 'read', recordType: 'BackgroundAccessPermission' },
]

/**
 * Step Challenge may not read the steps in Health Connect: access
 * refused at the first launch, or withdrawn later in Health Connect.
 * Without it the app has nothing to count: the home screen explains it
 * and offers to allow it (HealthConnectAccessNotice).
 */
export class HealthConnectAccessError extends Error {
  constructor() {
    super('Health Connect: no permission to read steps')
    this.name = 'HealthConnectAccessError'
  }
}

async function canReadSteps() {
  return (await getGrantedPermissions()).some(
    (permission) =>
      permission.accessType === 'read' && permission.recordType === 'Steps',
  )
}

/**
 * Asks again for the access to the steps. After two refusals Android no
 * longer shows the dialog: the Health Connect settings open instead.
 * Returns true when the steps can be read.
 */
export async function requestHealthConnectAccess() {
  await initializeHealthConnect()

  if (await canReadSteps()) {
    return true
  }

  openHealthConnectSettings()

  return false
}

/**
 * Health Connect is installed and up to date. Missing on phones without
 * Google services (Huawei): every Health Connect call then fails with
 * "Service not available", and opening its settings crashes the app.
 */
export async function isHealthConnectAvailable() {
  if (Platform.OS !== 'android') {
    return false
  }

  // Development build only (app.config.ts): a Huawei phone, on a Pixel.
  if (Constants.expoConfig?.extra?.simulateNoHealthConnect === true) {
    return false
  }

  try {
    return (await getSdkStatus()) === SdkAvailabilityStatus.SDK_AVAILABLE
  } catch (error) {
    console.error('Health Connect status unavailable:', error)
    return false
  }
}

/**
 * Opens the Health Connect settings when it is there: without it, the
 * library starts an activity that does not exist and the app crashes.
 */
export async function openHealthConnectSettingsIfAvailable() {
  if (await isHealthConnectAvailable()) {
    openHealthConnectSettings()
  }
}

/**
 * Returns a copy of the given date set to the beginning of its day.
 *
 * The time is reset to 00:00:00.000 using the device's local timezone.
 */
function getStartOfDay(date: Date) {
  const result = new Date(date)
  result.setHours(0, 0, 0, 0)
  return result
}

/**
 * Converts a Date into the local calendar date format YYYY-MM-DD.
 *
 * This is used as the common date key between Health Connect
 * and the Step Challenge backend.
 */
function getDateKey(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

/**
 * Returns a new Date shifted backwards by the specified number of days.
 */
function getDaysAgo(date: Date, days: number) {
  const result = new Date(date)
  result.setDate(result.getDate() - days)
  return result
}

type ReadOptions = {
  /**
   * Ask the user for the permissions when missing. False in the
   * background task: the permission dialog needs the app on screen.
   */
  requestPermissions?: boolean
  /**
   * Last days with activity minutes: ACTIVITY_DAYS, or the 30 days
   * until they were sent once.
   */
  activityDays?: number
}

/**
 * Initializes Health Connect and, unless told otherwise, requests the
 * permissions (only the missing ones are shown to the user).
 *
 * Throws an error if Health Connect is not available on the device.
 */
async function initializeHealthConnect({
  requestPermissions = true,
}: Pick<ReadOptions, 'requestPermissions'> = {}) {
  const initialized = await initialize()

  if (!initialized) {
    throw new Error('Health Connect is not available')
  }

  if (requestPermissions) {
    await requestPermission(HEALTH_PERMISSIONS)
  }
}

/** Health Connect ready, and the steps readable, or throws. */
async function initializeStepReading(options: ReadOptions = {}) {
  await initializeHealthConnect(options)

  if (!(await canReadSteps())) {
    throw new HealthConnectAccessError()
  }
}

/**
 * Retrieves daily step totals from Health Connect for the given period.
 *
 * Health Connect returns one aggregated result per day.
 * Missing days are explicitly added with 0 steps so that the returned
 * array always contains one entry for every day in the requested period.
 */
async function getHealthConnectDailyStats(
  startDate: Date,
  endDate: Date,
): Promise<DayStat[]> {
  const result = await aggregateGroupByPeriod({
    recordType: 'Steps',
    timeRangeFilter: {
      operator: 'between',
      startTime: startDate.toISOString(),
      endTime: endDate.toISOString(),
    },
    timeRangeSlicer: {
      period: 'DAYS',
      length: 1,
    },
  })

  const stats = new Map<string, number>()

  for (const bucket of result) {
    const date = new Date(bucket.startTime)
    const key = getDateKey(date)

    stats.set(
      key,
      Number(bucket.result?.COUNT_TOTAL ?? 0),
    )
  }

  const days: DayStat[] = []
  const current = new Date(startDate)

  while (current < endDate) {
    const key = getDateKey(current)

    days.push({
      date: key,
      steps: stats.get(key) ?? 0,
    })

    current.setDate(current.getDate() + 1)
  }

  return days
}

/**
 * The steps of a day in 1-minute slices, or null when they cannot give
 * its activity minutes.
 */
type SliceReader = (
  start: Date,
  end: Date,
  daySteps: number,
) => Promise<StepSlice[] | null>

const readHealthConnectSlices: SliceReader = (start, end) =>
  getHealthConnectStepSlices(start, end)

/**
 * HUAWEI Health, one sign-in for all the days; null for a day without
 * trustworthy minutes (ADR 0013, amendment of 2026-11-30).
 */
function huaweiSliceReader(): SliceReader {
  const session: HuaweiSession = {}

  return async (start, end, daySteps) => {
    const slices = await getHuaweiStepSlices(start, end, session)

    return isMinuteDetailUsable(slices, daySteps) ? slices : null
  }
}

/**
 * Adds the activity minutes (ADR 0010) to the last `count` days, read
 * minute by minute. A day that cannot be read keeps its steps only.
 */
async function addActivityMinutes(
  days: DayStat[],
  count: number,
  now: Date,
  readSlices: SliceReader = readHealthConnectSlices,
) {
  // slice(-0) would take every day.
  if (count <= 0) {
    return days
  }

  const sleepHours = await loadSleepHours()

  for (const day of days.slice(-count)) {
    const [year, month, date] = day.date.split('-').map(Number)
    const start = new Date(year, month - 1, date)
    const end = new Date(year, month - 1, date + 1)

    try {
      const slices = await readSlices(start, end < now ? end : now, day.steps)

      if (slices) {
        Object.assign(day, computeDayActivity(slices, sleepHours))
      }
    } catch (error) {
      console.error(`Activity minutes of ${day.date} unavailable:`, error)
    }
  }

  return days
}

/**
 * Retrieves the last 30 days of steps from Health Connect, with the
 * activity minutes of the last days.
 *
 * This function only reads local Health Connect data.
 * It does not access the backend and does not perform any synchronization.
 */
export async function getHealthConnectLast30Days(
  options: ReadOptions = {},
): Promise<DayStat[]> {
  await initializeStepReading(options)

  const now = new Date()

  const startDate = getStartOfDay(
    getDaysAgo(now, HISTORY_DAYS - 1),
  )

  const days = await getHealthConnectDailyStats(
    startDate,
    now,
  )

  return addActivityMinutes(
    days,
    options.activityDays ?? (await defaultActivityDays()),
    now,
  )
}

/**
 * Returns today's step count from Health Connect.
 *
 * Health Connect is initialized and the data is queried from the
 * beginning of the current local day until the current time.
 */
export async function getHealthConnectTodaySteps() {
  await initializeStepReading()

  const now = new Date()
  const startOfDay = getStartOfDay(now)

  const stats = await getHealthConnectDailyStats(
    startOfDay,
    now,
  )

  return stats[0]?.steps ?? 0
}

/**
 * Sends today's Health Connect step count to the backend.
 *
 * The backend keeps the highest value of the day, so no comparison with
 * the server value is needed. Returns today's Health Connect count.
 */
export async function syncTodaySteps() {
  const steps = await getHealthConnectTodaySteps()

  await postMySteps([
    { date: getDateKey(new Date()), steps },
  ])

  return steps
}

/**
 * Sends the supplied daily totals to the backend in one request.
 *
 * Returns the dates the backend actually recorded (new day or higher
 * total than the stored one).
 */
export async function syncStatsToServer(
  healthConnectStats: DayStat[],
) {
  const updatedDates = await postMySteps(healthConnectStats)

  // The 30 days had their activity minutes: no need to send them again.
  const withMinutes = healthConnectStats.filter(
    (day) => day.activeMinutes != null,
  )

  if (withMinutes.length >= HISTORY_DAYS) {
    await AsyncStorage.setItem(ACTIVITY_BACKFILL_KEY, 'true')
  }

  return updatedDates
}

/**
 * Computes the activity minutes of the last days (ACTIVITY_DAYS, or the
 * 30 days until they were sent once) and sends them with their steps.
 * Separate from the steps so that a screen can show and send the steps
 * first: the minutes read the source minute by minute, which takes a
 * while for 30 days.
 */
export async function syncActivityMinutes(days: DayStat[]) {
  const copies = days.map(({ date, steps }) => ({ date, steps }))
  const withMinutes = (
    await addActivityMinutes(
      copies,
      await defaultActivityDays(),
      new Date(),
      (await loadStepSource()) === 'huawei'
        ? huaweiSliceReader()
        : readHealthConnectSlices,
    )
  ).filter((day) => day.activeMinutes != null)

  if (withMinutes.length === 0) {
    return []
  }

  return syncStatsToServer(withMinutes)
}

/**
 * Synchronizes the last 30 days of step data with the backend.
 *
 * This is the complete synchronization operation used by "Sync now"
 * and manual refreshes:
 *
 * step source (ADR 0013) → read 30 days → PostgreSQL
 */
export async function syncLast30Days(
  options: ReadOptions = {},
): Promise<string[]> {
  // Huawei Health: the steps first, then the activity minutes of the
  // days whose minutes it has (ADR 0013, amendment of 2026-11-30).
  if ((await loadStepSource()) === 'huawei') {
    const days = await getHuaweiLast30Days()
    const updated = await syncStatsToServer(days)
    const minutes = await syncActivityMinutes(days).catch((error) => {
      console.error('HUAWEI Health activity minutes unavailable:', error)

      return []
    })

    return [...new Set([...updated, ...minutes])]
  }

  // Without Health Connect: the phone step counter when the build has it
  // (today only), else nothing to send.
  if (!(await isHealthConnectAvailable())) {
    const steps = await syncPhoneSteps({
      requestPermission: options.requestPermissions ?? true,
    })

    return steps === null ? [] : [getDateKey(new Date())]
  }

  const healthConnectStats =
    await getHealthConnectLast30Days(options)

  return syncStatsToServer(
    healthConnectStats,
  )
}


/**
 * The last 30 days of the chosen source (Health Connect or Huawei
 * Health), without activity minutes, and the days whose total differs
 * from the stored one (ADR 0013, amendment of 2026-11-27). Null on a
 * phone with neither: the phone step counter only knows today.
 */
export async function previewReplacement() {
  let days: DayStat[]

  if ((await loadStepSource()) === 'huawei') {
    days = await getHuaweiLast30Days()
  } else if (await isHealthConnectAvailable()) {
    days = await getHealthConnectLast30Days({ activityDays: 0 })
  } else {
    return null
  }

  const stored = await getMySteps(days[0]?.date)

  return { days, changes: planReplacement(days, stored) }
}

/**
 * Replaces the stored totals by the source ones, lower included, after
 * the user confirmed the changes. Returns the dates actually changed.
 */
export async function replaceStoredSteps(days: DayStat[]) {
  return postMySteps(
    days.map(({ date, steps }) => ({ date, steps })),
    { replace: true },
  )
}
