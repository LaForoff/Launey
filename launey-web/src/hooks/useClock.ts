import { useEffect, useMemo, useState } from 'react'

export function useClock(timeZone = 'system', language: 'ru' | 'en' = 'ru') {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000)

    return () => window.clearInterval(timer)
  }, [])

  return useMemo(
    () => ({
      date: new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ru-RU', {
        timeZone: timeZone === 'system' ? undefined : timeZone,
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(now),
      time: new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ru-RU', {
        timeZone: timeZone === 'system' ? undefined : timeZone,
        hour: '2-digit',
        minute: '2-digit',
      }).format(now),
    }),
    [now, timeZone, language],
  )
}
