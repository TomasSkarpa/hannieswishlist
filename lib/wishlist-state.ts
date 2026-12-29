// The shared wishlist and the changes that can be made to it.
// Pure code: the server applies changes to the stored list, and the browser
// applies the same changes on screen while they are still being saved.

export interface WishlistItem {
  id: string
  url: string
  title: string
  description?: string
  image?: string
  siteName?: string
  category?: string
  received: boolean
  createdAt: number
}

export interface WishlistState {
  items: WishlistItem[]
  categories: string[]
  categoryIcons: Record<string, string>
  // Deleted item ids, so an old device importing its copy cannot bring them back.
  deletedItemIds: string[]
}

// null clears a field (undefined would be lost in JSON).
export type ItemUpdates = {
  [K in "title" | "description" | "image" | "category" | "received"]?: WishlistItem[K] | null
}

export type WishlistChange =
  | { type: "addItem"; item: WishlistItem }
  | { type: "updateItem"; id: string; updates: ItemUpdates }
  | { type: "deleteItem"; id: string }
  | { type: "addCategory"; name: string }
  | { type: "renameCategory"; from: string; to: string }
  | { type: "deleteCategory"; name: string }
  | { type: "setCategoryIcon"; name: string; icon: string }
  | {
      type: "import"
      items: WishlistItem[]
      categories: string[]
      categoryIcons: Record<string, string>
    }

export const UNCATEGORIZED = "Uncategorized"

const UPDATABLE_FIELDS = ["title", "description", "image", "category", "received"] as const

export function emptyState(): WishlistState {
  return { items: [], categories: [UNCATEGORIZED], categoryIcons: {}, deletedItemIds: [] }
}

function sortCategories(names: Iterable<string>): string[] {
  const unique = new Set(names)
  unique.delete(UNCATEGORIZED)
  return [UNCATEGORIZED, ...[...unique].sort((a, b) => a.localeCompare(b))]
}

function sortItems(items: WishlistItem[]): WishlistItem[] {
  return [...items].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
}

function withoutKey(record: Record<string, string>, key: string): Record<string, string> {
  return Object.fromEntries(Object.entries(record).filter(([name]) => name !== key))
}

// Every change can safely be applied twice: a retry after a lost response must
// not duplicate or undo anything.
export function applyChange(state: WishlistState, change: WishlistChange): WishlistState {
  switch (change.type) {
    case "addItem": {
      const { item } = change
      if (state.deletedItemIds.includes(item.id) || state.items.some((i) => i.id === item.id)) {
        return state
      }
      return {
        ...state,
        items: sortItems([item, ...state.items]),
        categories: item.category
          ? sortCategories([...state.categories, item.category])
          : state.categories,
      }
    }

    case "updateItem":
      return {
        ...state,
        // Someone else may have deleted the category in the meantime.
        categories: change.updates.category
          ? sortCategories([...state.categories, change.updates.category])
          : state.categories,
        items: state.items.map((item) => {
          if (item.id !== change.id) return item
          const updated: Record<string, unknown> = { ...item }
          for (const field of UPDATABLE_FIELDS) {
            const value = change.updates[field]
            if (value === undefined) continue
            if (value === null) delete updated[field]
            else updated[field] = value
          }
          return updated as unknown as WishlistItem
        }),
      }

    case "deleteItem":
      return {
        ...state,
        items: state.items.filter((item) => item.id !== change.id),
        deletedItemIds: state.deletedItemIds.includes(change.id)
          ? state.deletedItemIds
          : [...state.deletedItemIds, change.id],
      }

    case "addCategory":
      return { ...state, categories: sortCategories([...state.categories, change.name]) }

    case "renameCategory": {
      const { from, to } = change
      if (from === UNCATEGORIZED || to === UNCATEGORIZED || from === to) return state
      if (!state.categories.includes(from)) return state
      const icon = state.categoryIcons[from]
      const icons = withoutKey(state.categoryIcons, from)
      return {
        ...state,
        items: state.items.map((item) =>
          item.category === from ? { ...item, category: to } : item
        ),
        categories: sortCategories(state.categories.map((name) => (name === from ? to : name))),
        categoryIcons: icon ? { ...icons, [to]: icon } : icons,
      }
    }

    case "deleteCategory":
      if (change.name === UNCATEGORIZED) return state
      return {
        ...state,
        items: state.items.map((item) =>
          item.category === change.name ? { ...item, category: undefined } : item
        ),
        categories: state.categories.filter((name) => name !== change.name),
        categoryIcons: withoutKey(state.categoryIcons, change.name),
      }

    case "setCategoryIcon":
      return {
        ...state,
        categoryIcons: { ...state.categoryIcons, [change.name]: change.icon },
      }

    // Brings in the list a device kept for itself while the shared storage was
    // gone. It only ever adds: what is already shared stays as it is, except
    // that an item one device marked as received becomes received.
    case "import": {
      const known = new Map(state.items.map((item) => [item.id, item]))
      for (const item of change.items) {
        if (state.deletedItemIds.includes(item.id)) continue
        const existing = known.get(item.id)
        if (!existing) known.set(item.id, item)
        else if (item.received && !existing.received) {
          known.set(item.id, { ...existing, received: true })
        }
      }
      const items = sortItems([...known.values()])
      return {
        ...state,
        items,
        categories: sortCategories([
          ...state.categories,
          ...change.categories,
          ...items.flatMap((item) => (item.category ? [item.category] : [])),
        ]),
        categoryIcons: { ...change.categoryIcons, ...state.categoryIcons },
      }
    }
  }
}

const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max
const isOptionalText = (value: unknown, max: number) =>
  value === undefined || value === null || (typeof value === "string" && value.length <= max)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

function isItem(value: unknown): value is WishlistItem {
  return (
    isRecord(value) &&
    isText(value.id, 100) &&
    isText(value.url, 8000) &&
    typeof value.title === "string" &&
    typeof value.received === "boolean" &&
    typeof value.createdAt === "number" &&
    isOptionalText(value.description, 20000) &&
    isOptionalText(value.image, 100000) &&
    isOptionalText(value.siteName, 1000) &&
    isOptionalText(value.category, 200)
  )
}

export function isWishlistChange(value: unknown): value is WishlistChange {
  if (!isRecord(value)) return false
  switch (value.type) {
    case "addItem":
      return isItem(value.item)
    case "updateItem": {
      const updates = value.updates
      return (
        isText(value.id, 100) &&
        isRecord(updates) &&
        (updates.title === undefined || typeof updates.title === "string") &&
        (updates.received === undefined || typeof updates.received === "boolean") &&
        isOptionalText(updates.description, 20000) &&
        isOptionalText(updates.image, 100000) &&
        isOptionalText(updates.category, 200)
      )
    }
    case "deleteItem":
      return isText(value.id, 100)
    case "addCategory":
    case "deleteCategory":
      return isText(value.name, 200)
    case "renameCategory":
      return isText(value.from, 200) && isText(value.to, 200)
    case "setCategoryIcon":
      return isText(value.name, 200) && isText(value.icon, 100)
    case "import":
      return (
        Array.isArray(value.items) &&
        value.items.every(isItem) &&
        Array.isArray(value.categories) &&
        value.categories.every((name) => isText(name, 200)) &&
        isRecord(value.categoryIcons) &&
        Object.values(value.categoryIcons).every((icon) => typeof icon === "string")
      )
    default:
      return false
  }
}
