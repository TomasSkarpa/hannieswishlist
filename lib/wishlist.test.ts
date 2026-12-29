import assert from "node:assert/strict"
import { test } from "node:test"
import { createWishlistClient } from "./wishlist-client.ts"
import {
  applyChange,
  emptyState,
  isWishlistChange,
  type WishlistChange,
  type WishlistItem,
} from "./wishlist-state.ts"

const item = (id: string, extra: Partial<WishlistItem> = {}): WishlistItem => ({
  id,
  url: `https://shop.example/${id}`,
  title: `Item ${id}`,
  received: false,
  createdAt: Number(id.replace(/\D/g, "")) || 1,
  ...extra,
})

function fakeStorage(initial: Record<string, unknown> = {}) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]))
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
}

function fakeServer() {
  const server = { state: emptyState(), down: false, loseResponses: 0, posts: 0 }
  const request = (async (_url: string, init?: RequestInit) => {
    if (server.down) return new Response("{}", { status: 503 })
    if (init?.method === "POST") {
      server.posts++
      const { changes } = JSON.parse(String(init.body)) as { changes: WishlistChange[] }
      assert.ok(changes.every(isWishlistChange), "the server would reject this change")
      server.state = changes.reduce(applyChange, server.state)
      if (server.loseResponses-- > 0) throw new TypeError("network lost")
    }
    return Response.json({ state: server.state })
  }) as typeof fetch
  return { server, request }
}

const ids = (state: { items: WishlistItem[] } | null) => state?.items.map((i) => i.id)

test("old lists from several devices end up as one shared list", async () => {
  const { server, request } = fakeServer()
  const pcStorage = fakeStorage({
    "wishlist-items": [item("3"), item("1")],
    "wishlist-categories": ["Uncategorized", "kabelky"],
  })
  const before = pcStorage.getItem("wishlist-items")
  const pc = createWishlistClient(pcStorage, request)
  const hannie = createWishlistClient(
    fakeStorage({ "wishlist-items": [item("2"), item("1", { received: true })] }),
    request
  )
  const phone = createWishlistClient(fakeStorage(), request)

  assert.equal(phone.getSnapshot().state, null, "nothing loaded yet is not an empty list")
  await pc.sync()
  await hannie.sync()
  await Promise.all([pc.sync(), phone.sync()])

  for (const device of [pc, hannie, phone]) {
    assert.deepEqual(ids(device.getSnapshot().state), ["3", "2", "1"])
  }
  assert.equal(server.state.items.find((i) => i.id === "1")?.received, true)
  assert.deepEqual(server.state.categories, ["Uncategorized", "kabelky"])
  assert.equal(pcStorage.getItem("wishlist-items"), before, "the old copy stays untouched")
})

test("each old list is imported once and cannot bring deleted items back", async () => {
  const { server, request } = fakeServer()
  const storage = fakeStorage({ "wishlist-items": [item("1"), item("2")] })
  const pc = createWishlistClient(storage, request)
  await pc.sync()
  await pc.change({ type: "deleteItem", id: "1" })
  await createWishlistClient(storage, request).sync()
  await createWishlistClient(fakeStorage({ "wishlist-items": [item("1")] }), request).sync()
  assert.deepEqual(ids(server.state), ["2"])
})

test("a storage outage never empties the list or loses changes", async () => {
  const { server, request } = fakeServer()
  const storage = fakeStorage({ "wishlist-items": [item("1")] })
  server.down = true
  const device = createWishlistClient(storage, request)
  await device.sync()
  assert.deepEqual(ids(device.getSnapshot().state), ["1"])
  assert.equal(device.getSnapshot().problem, "save")

  await device.change({ type: "addItem", item: item("2") })
  const reloaded = createWishlistClient(storage, request)
  assert.deepEqual(ids(reloaded.getSnapshot().state), ["2", "1"])

  server.down = false
  await reloaded.sync()
  assert.deepEqual(ids(server.state), ["2", "1"])
  assert.equal(reloaded.getSnapshot().problem, null)

  server.down = true
  const fresh = createWishlistClient(fakeStorage(), request)
  await fresh.sync()
  assert.equal(fresh.getSnapshot().state, null)
  assert.equal(fresh.getSnapshot().problem, "load")
})

test("devices changing different things at once keep both changes", async () => {
  const { server, request } = fakeServer()
  const a = createWishlistClient(fakeStorage(), request)
  const b = createWishlistClient(fakeStorage(), request)
  await a.change({ type: "addItem", item: item("1", { category: "kabelky" }) })
  await b.sync()
  await Promise.all([
    a.change({ type: "updateItem", id: "1", updates: { received: true } }),
    b.change({ type: "updateItem", id: "1", updates: { title: "New title" } }),
    b.change({ type: "addItem", item: item("2") }),
    a.change({ type: "renameCategory", from: "kabelky", to: "bags" }),
  ])
  await Promise.all([a.sync(), b.sync()])
  assert.deepEqual(a.getSnapshot().state, b.getSnapshot().state)
  assert.equal(server.state.items.length, 2)
  const first = server.state.items.find((i) => i.id === "1")
  assert.deepEqual([first?.received, first?.title, first?.category], [true, "New title", "bags"])
})

test("retrying after a lost response changes nothing twice", async () => {
  const { server, request } = fakeServer()
  const device = createWishlistClient(fakeStorage(), request)
  server.loseResponses = 1
  await device.change({ type: "addItem", item: item("1") })
  assert.equal(device.getSnapshot().problem, "save")
  await device.sync()
  assert.equal(server.posts, 2)
  assert.deepEqual(ids(server.state), ["1"])
})

test("clearing a field survives JSON", async () => {
  const { server, request } = fakeServer()
  const device = createWishlistClient(fakeStorage(), request)
  await device.change({ type: "addItem", item: item("1", { category: "x", description: "d" }) })
  await device.change({ type: "updateItem", id: "1", updates: { category: null, description: null } })
  assert.equal("category" in server.state.items[0], false)
  assert.equal("description" in server.state.items[0], false)
})
