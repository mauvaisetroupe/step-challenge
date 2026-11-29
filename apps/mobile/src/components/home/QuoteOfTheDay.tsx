import { useTranslation } from 'react-i18next'
import { StyleSheet, Text, View } from 'react-native'

import { quoteOfTheDay } from '@/services/dailyQuote'
import { useThemedStyles, type Colors } from '@/theme'

/** The quote of the day, at the bottom of the home screen. */
export default function QuoteOfTheDay() {
  const styles = useThemedStyles(createStyles)
  const { i18n } = useTranslation()
  const quote = quoteOfTheDay(new Date())
  const language = i18n.resolvedLanguage === 'fr' ? 'fr' : 'en'

  return (
    <View style={styles.container}>
      <Text style={styles.text}>
        {language === 'fr' ? `«\u00a0${quote.fr}\u00a0»` : `“${quote.en}”`}
      </Text>
      <Text style={styles.author}>— {quote.author[language]}</Text>
    </View>
  )
}

const createStyles = (c: Colors) =>
  StyleSheet.create({
    container: {
      paddingHorizontal: 16,
      paddingTop: 8,
      gap: 4,
    },

    text: {
      color: c.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      fontStyle: 'italic',
      textAlign: 'center',
    },

    author: {
      color: c.textSecondary,
      fontSize: 13,
      textAlign: 'center',
    },
  })
