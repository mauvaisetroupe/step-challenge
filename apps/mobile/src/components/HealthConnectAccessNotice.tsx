import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'

import { requestHealthConnectAccess } from '@/services/stepSync'
import { useThemedStyles, type Colors } from '@/theme'

type Props = {
  /** Reads the steps again once the user acted. */
  onRetry: () => void
}

/**
 * Step Challenge may not read the steps in Health Connect: without them
 * it has nothing to count, so the home screen says so in place of the
 * ring, and offers to allow the access.
 */
export default function HealthConnectAccessNotice({ onRetry }: Props) {
  const styles = useThemedStyles(createStyles)
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  // Health Connect settings opened: read again when the user comes back.
  const waitingForSettings = useRef(false)

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && waitingForSettings.current) {
        waitingForSettings.current = false
        onRetry()
      }
    })

    return () => subscription.remove()
  }, [onRetry])

  const allow = async () => {
    setBusy(true)

    try {
      if (await requestHealthConnectAccess()) {
        onRetry()
      } else {
        waitingForSettings.current = true
      }
    } catch (error) {
      console.error('Health Connect access request failed:', error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={styles.notice}>
      <Text style={styles.title}>{t('healthConnectAccess.title')}</Text>
      <Text style={styles.text}>{t('healthConnectAccess.text')}</Text>

      <Pressable
        style={[styles.button, busy && styles.disabled]}
        onPress={allow}
        disabled={busy}
      >
        {busy ? (
          <ActivityIndicator color={styles.buttonText.color} />
        ) : (
          <Text style={styles.buttonText}>
            {t('healthConnectAccess.action')}
          </Text>
        )}
      </Pressable>
    </View>
  )
}

const createStyles = (c: Colors) =>
  StyleSheet.create({
    notice: {
      alignSelf: 'stretch',
      padding: 16,
      borderRadius: 16,
      backgroundColor: c.surfaceAlt,
    },

    title: {
      fontSize: 16,
      fontWeight: '600',
      color: c.text,
    },

    text: {
      marginTop: 6,
      fontSize: 15,
      lineHeight: 21,
      color: c.textSecondary,
    },

    button: {
      marginTop: 14,
      minHeight: 44,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.primary,
    },

    buttonText: {
      fontSize: 15,
      fontWeight: '600',
      color: c.onPrimary,
    },

    disabled: {
      opacity: 0.6,
    },
  })
