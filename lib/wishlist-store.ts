import postgres from "postgres"
import {
  applyChange,
  type WishlistChange,
  type WishlistItem,
  type WishlistState,
} from "./wishlist-state.ts"

type Sql = postgres.Sql | postgres.TransactionSql

// Deleted items keep their row (deleted_at), so a mistake can be undone by hand
// and an old device importing its copy cannot bring them back.
const SCHEMA = `
  create table if not exists categories (
    name text primary key,
    icon text
  );
  create table if not exists items (
    id text primary key,
    url text not null,
    title text not null,
    description text,
    image text,
    site_name text,
    category text references categories (name)
      on delete set null deferrable initially deferred,
    received boolean not null default false,
    created_at double precision not null,
    updated_at timestamptz not null default now(),
    deleted_at timestamptz
  );
  create table if not exists imports (
    id bigint generated always as identity primary key,
    received_at timestamptz not null default now(),
    payload jsonb not null
  );
`

// Changes are applied one after another, so none can overwrite another.
const WRITE_LOCK = 20261229

let connection: Promise<postgres.Sql> | null = null

function connect(): Promise<postgres.Sql> {
  connection ??= (async () => {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error("DATABASE_URL is not set")
    const sql = postgres(url, { max: 5, connect_timeout: 5, onnotice: () => {} })
    try {
      await sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(${WRITE_LOCK})`
        await tx.unsafe(SCHEMA)
      })
      return sql
    } catch (error) {
      await sql.end({ timeout: 1 }).catch(() => {})
      throw error
    }
  })().catch((error) => {
    connection = null // try again on the next request
    throw error
  })
  return connection
}

async function readState(sql: Sql): Promise<WishlistState> {
  const [items, categories, deleted] = await Promise.all([
    sql`select * from items where deleted_at is null order by created_at desc, id`,
    sql`select name, icon from categories order by name`,
    sql`select id from items where deleted_at is not null`,
  ])
  const state: WishlistState = {
    items: items.map((row) => ({
      id: row.id,
      url: row.url,
      title: row.title,
      ...(row.description !== null && { description: row.description }),
      ...(row.image !== null && { image: row.image }),
      ...(row.site_name !== null && { siteName: row.site_name }),
      ...(row.category !== null && { category: row.category }),
      received: row.received,
      createdAt: row.created_at,
    })),
    categories: categories.map((row) => row.name),
    categoryIcons: Object.fromEntries(
      categories.filter((row) => row.icon !== null).map((row) => [row.name, row.icon])
    ),
    deletedItemIds: deleted.map((row) => row.id),
  }
  // An import of nothing only puts the categories in their usual order.
  return applyChange(state, { type: "import", items: [], categories: [], categoryIcons: {} })
}

function toRow(item: WishlistItem) {
  return {
    id: item.id,
    url: item.url,
    title: item.title,
    description: item.description ?? null,
    image: item.image ?? null,
    site_name: item.siteName ?? null,
    category: item.category ?? null,
    received: item.received,
    created_at: item.createdAt,
  }
}

async function writeDifference(sql: Sql, before: WishlistState, after: WishlistState) {
  for (const name of after.categories) {
    const icon = after.categoryIcons[name] ?? null
    if (before.categories.includes(name) && icon === (before.categoryIcons[name] ?? null)) continue
    await sql`
      insert into categories ${sql({ name, icon })}
      on conflict (name) do update set icon = excluded.icon`
  }

  // applyChange keeps the same object for every item it did not touch.
  const untouched = new Set(before.items)
  for (const item of after.items) {
    if (untouched.has(item)) continue
    const row = toRow(item)
    await sql`
      insert into items ${sql(row)}
      on conflict (id) do update set ${sql(row)}, updated_at = now()`
  }

  const deleted = after.deletedItemIds.filter((id) => !before.deletedItemIds.includes(id))
  if (deleted.length > 0) {
    await sql`update items set deleted_at = now() where id in ${sql(deleted)}`
  }

  const removed = before.categories.filter((name) => !after.categories.includes(name))
  if (removed.length > 0) await sql`delete from categories where name in ${sql(removed)}`
}

// These throw when the database cannot be reached. Callers must never turn that
// into an empty list: that is how every device once ended up with its own wishlist.

export async function readWishlist(): Promise<WishlistState> {
  const sql = await connect()
  const state = await sql.begin("isolation level repeatable read read only", readState)
  return state as WishlistState
}

export async function changeWishlist(changes: WishlistChange[]): Promise<WishlistState> {
  const sql = await connect()
  const state = await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${WRITE_LOCK})`
    // Keep exactly what each device sent on import, in case the merge needs a second look.
    for (const change of changes) {
      if (change.type === "import") {
        await tx`insert into imports (payload) values (${tx.json(change as never)})`
      }
    }
    const before = await readState(tx)
    await writeDifference(tx, before, changes.reduce(applyChange, before))
    return readState(tx)
  })
  return state as WishlistState
}

export async function closeWishlist(): Promise<void> {
  const open = connection
  connection = null
  if (open) await (await open).end({ timeout: 2 })
}
