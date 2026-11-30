import { router, useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { getLeaderboard, getMySteps, type DayStat } from '../../api/steps'
import { getMyBadges, type BadgeReport } from '@/api/badges'
import { noteBadgeReport } from '@/services/newBadges'
import {
  getHealthConnectLast30Days,
  isHealthConnectAvailable,
  syncActivityMinutes,
  HealthConnectAccessError,
  syncStatsToServer,
} from '../../services/stepSync'
import {
  getHuaweiLast30Days,
  HuaweiAccessError,
  type HuaweiAccessReason,
} from '@/services/huaweiHealth'
import { useHuaweiSuggestion } from '@/services/huaweiSuggestion'
import { noHealthConnectNotice } from '@/services/noHealthConnectNotice'
import { syncPhoneSteps } from '@/services/phoneSteps'
import { loadStepSource } from '@/services/stepSource'
import TabScreenHeader from '../../components/TabScreenHeader'
import HealthConnectAccessNotice from '@/components/HealthConnectAccessNotice'
import HuaweiAccessNotice from '@/components/HuaweiAccessNotice'
import HuaweiSuggestionCard from '@/components/home/HuaweiSuggestionCard'
import LastWeekCard from '@/components/home/LastWeekCard'
import LevelCard from '@/components/home/LevelCard'
import QuoteOfTheDay from '@/components/home/QuoteOfTheDay'
import StreakCard from '@/components/home/StreakCard'
import WeekRankCard from '@/components/home/WeekRankCard'
import DayProgressRing from '@/components/stats/DayProgressRing'
import {
  computeStreaks,
  computeWeekRank,
  type Streaks,
  type WeekRank,
} from '@/services/insights'
import {
  isProvisional,
  showsLastWeekRecap,
} from '@/services/leaderboardPeriods'
import { useTheme, useThemedStyles, type Colors } from '@/theme'

const DAILY_GOAL = 10_000

/** The whole history: the record streak covers it all. */
const HISTORY_START = '2000-01-01'

function localDateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

export default function HomeScreen() {
  const styles = useThemedStyles(createStyles)
  const { colors } = useTheme()
  const { t } = useTranslation()

  const [todaySteps, setTodaySteps] = useState<number | null>(null)
  const [stepsError, setStepsError] = useState<string | null>(null)
  // HUAWEI Health unreadable until the user acts (consent, switch).
  const [huaweiAccess, setHuaweiAccess] =
    useState<HuaweiAccessReason | null>(null)
  // Access to the steps refused in Health Connect.
  const [healthConnectDenied, setHealthConnectDenied] = useState(false)
  // Phone without Health Connect (Huawei): says where the steps come from.
  const [noHealthConnect, setNoHealthConnect] = useState(false)
  const [rank, setRank] = useState<WeekRank | null>(null)
  const [rankError, setRankError] = useState(false)
  // Monday to Wednesday: how last week ended.
  const [lastWeek, setLastWeek] = useState<{
    rank: WeekRank
    provisional: boolean
  } | null>(null)
  const [streaks, setStreaks] = useState<Streaks | null>(null)
  const [historyError, setHistoryError] = useState(false)
  // Badge level; null without badges on the server (older API) or on error.
  const [badges, setBadges] = useState<BadgeReport | null>(null)
  // Huawei Health installed while reading Health Connect (ADR 0013).
  const huaweiSuggestion = useHuaweiSuggestion()
  const [loaded, setLoaded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const loading = useRef(false)

  const load = useCallback(async () => {
    if (loading.current) {
      return
    }

    loading.current = true

    const todayKey = localDateKey(new Date())
    // Read on the phone (Health Connect or step counter).
    let deviceToday: number | null = null

    try {
      // Huawei Health chosen (ADR 0013): read through its cloud API.
      const withHuawei =
        Platform.OS === 'android' && (await loadStepSource()) === 'huawei'
      // No Health Connect (Huawei phone): today's steps come from the
      // phone step counter when the build has it, else from the server.
      const withHealthConnect =
        !withHuawei && (await isHealthConnectAvailable())

      setNoHealthConnect(
        Platform.OS !== 'web' && !withHealthConnect && !withHuawei,
      )

      if (withHuawei) {
        try {
          const stats = await getHuaweiLast30Days()

          deviceToday =
            stats.find((day) => day.date === todayKey)?.steps ?? 0
          setTodaySteps(deviceToday)
          setStepsError(null)
          setHuaweiAccess(null)

          try {
            await syncStatsToServer(stats)
          } catch (err) {
            console.error('Step synchronization error:', err)
          }

          // In the background, as with Health Connect: the minutes of
          // the last days, when the device uploads them (ADR 0013).
          syncActivityMinutes(stats).catch((err) => {
            console.error('Activity minutes synchronization error:', err)
          })
        } catch (err) {
          console.error('Huawei Health step read error:', err)

          if (err instanceof HuaweiAccessError) {
            setHuaweiAccess(err.reason)
          }

          setStepsError(
            err instanceof Error
              ? err.message
              : t('home.healthConnectError'),
          )
        }
      }

      if (!withHuawei) {
        setHuaweiAccess(null)
      }

      if (!withHealthConnect) {
        setHealthConnectDenied(false)
      }

      if (Platform.OS !== 'web' && !withHealthConnect && !withHuawei) {
        try {
          deviceToday = await syncPhoneSteps()
        } catch (err) {
          console.error('Phone step counter error:', err)
        }

        setStepsError(null)
      }

      // Health Connect first, then send it to the server before reading
      // the leaderboard and the history, so that they include today.
      if (withHealthConnect) {
        try {
          // Steps only: shown and sent at once; the activity minutes
          // follow below, without delaying the screen.
          const stats = await getHealthConnectLast30Days({ activityDays: 0 })

          deviceToday =
            stats.find((day) => day.date === todayKey)?.steps ?? 0
          setTodaySteps(deviceToday)
          setStepsError(null)
          setHealthConnectDenied(false)

          try {
            await syncStatsToServer(stats)
          } catch (err) {
            console.error('Step synchronization error:', err)
          }

          // In the background: the minutes of the last days (30 the
          // first time after the update, ADR 0010).
          syncActivityMinutes(stats).catch((err) => {
            console.error('Activity minutes synchronization error:', err)
          })
        } catch (err) {
          if (err instanceof HealthConnectAccessError) {
            setHealthConnectDenied(true)
          } else {
            console.error('Health Connect step read error:', err)
            setHealthConnectDenied(false)
          }

          // The technical detail stays in the logs and the diagnostics.
          setStepsError(t('home.healthConnectError'))
        }
      }

      // Badges after the sync above: today's steps can earn some.
      const [board, history, lastBoard, badgeReport] = await Promise.allSettled([
        getLeaderboard('week'),
        getMySteps(HISTORY_START),
        showsLastWeekRecap(new Date())
          ? getLeaderboard('week', 1)
          : Promise.resolve(null),
        getMyBadges(),
      ])

      // Best effort, no error shown: the card disappears.
      if (badgeReport.status === 'fulfilled') {
        noteBadgeReport(badgeReport.value)
        setBadges(badgeReport.value)
      } else {
        setBadges(null)
      }

      // Best effort, no error shown: the card is a reminder. An API
      // without past leaderboards ignores the offset (no `end`).
      const last = lastBoard.status === 'fulfilled' ? lastBoard.value : null
      const lastRank = last?.end ? computeWeekRank(last.results) : null

      setLastWeek(
        last?.end && lastRank && lastRank.total > 1
          ? { rank: lastRank, provisional: isProvisional(last.end, todayKey) }
          : null,
      )

      if (board.status === 'fulfilled') {
        setRank(computeWeekRank(board.value.results))
        setRankError(false)
      } else {
        console.error('Leaderboard read error:', board.reason)
        setRankError(true)
      }

      if (history.status === 'fulfilled') {
        const days: DayStat[] = history.value.filter(
          (day) => day.date !== todayKey,
        )
        const serverToday =
          history.value.find((day) => day.date === todayKey)?.steps ?? 0
        const today = Math.max(serverToday, deviceToday ?? 0)

        days.push({ date: todayKey, steps: today })

        if (!withHealthConnect) {
          setTodaySteps(today)
        }

        setStreaks(computeStreaks(days, todayKey, DAILY_GOAL))
        setHistoryError(false)
      } else {
        console.error('Step history read error:', history.reason)
        setHistoryError(true)
      }
    } finally {
      loading.current = false
      setLoaded(true)
    }
  }, [t])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load]),
  )

  const refresh = useCallback(async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }, [load])

  return (
    <SafeAreaView edges={['top']} style={styles.screen}>
      <TabScreenHeader title="Step Challenge" />

      {!loaded ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
        >
          <Text style={styles.subtitle}>{t('home.today')}</Text>

          {huaweiAccess ? (
            <HuaweiAccessNotice reason={huaweiAccess} onRetry={load} />
          ) : healthConnectDenied ? (
            <HealthConnectAccessNotice onRetry={load} />
          ) : stepsError && todaySteps === null ? (
            <Text style={styles.error}>{stepsError}</Text>
          ) : (
            <View style={styles.ring}>
              <DayProgressRing steps={todaySteps ?? 0} goal={DAILY_GOAL} />
            </View>
          )}

          {noHealthConnect && (
            <Text style={styles.notice}>{noHealthConnectNotice(t)}</Text>
          )}

          {huaweiSuggestion.visible && (
            <HuaweiSuggestionCard
              onUseHuawei={() => router.push('/settings/sources')}
              onDismiss={huaweiSuggestion.dismiss}
            />
          )}

          {/* From today to the week: the streak right under the ring
              (today's goal keeps it going), then the friends. */}
          <StreakCard
            streaks={streaks}
            goal={DAILY_GOAL}
            error={historyError}
          />

          {lastWeek && (
            <LastWeekCard
              rank={lastWeek.rank}
              provisional={lastWeek.provisional}
              onOpenLeaderboard={() =>
                router.push({ pathname: '/leaderboard', params: { offset: '1' } })
              }
            />
          )}

          <WeekRankCard
            rank={rank}
            error={rankError}
            onOpenLeaderboard={() => router.push('/leaderboard')}
            onInviteFriends={() => router.push('/friends')}
          />

          {badges && (
            <LevelCard
              report={badges}
              onOpenBadges={() => router.push('/badges')}
            />
          )}

          <QuoteOfTheDay />
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const createStyles = (c: Colors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: c.background,
    },

    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },

    content: {
      padding: 16,
      paddingBottom: 32,
      gap: 16,
    },

    subtitle: {
      color: c.textSecondary,
      fontSize: 18,
      textAlign: 'center',
      marginTop: 8,
    },

    ring: {
      alignItems: 'center',
      marginBottom: 8,
    },

    notice: {
      color: c.textSecondary,
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
    },

    error: {
      color: c.danger,
      fontSize: 16,
      textAlign: 'center',
      marginVertical: 20,
    },
  })
