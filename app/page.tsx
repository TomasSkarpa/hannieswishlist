"use client"

import { useState, useEffect } from "react"
import { Gift, Sparkles, LogOut } from "lucide-react"
import Image from "next/image"
import { UrlInput } from "@/components/url-input"
import { WishlistItemList } from "@/components/wishlist-item-list"
import { LoginForm } from "@/components/login-form"
import { useAuth } from "@/components/auth-provider"
import { Button } from "@/components/ui/button"
import { CategorySelector } from "@/components/category-selector"
import { useWishlist } from "@/lib/use-wishlist"
import { UNCATEGORIZED, type WishlistItem } from "@/lib/wishlist-state"
import confetti from "canvas-confetti"
import { cn } from "@/lib/utils"

export default function Home() {
  const { isAuthenticated } = useAuth()
  return isAuthenticated ? <Wishlist /> : <LoginForm />
}

function Wishlist() {
  const { logout } = useAuth()
  const { state, problem, signedOut, imported, change, sync } = useWishlist()
  const [isLoading, setIsLoading] = useState(false)
  const [filterCategory, setFilterCategory] = useState<string | null>(null)

  const items = state?.items ?? []
  const categories = state?.categories ?? [UNCATEGORIZED]
  const categoryIcons = state?.categoryIcons ?? {}

  useEffect(() => {
    if (signedOut) void logout()
  }, [signedOut, logout])

  const getDomainFromUrl = (urlString: string): string => {
    try {
      const url = new URL(urlString)
      return url.hostname.replace(/^www\./, '')
    } catch {
      return urlString
    }
  }

  const handleAddItem = async (url: string, category: string) => {
    setIsLoading(true)
    try {
      const response = await fetch("/api/preview", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ url }),
      })

      let preview: any = {}
      if (response.ok) {
        preview = await response.json()
      } else {
        // If preview fails, still add the item with URL-based fallback
        console.warn("Preview fetch failed, using URL fallback")
      }

      // Generate a better fallback title from the URL
      const fallbackTitle = getDomainFromUrl(url)
      const title = preview.title?.trim() || preview.siteName?.trim() || fallbackTitle

      const newItem: WishlistItem = {
        id: crypto.randomUUID(),
        url,
        title,
        description: preview.description,
        image: preview.images?.[0] || preview.image,
        siteName: preview.siteName || getDomainFromUrl(url),
        category: category === "Uncategorized" ? undefined : category,
        received: false,
        createdAt: Date.now(),
      }

      void change({ type: "addItem", item: newItem })
      
      // Fire confetti celebration!
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#ffb6c1', '#f3e8ff', '#ffb6c1'],
      })
    } catch (error) {
      console.error("Error adding item:", error)
      // Even on error, add the item with URL-based title
      const fallbackTitle = getDomainFromUrl(url)
      const newItem: WishlistItem = {
        id: crypto.randomUUID(),
        url,
        title: fallbackTitle,
        description: undefined,
        image: undefined,
        siteName: fallbackTitle,
        category: category === "Uncategorized" ? undefined : category,
        received: false,
        createdAt: Date.now(),
      }
      void change({ type: "addItem", item: newItem })
      
      // Still celebrate!
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#ffb6c1', '#f3e8ff', '#ffb6c1'],
      })
    } finally {
      setIsLoading(false)
    }
  }

  const handleCreateCategory = (category: string) => {
    if (!categories.includes(category)) {
      void change({ type: "addCategory", name: category })
    }
  }

  const handleRenameCategory = (oldName: string, newName: string) => {
    void change({ type: "renameCategory", from: oldName, to: newName })
    if (filterCategory === oldName) setFilterCategory(newName)
  }

  const handleCategoryIconChange = (categoryName: string, icon: string) => {
    void change({ type: "setCategoryIcon", name: categoryName, icon })
  }

  const handleDeleteCategory = (categoryName: string) => {
    if (categoryName === UNCATEGORIZED) return

    const count = items.filter((item) => item.category === categoryName).length
    const message = count > 0
      ? `Delete category "${categoryName}"? This will move ${count} item(s) to "Uncategorized".`
      : `Delete category "${categoryName}"?`
    if (!confirm(message)) return

    void change({ type: "deleteCategory", name: categoryName })
    if (filterCategory === categoryName) setFilterCategory(null)
  }

  const handleChangeCategory = (id: string, category: string) => {
    void change({
      type: "updateItem",
      id,
      updates: { category: category === UNCATEGORIZED ? null : category },
    })
  }

  const handleToggleReceived = (id: string) => {
    const item = items.find((candidate) => candidate.id === id)
    if (item) void change({ type: "updateItem", id, updates: { received: !item.received } })
  }

  const handleDelete = (id: string) => {
    if (confirm("Are you sure you want to remove this item?")) {
      void change({ type: "deleteItem", id })
    }
  }

  const handleUpdateItem = (id: string, updates: Partial<WishlistItem>) => {
    void change({
      type: "updateItem",
      id,
      updates: {
        title: updates.title,
        description: updates.description ?? null,
        image: updates.image ?? null,
      },
    })
  }

  // Filter items based on selected category
  const filteredItems = filterCategory
    ? items.filter((item) => {
        const itemCategory = item.category || "Uncategorized"
        return itemCategory === filterCategory
      })
    : items

  const receivedCount = filteredItems.filter((item) => item.received).length
  const totalCount = filteredItems.length

  return (
    <div className="relative flex min-h-screen flex-col items-center overflow-hidden bg-background">
      {/* Main Content */}
      <main className="relative z-10 flex w-full max-w-6xl flex-col gap-8 px-4 py-12 sm:px-6 lg:px-8">
        {/* Logout Button */}
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={logout}
            className="gap-2"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </Button>
        </div>

        {/* Header */}
        <div className="flex flex-col items-center gap-4 text-center">

          {/* Cute Kitty Mascot */}
          <div className="relative h-20 w-20 shrink-0 animate-bounce-subtle">
            <Image
              src="/assets/images/kitty.png"
              alt="Cute kitty"
              fill
              sizes="80px"
              className="object-contain drop-shadow-lg"
              priority
            />
          </div>
          <div className="flex items-center gap-3">
            <Gift className="h-8 w-8 text-primary" />
            <h1 className="text-4xl font-bold tracking-tight">Hannie&apos;s Wishlist</h1>
            <Sparkles className="h-6 w-6 text-primary" />
          </div>
          {items.length > 0 && (
            <p className="text-muted-foreground">
              {filterCategory 
                ? `${receivedCount} of ${totalCount} items in "${filterCategory}"`
                : `${receivedCount} of ${items.length} items received`}
            </p>
          )}
        </div>

        {problem && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900"
          >
            <p>
              {problem === "save"
                ? "Your changes are only on this device so far. They will be sent as soon as the connection works."
                : state
                  ? "The latest wishlist could not be loaded. This is the last version this device saw."
                  : "The wishlist could not be loaded. Nothing is lost, please try again."}
            </p>
            <Button variant="outline" size="sm" onClick={() => void sync()}>
              Try again
            </Button>
          </div>
        )}

        {imported && window.location.hostname === "hannie.space" && (
          <p className="rounded-lg border bg-card p-4 text-center text-sm">
            The wishlist has moved to{" "}
            <a href="https://hannie.garden" className="font-semibold underline">
              hannie.garden
            </a>
            . Everything from this device is already there.
          </p>
        )}

        {/* URL Input */}
        <div className="w-full">
          <UrlInput
            onAdd={handleAddItem}
            isLoading={isLoading}
            categories={categories}
            onCreateCategory={handleCreateCategory}
            categoryIcons={categoryIcons}
          />
        </div>

        {/* Category Filter */}
        {items.length > 0 && (
          <div className="w-full">
            <p className="mb-2 text-sm text-muted-foreground">
              {filterCategory ? `Filtering by: ${filterCategory}` : "Filter by category:"}
            </p>
            <CategorySelector
              categories={categories}
              selectedCategory={filterCategory || ""}
              categoryIcons={categoryIcons}
              onSelect={(category) => {
                // If clicking "Show All" (empty string) or the same category, clear filter
                if (category === "" || filterCategory === category) {
                  setFilterCategory(null)
                } else {
                  setFilterCategory(category)
                }
              }}
              onCreateCategory={handleCreateCategory}
            />
          </div>
        )}

        {/* Wishlist Items */}
        {!state ? (
          problem ? null : (
            <p className="p-12 text-center text-muted-foreground">Loading the wishlist...</p>
          )
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed border-muted p-12 text-center">
            <div className="relative h-24 w-24">
              <Image
                src="/assets/images/kitty.png"
                alt="Cute kitty"
                fill
                sizes="96px"
                className="object-contain opacity-50"
              />
            </div>
            <div>
              <h2 className="text-xl font-semibold">
                {filterCategory ? `This category is empty` : "Your wishlist is empty"}
              </h2>
              <p className="mt-2 text-muted-foreground">
                {filterCategory 
                  ? `No items found in "${filterCategory}". Try selecting a different category or add items to this category.`
                  : "Paste a URL above to start adding items to your wishlist!"}
              </p>
            </div>
          </div>
        ) : (
          <WishlistItemList
            items={filteredItems}
            categories={categories}
            categoryIcons={categoryIcons}
            onToggleReceived={handleToggleReceived}
            onDelete={handleDelete}
            onChangeCategory={handleChangeCategory}
            onCreateCategory={handleCreateCategory}
            onRenameCategory={handleRenameCategory}
            onCategoryIconChange={handleCategoryIconChange}
            onDeleteCategory={handleDeleteCategory}
            onUpdateItem={handleUpdateItem}
            hideCategoryHeaders={filterCategory !== null}
          />
        )}
      </main>
    </div>
  )
}
