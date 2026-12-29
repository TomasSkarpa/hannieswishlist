import {
  applyChange,
  emptyState,
  UNCATEGORIZED,
  type WishlistChange,
  type WishlistItem,
  type WishlistState,
} from "./wishlist-state.ts"

// The list the old version kept on each device. It is read once, sent to the
// shared list, and deliberately never changed or removed, so it stays a backup.
const LEGACY_ITEMS = "wishlist-items"
const LEGACY_CATEGORIES = "wishlist-categories"
const LEGACY_ICONS = "wishlist-category-icons"

const IMPORTED = "wishlist-shared-imported"
const CACHE = "wishlist-shared-cache"
const PENDING = "wishlist-shared-pending"

type Import = Extract<WishlistChange, { type: "import" }>
type LocalStore = Pick<Storage, "getItem" | "setItem" | "removeItem">

export interface WishlistSnapshot {
  // null until there is something real to show, so "still loading" and
  // "cannot load" are never mistaken for an empty wishlist.
  state: WishlistState | null
  problem: "load" | "save" | null
  signedOut: boolean
  imported: boolean
}

function readJson<T>(store: LocalStore, key: string): T | null {
  try {
    return JSON.parse(store.getItem(key) ?? "null") as T | null
  } catch {
    return null
  }
}

function writeJson(store: LocalStore, key: string, value: unknown) {
  try {
    store.setItem(key, JSON.stringify(value))
  } catch (error) {
    console.warn("Could not write to this device's storage:", error)
  }
}

export function readLegacyList(store: LocalStore): Import | null {
  if (store.getItem(IMPORTED)) return null
  const rawItems = readJson<Partial<WishlistItem>[]>(store, LEGACY_ITEMS)
  const rawCategories = readJson<unknown[]>(store, LEGACY_CATEGORIES)
  const rawIcons = readJson<Record<string, string>>(store, LEGACY_ICONS)

  const items = (Array.isArray(rawItems) ? rawItems : [])
    .filter((item) => item?.id && item.url)
    .map((item) => ({
      ...item,
      id: String(item.id),
      url: String(item.url),
      title: String(item.title || item.url),
      received: Boolean(item.received),
      createdAt: Number(item.createdAt) || 0,
    })) as WishlistItem[]
  const categories = (Array.isArray(rawCategories) ? rawCategories : []).filter(
    (name): name is string => typeof name === "string" && name !== "" && name !== UNCATEGORIZED
  )

  if (items.length === 0 && categories.length === 0) return null
  return { type: "import", items, categories, categoryIcons: rawIcons ?? {} }
}

export function createWishlistClient(store: LocalStore, request: typeof fetch) {
  let shared = readJson<WishlistState>(store, CACHE)
  let pending = readJson<WishlistChange[]>(store, PENDING) ?? []
  let legacy = readLegacyList(store)
  let problem: WishlistSnapshot["problem"] = null
  let signedOut = false
  let running: Promise<void> | null = null
  let snapshot = buildSnapshot()
  const listeners = new Set<() => void>()

  // What to show: the shared list plus everything this device still has to send.
  function buildSnapshot(): WishlistSnapshot {
    const unsent = legacy ? [legacy, ...pending] : pending
    const state =
      shared || unsent.length > 0 ? unsent.reduce(applyChange, shared ?? emptyState()) : null
    return { state, problem, signedOut, imported: legacy === null }
  }

  function publish() {
    snapshot = buildSnapshot()
    listeners.forEach((listener) => listener())
  }

  function accept(state: WishlistState) {
    shared = state
    problem = null
    writeJson(store, CACHE, state)
  }

  async function call(changes?: WishlistChange[]): Promise<WishlistState> {
    const response = await request(
      "/api/wishlist",
      changes
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ changes }),
          }
        : { cache: "no-store" }
    )
    if (response.status === 401) signedOut = true
    if (!response.ok) throw new Error(`Wishlist request failed with ${response.status}`)
    return (await response.json()).state
  }

  async function run() {
    let sending = false
    try {
      if (legacy) {
        sending = true
        accept(await call([legacy]))
        store.setItem(IMPORTED, new Date().toISOString())
        legacy = null
        publish()
      } else if (pending.length === 0) {
        accept(await call())
      }
      while (pending.length > 0) {
        sending = true
        const batch = pending
        accept(await call(batch))
        pending = pending.slice(batch.length)
        writeJson(store, PENDING, pending)
        publish()
      }
    } catch (error) {
      console.error("Syncing the wishlist failed:", error)
      if (!signedOut) problem = sending ? "save" : "load"
    }
    publish()
  }

  // One sync at a time. Changes made meanwhile are picked up by the running one.
  function sync(): Promise<void> {
    running ??= run().finally(() => {
      running = null
    })
    return running
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    sync,
    change(...changes: WishlistChange[]): Promise<void> {
      pending = [...pending, ...changes]
      writeJson(store, PENDING, pending)
      publish()
      return sync().then(() => (pending.length > 0 && !problem && !signedOut ? sync() : undefined))
    },
  }
}

export type WishlistClient = ReturnType<typeof createWishlistClient>
