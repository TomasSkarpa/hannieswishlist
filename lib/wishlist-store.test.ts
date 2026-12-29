// Runs against a real, disposable Postgres:
//   docker run --rm -d -p 5499:5432 -e POSTGRES_PASSWORD=test postgres:17-alpine
//   TEST_DATABASE_URL=postgres://postgres:test@localhost:5499/postgres npm test
import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import postgres from "postgres"
import type { WishlistItem } from "./wishlist-state.ts"
import { changeWishlist, closeWishlist, readWishlist } from "./wishlist-store.ts"

const url = process.env.TEST_DATABASE_URL
const options = { skip: url ? false : "TEST_DATABASE_URL is not set" }

const item = (id: string, extra: Partial<WishlistItem> = {}): WishlistItem => ({
  id,
  url: `https://shop.example/${id}`,
  title: `Item ${id}`,
  received: false,
  createdAt: Number(id.replace(/\D/g, "")) || 1,
  ...extra,
})

let sql: postgres.Sql

before(async () => {
  if (!url) return
  process.env.DATABASE_URL = url
  sql = postgres(url, { onnotice: () => {} })
  await sql`drop table if exists items, categories, imports`
})

after(async () => {
  await closeWishlist()
  await sql?.end()
})

test("the first requests can arrive at once and find an empty list", options, async () => {
  const states = await Promise.all([readWishlist(), readWishlist(), readWishlist()])
  for (const state of states) {
    assert.deepEqual(state, { items: [], categories: ["Uncategorized"], categoryIcons: {}, deletedItemIds: [] })
  }
})

test("an old list is stored with everything it had", options, async () => {
  const full = item("3", {
    title: "Kabelka „žluťoučká“ 🎁 '; drop table items; --",
    description: "popis",
    image: "https://img.example/a.jpg",
    siteName: "zalando.cz",
    category: "kabelky",
    received: true,
  })
  const state = await changeWishlist([
    { type: "import", items: [item("1"), full], categories: ["prdiky"], categoryIcons: { kabelky: "Gift" } },
  ])
  assert.deepEqual(state.items, [full, item("1")])
  assert.deepEqual(state.categories, ["Uncategorized", "kabelky", "prdiky"])
  assert.deepEqual(state.categoryIcons, { kabelky: "Gift" })
  assert.deepEqual(await readWishlist(), state)
  assert.equal((await sql`select payload from imports`)[0].payload.items.length, 2)
})

test("many devices writing at once lose nothing", options, async () => {
  const numbers = Array.from({ length: 30 }, (_, index) => 100 + index)
  await Promise.all(numbers.map((n) => changeWishlist([{ type: "addItem", item: item(`n${n}`) }])))
  assert.equal((await readWishlist()).items.length, 32)
})

test("categories can be renamed and deleted, their items stay", options, async () => {
  let state = await changeWishlist([
    { type: "renameCategory", from: "kabelky", to: "bags" },
    { type: "setCategoryIcon", name: "bags", icon: "Star" },
  ])
  assert.equal(state.items.find((i) => i.id === "3")?.category, "bags")
  assert.deepEqual(state.categoryIcons, { bags: "Star" })
  assert.equal(state.categories.includes("kabelky"), false)

  state = await changeWishlist([{ type: "deleteCategory", name: "bags" }])
  assert.equal("category" in state.items.find((i) => i.id === "3")!, false)

  // Another device still offered the deleted category.
  state = await changeWishlist([{ type: "updateItem", id: "3", updates: { category: "bags" } }])
  assert.equal(state.items.find((i) => i.id === "3")?.category, "bags")
})

test("deleted items stay deleted but can be recovered from the database", options, async () => {
  await changeWishlist([{ type: "deleteItem", id: "3" }, { type: "deleteCategory", name: "bags" }])
  const state = await changeWishlist([
    { type: "import", items: [item("3")], categories: [], categoryIcons: {} },
  ])
  assert.equal(state.items.some((i) => i.id === "3"), false)
  const [row] = await sql`select title, deleted_at from items where id = '3'`
  assert.ok(row.title.startsWith("Kabelka") && row.deleted_at)
})

test("a failed change leaves nothing half done", options, async () => {
  const before = await readWishlist()
  await assert.rejects(
    changeWishlist([
      { type: "addItem", item: item("900") },
      { type: "addItem", item: item("901", { title: null as never }) },
    ])
  )
  assert.deepEqual(await readWishlist(), before)
})

test("an unreachable database is an error, never an empty list", options, async () => {
  await closeWishlist()
  process.env.DATABASE_URL = "postgres://nobody:x@127.0.0.1:1/none"
  await assert.rejects(readWishlist())
  process.env.DATABASE_URL = url
  assert.ok((await readWishlist()).items.length > 0, "it recovers on its own")
})
