import { NextRequest, NextResponse } from "next/server"
import { isSignedIn } from "@/lib/session"
import { isWishlistChange } from "@/lib/wishlist-state"
import { changeWishlist, readWishlist } from "@/lib/wishlist-store"

export const dynamic = "force-dynamic"

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } })
}

export async function GET(request: NextRequest) {
  if (!isSignedIn(request)) return reply({ error: "Please sign in" }, 401)
  try {
    return reply({ state: await readWishlist() })
  } catch (error) {
    console.error("Reading the wishlist failed:", error)
    return reply({ error: "The wishlist storage is not reachable" }, 503)
  }
}

export async function POST(request: NextRequest) {
  if (!isSignedIn(request)) return reply({ error: "Please sign in" }, 401)

  // Postgres cannot store the null character.
  const text = (await request.text()).replaceAll("\\u0000", "")
  let changes: unknown
  try {
    changes = JSON.parse(text)?.changes
  } catch {
    changes = null
  }
  if (!Array.isArray(changes) || changes.length === 0 || !changes.every(isWishlistChange)) {
    return reply({ error: "Invalid changes" }, 400)
  }

  try {
    return reply({ state: await changeWishlist(changes) })
  } catch (error) {
    console.error("Saving the wishlist failed:", error)
    return reply({ error: "The wishlist could not be saved" }, 503)
  }
}
