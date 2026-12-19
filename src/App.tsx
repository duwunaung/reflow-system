import { useCallback, useEffect, useRef, useState } from 'react'
import { BALANCE_TIMEOUT_MS, THEME_META, type ThemeName } from './config'
import { describeAiError, fetchBalance } from './ai/client'
import {
  clearKey,
  getBaseUrl,
  getStoredTheme,
  loadStoredKey,
  saveKey,
  saveTheme,
} from './lib/storage'
import { Gate, type ConnectedAuth } from './onboarding/Gate'
import { Shelf, type BalanceState } from './shelf/Shelf'
import { Reader } from './reader/Reader'
import type { BookRecord } from './book/types'

export default function App() {
  const [auth, setAuth] = useState<ConnectedAuth | null>(() => loadStoredKey())
  const [theme, setTheme] = useState<ThemeName>(() => getStoredTheme())
  const [balance, setBalance] = useState<BalanceState>({ status: 'idle' })
  const [openBook, setOpenBook] = useState<BookRecord | null>(null)
  const balanceTicket = useRef(0)

  // Apply theme tokens + browser chrome colour.
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    saveTheme(theme)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', THEME_META[theme].themeColor)
  }, [theme])

  const refreshBalance = useCallback(async (apiKey: string) => {
    const ticket = ++balanceTicket.current
    setBalance({ status: 'loading' })
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), BALANCE_TIMEOUT_MS)
    try {
      const info = await fetchBalance(apiKey, getBaseUrl(), controller.signal)
      if (ticket === balanceTicket.current) setBalance({ status: 'ok', info })
    } catch (error) {
      if (ticket === balanceTicket.current) {
        setBalance({ status: 'error', error: describeAiError(error) })
      }
    } finally {
      window.clearTimeout(timer)
    }
  }, [])

  // Fetch balance whenever we enter the shelf with a key.
  useEffect(() => {
    if (!auth) {
      setBalance({ status: 'idle' })
      return
    }
    void refreshBalance(auth.apiKey)
  }, [auth, refreshBalance])

  const handleConnected = useCallback((next: ConnectedAuth) => {
    saveKey(next.apiKey, next.remember)
    setAuth(next)
  }, [])

  const handleDisconnect = useCallback(() => {
    clearKey()
    setOpenBook(null)
    setAuth(null)
  }, [])

  if (!auth) {
    return <Gate onConnected={handleConnected} />
  }

  if (openBook) {
    return (
      <Reader
        book={openBook.doc}
        apiKey={auth.apiKey}
        theme={theme}
        onThemeChange={setTheme}
        onClose={() => setOpenBook(null)}
      />
    )
  }

  return (
    <Shelf
      auth={auth}
      balance={balance}
      onRefreshBalance={() => void refreshBalance(auth.apiKey)}
      onDisconnect={handleDisconnect}
      onOpenBook={setOpenBook}
      theme={theme}
      onThemeChange={setTheme}
    />
  )
}
