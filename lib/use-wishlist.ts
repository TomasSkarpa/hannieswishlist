"use client"

import { useEffect, useState, useSyncExternalStore } from "react"
import { createWishlistClient } from "@/lib/wishlist-client"

const REFRESH_EVERY_MS = 60_000
// A tab nobody has touched for a while stops asking; it refreshes when used again.
const IDLE_AFTER_MS = 10 * 60_000

export function useWishlist() {
  const [client] = useState(() =>
    createWishlistClient(window.localStorage, window.fetch.bind(window))
  )
  const snapshot = useSyncExternalStore(client.subscribe, client.getSnapshot, client.getSnapshot)

  useEffect(() => {
    let lastUsed = Date.now()
    let lastSync = Date.now()

    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastSync < 3000) return
      lastSync = Date.now()
      void client.sync()
    }
    const onReturn = () => {
      lastUsed = Date.now()
      refresh()
    }
    const onUse = () => {
      const wasIdle = Date.now() - lastUsed > IDLE_AFTER_MS
      lastUsed = Date.now()
      if (wasIdle) refresh()
    }

    void client.sync()
    const timer = setInterval(() => {
      if (Date.now() - lastUsed < IDLE_AFTER_MS) refresh()
    }, REFRESH_EVERY_MS)
    document.addEventListener("visibilitychange", onReturn)
    window.addEventListener("focus", onReturn)
    window.addEventListener("online", onReturn)
    window.addEventListener("pageshow", onReturn)
    window.addEventListener("pointerdown", onUse)
    window.addEventListener("keydown", onUse)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onReturn)
      window.removeEventListener("focus", onReturn)
      window.removeEventListener("online", onReturn)
      window.removeEventListener("pageshow", onReturn)
      window.removeEventListener("pointerdown", onUse)
      window.removeEventListener("keydown", onUse)
    }
  }, [client])

  return { ...snapshot, change: client.change, sync: client.sync }
}
