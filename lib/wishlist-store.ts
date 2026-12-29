import { randomUUID } from "node:crypto"
import { BlobPreconditionFailedError, get, put } from "@vercel/blob"
import {
  applyChange,
  emptyState,
  type WishlistChange,
  type WishlistState,
} from "@/lib/wishlist-state"

const STATE_PATH = "wishlist/state.json"
const MAX_ATTEMPTS = 6

interface StoredState {
  state: WishlistState
  etag: string | null
}

// Throws when storage cannot be reached. Callers must never turn that into an
// empty list: that is how every device used to end up with its own wishlist.
async function readStored(): Promise<StoredState> {
  const result = await get(STATE_PATH, { access: "private", useCache: false })
  if (!result) return { state: emptyState(), etag: null }
  if (result.statusCode !== 200) throw new Error("Unexpected storage response")
  const state = (await new Response(result.stream).json()) as WishlistState
  return { state: { ...emptyState(), ...state }, etag: result.blob.etag }
}

async function writeStored(state: WishlistState, etag: string | null): Promise<boolean> {
  try {
    await put(STATE_PATH, JSON.stringify(state), {
      access: "private",
      contentType: "application/json",
      ...(etag ? { ifMatch: etag } : { allowOverwrite: false }),
    })
    return true
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) return false
    // The very first write can lose a race with another device's first write.
    if (!etag && (await readStored()).etag) return false
    throw error
  }
}

export async function readWishlist(): Promise<WishlistState> {
  return (await readStored()).state
}

export async function changeWishlist(changes: WishlistChange[]): Promise<WishlistState> {
  // Keep exactly what each device sent on import, in case the merge needs a second look.
  for (const change of changes) {
    if (change.type !== "import") continue
    const stamp = new Date().toISOString().replace(/[:.]/g, "-")
    await put(`wishlist/imports/${stamp}-${randomUUID()}.json`, JSON.stringify(change), {
      access: "private",
      contentType: "application/json",
    })
  }

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 60 * attempt + Math.random() * 120))
    }
    const { state, etag } = await readStored()
    const next = changes.reduce(applyChange, state)
    if (await writeStored(next, etag)) return next
  }
  throw new Error("The wishlist is being changed by someone else, please try again")
}
