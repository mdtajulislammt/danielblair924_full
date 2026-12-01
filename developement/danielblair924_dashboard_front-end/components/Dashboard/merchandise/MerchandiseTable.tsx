"use client";

import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { AlertCircle, Pencil, RefreshCw, Search, ShoppingBag, Star, Trash2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Toggle } from "@/components/reusable/Toggle";
import PaginationPage from "@/components/reusable/PaginationPage";
import { getErrorMessage } from "@/lib/apiResponse";
import {
  formatPrice,
  PRODUCT_CATEGORIES,
  Product,
  ProductCategory,
  ProductService,
} from "@/service/product/product.service";
import ProductFormDialog, { assetUrl } from "./ProductFormDialog";

const PAGE_SIZE = 10;

const categoryLabel = (value: string) => PRODUCT_CATEGORIES.find((c) => c.value === value)?.label ?? value;

export default function MerchandiseTable() {
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [category, setCategory] = useState<ProductCategory | "">("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [search]);

  const fetchProducts = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await ProductService.list({ page, limit: PAGE_SIZE, search: debouncedSearch, category });
      setProducts(res.items);
      setTotalPages(res.pagination.totalPages);
      setTotalItems(res.pagination.totalItems);
    } catch (err) {
      setError(getErrorMessage(err, "Could not load merchandise."));
    } finally {
      setIsLoading(false);
    }
  }, [page, debouncedSearch, category]);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  const replace = (updated: Product) => setProducts((list) => list.map((p) => (p.id === updated.id ? updated : p)));

  const toggleActive = async (product: Product) => {
    setBusyId(product.id);
    try {
      const updated = await ProductService.toggleActive(product.id);
      replace(updated);
      toast.success(updated.isActive ? `${updated.title} is visible in the app.` : `${updated.title} is hidden.`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not update visibility."));
    } finally {
      setBusyId(null);
    }
  };

  const toggleFeatured = async (product: Product) => {
    setBusyId(product.id);
    try {
      replace(await ProductService.update(product.id, { isFeatured: !product.isFeatured }));
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not update featured status."));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (product: Product) => {
    setBusyId(product.id);
    try {
      await ProductService.remove(product.id);
      toast.success(`${product.title} deleted.`);
      setConfirmDeleteId(null);
      if (products.length === 1 && page > 1) setPage(page - 1);
      else void fetchProducts();
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not delete the product."));
    } finally {
      setBusyId(null);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setDialogOpen(true);
  };

  const openEdit = (product: Product) => {
    setEditing(product);
    setDialogOpen(true);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-semibold leading-7 text-whiteColor">Merchandise</h2>
          <p className="mt-1 text-sm text-zinc-400">
            Club gear shown in the app&apos;s Club Showcase. Members contact the club to buy; there is no checkout.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-primaryColor px-4 shadow-[0_0_15px_rgba(161,244,0,0.3)] transition-colors hover:bg-lime-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-lime-200"
        >
          <span className="text-lg font-bold leading-4 text-blackColor">+</span>
          <span className="text-sm font-bold leading-5 text-blackColor">Add Product</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products..."
            aria-label="Search products"
            className="w-full rounded-lg border border-lime-900/60 bg-[#0D1402] py-2 pl-9 pr-3 text-sm text-stone-200 placeholder:text-zinc-500 focus:border-primaryColor focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-auto">
          {[{ value: "" as const, label: "All" }, ...PRODUCT_CATEGORIES].map((c) => (
            <button
              key={c.value || "all"}
              type="button"
              onClick={() => {
                setCategory(c.value);
                setPage(1);
              }}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primaryColor ${
                category === c.value
                  ? "bg-primaryColor text-stone-950 shadow-[0_0_10px_rgba(161,244,0,0.25)]"
                  : "border border-lime-900/40 bg-lime-950/30 text-stone-300 hover:bg-lime-900/40"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex w-full items-center justify-between rounded-xl border border-red-900/60 bg-red-950/30 p-4">
          <div className="flex items-center gap-3 text-sm text-red-400">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchProducts()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-800 bg-red-900/40 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-900/60"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      )}

      <div className="relative w-full overflow-hidden rounded-2xl border border-lime-900/60 bg-radial-[at_97%_0%] from-lime-950 to-stone-950 shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-lime-900/40 text-xs uppercase tracking-wide text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-semibold">Product</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 font-semibold">Price</th>
                <th className="px-4 py-3 font-semibold">Visible</th>
                <th className="px-4 py-3 font-semibold">Featured</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-lime-900/30">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3" colSpan={6}>
                      <div className="flex items-center gap-3">
                        <Skeleton className="h-12 w-12 rounded-lg bg-lime-900/30" />
                        <Skeleton className="h-4 w-1/3 bg-lime-900/30" />
                      </div>
                    </td>
                  </tr>
                ))
              ) : products.length === 0 && !error ? (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <ShoppingBag className="h-10 w-10 text-lime-700" />
                      <p className="font-semibold text-stone-200">
                        {debouncedSearch || category ? "No products match your filters" : "No merchandise yet"}
                      </p>
                      {!debouncedSearch && !category && (
                        <button
                          type="button"
                          onClick={openCreate}
                          className="rounded-lg bg-primaryColor px-4 py-2 text-sm font-bold text-blackColor hover:bg-lime-400"
                        >
                          Add your first product
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                products.map((product) => {
                  const busy = busyId === product.id;
                  return (
                    <tr key={product.id} className={product.isActive ? "" : "opacity-60"}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={assetUrl(product.imageUrl)}
                            alt=""
                            className="h-12 w-12 shrink-0 rounded-lg border border-lime-900/50 object-cover"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-stone-100">{product.title}</p>
                            {product.sizes.length > 0 && (
                              <p className="truncate text-xs text-zinc-500">Sizes: {product.sizes.join(", ")}</p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-stone-300">{categoryLabel(product.category)}</td>
                      <td className="px-4 py-3 font-semibold text-stone-100">
                        {formatPrice(product.price, product.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <Toggle checked={product.isActive} disabled={busy} onChange={() => void toggleActive(product)} />
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void toggleFeatured(product)}
                          aria-pressed={product.isFeatured}
                          aria-label={product.isFeatured ? "Remove from featured" : "Mark as featured"}
                          className="rounded-md p-1 hover:bg-lime-900/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-primaryColor disabled:opacity-50"
                        >
                          <Star
                            className={`h-5 w-5 ${product.isFeatured ? "fill-amber-400 text-amber-400" : "text-zinc-600"}`}
                          />
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          {confirmDeleteId === product.id ? (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void remove(product)}
                                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                              >
                                {busy ? "Deleting…" : "Confirm delete"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(product)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-lime-900/60 bg-lime-950/30 px-3 py-1.5 text-xs font-semibold text-stone-200 hover:bg-lime-900/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primaryColor"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(product.id)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-900/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {!isLoading && totalItems > PAGE_SIZE && (
          <div className="border-t border-lime-900/40 px-4 pb-4 pt-2">
            <PaginationPage
              totalPages={totalPages}
              dataLength={products.length}
              totalItems={totalItems}
              currentPage={page}
              itemsPerPage={PAGE_SIZE}
              onPageChange={setPage}
            />
          </div>
        )}
      </div>

      <ProductFormDialog
        open={dialogOpen}
        product={editing}
        onOpenChange={setDialogOpen}
        onSaved={() => void fetchProducts()}
      />
    </div>
  );
}
