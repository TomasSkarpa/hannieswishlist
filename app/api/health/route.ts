import { NextResponse } from "next/server"
import { readWishlist } from "@/lib/wishlist-store"

export const dynamic = "force-dynamic"

// For monitoring: healthy only when the wishlist can really be read.
export async function GET() {
  try {
    await readWishlist()
    return NextResponse.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } })
  } catch (error) {
    console.error("Health check failed:", error)
    return NextResponse.json({ status: "database unavailable" }, { status: 503 })
  }
}
