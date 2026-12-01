"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { ImagePlus, Loader2, Star, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Toggle } from "@/components/reusable/Toggle";
import { AppConfig } from "@/config/app.config";
import { getErrorMessage } from "@/lib/apiResponse";
import {
  PRODUCT_CATEGORIES,
  Product,
  ProductCategory,
  ProductPayload,
  ProductService,
} from "@/service/product/product.service";

const MAX_GALLERY = 10;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ACCEPTED = "image/jpeg,image/png,image/webp";

export const assetUrl = (path: string) => (path.startsWith("http") ? path : `${AppConfig().app.url}${path}`);

interface FormState {
  title: string;
  description: string;
  price: string;
  category: ProductCategory;
  imageUrl: string;
  galleryImages: string[];
  sizes: string;
  externalUrl: string;
  isActive: boolean;
  isFeatured: boolean;
  sortOrder: string;
}

const emptyForm: FormState = {
  title: "",
  description: "",
  price: "",
  category: "APPAREL",
  imageUrl: "",
  galleryImages: [],
  sizes: "",
  externalUrl: "",
  isActive: true,
  isFeatured: false,
  sortOrder: "0",
};

const fromProduct = (p: Product): FormState => ({
  title: p.title,
  description: p.description ?? "",
  price: p.price.toFixed(2),
  category: p.category,
  imageUrl: p.imageUrl,
  galleryImages: p.galleryImages.filter((g) => g !== p.imageUrl),
  sizes: p.sizes.join(", "),
  externalUrl: p.externalUrl ?? "",
  isActive: p.isActive,
  isFeatured: p.isFeatured,
  sortOrder: String(p.sortOrder),
});

type Errors = Partial<Record<keyof FormState, string>>;

function validateForm(form: FormState): Errors {
  const errors: Errors = {};
  if (!form.title.trim()) errors.title = "Title is required";
  else if (form.title.trim().length > 120) errors.title = "Keep the title under 120 characters";
  const price = Number(form.price);
  if (form.price.trim() === "" || Number.isNaN(price)) errors.price = "Enter a price, e.g. 25.00";
  else if (price < 0) errors.price = "Price cannot be negative";
  else if (!/^\d+(\.\d{1,2})?$/.test(form.price.trim())) errors.price = "Use at most 2 decimal places";
  if (!form.imageUrl) errors.imageUrl = "Add at least one product image";
  if (form.externalUrl.trim() && !/^https:\/\/\S+$/i.test(form.externalUrl.trim()))
    errors.externalUrl = "Link must start with https://";
  if (form.description.length > 2000) errors.description = "Keep the description under 2000 characters";
  return errors;
}

interface Props {
  open: boolean;
  product: Product | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export default function ProductFormDialog({ open, product, onOpenChange, onSaved }: Props) {
  const [form, setForm] = useState<FormState>(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<"main" | "gallery" | null>(null);
  const mainInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setForm(product ? fromProduct(product) : emptyForm);
      setErrors({});
    }
  }, [open, product]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const upload = async (files: FileList | null, target: "main" | "gallery") => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    const tooBig = list.find((f) => f.size > MAX_IMAGE_BYTES);
    if (tooBig) {
      toast.error(`${tooBig.name} is larger than 5 MB.`);
      return;
    }
    setUploading(target);
    try {
      if (target === "main") {
        set("imageUrl", await ProductService.uploadImage(list[0]));
      } else {
        const room = MAX_GALLERY - form.galleryImages.length;
        const urls: string[] = [];
        for (const file of list.slice(0, room)) urls.push(await ProductService.uploadImage(file));
        set("galleryImages", [...form.galleryImages, ...urls]);
        if (list.length > room) toast.info(`Only ${MAX_GALLERY} gallery images are allowed.`);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Image upload failed."));
    } finally {
      setUploading(null);
      if (mainInput.current) mainInput.current.value = "";
      if (galleryInput.current) galleryInput.current.value = "";
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const found = validateForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const payload: ProductPayload = {
      title: form.title.trim(),
      description: form.description.trim(),
      price: Number(Number(form.price).toFixed(2)),
      category: form.category,
      imageUrl: form.imageUrl,
      galleryImages: form.galleryImages,
      sizes: form.sizes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      externalUrl: form.externalUrl.trim(),
      isActive: form.isActive,
      isFeatured: form.isFeatured,
      sortOrder: Number.parseInt(form.sortOrder, 10) || 0,
    };

    setSaving(true);
    try {
      if (product) await ProductService.update(product.id, payload);
      else await ProductService.create({ ...payload, externalUrl: payload.externalUrl || undefined });
      toast.success(product ? "Product updated." : "Product added to the showcase.");
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not save the product."));
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    "w-full rounded-lg border border-lime-900/60 bg-[#0D1402] px-3 py-2 text-sm text-stone-200 placeholder:text-zinc-500 focus:border-primaryColor focus:outline-none";
  const label = "mb-1 block text-xs font-semibold uppercase tracking-wide text-zinc-400";
  const errorText = (key: keyof FormState) =>
    errors[key] ? <p className="mt-1 text-xs text-red-400">{errors[key]}</p> : null;

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-lime-900/60 bg-stone-950 text-stone-100 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-whiteColor">{product ? "Edit product" : "Add product"}</DialogTitle>
          <DialogDescription className="text-zinc-400">
            Showcase only: members can view products and contact the club to buy.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          {/* Images */}
          <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
            <div>
              <span className={label}>Main image *</span>
              <button
                type="button"
                onClick={() => mainInput.current?.click()}
                disabled={uploading !== null}
                className={`relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border-2 border-dashed ${
                  errors.imageUrl ? "border-red-700" : "border-lime-900/60"
                } bg-lime-950/20 hover:border-primaryColor focus:outline-none focus-visible:ring-2 focus-visible:ring-primaryColor`}
                aria-label={form.imageUrl ? "Replace main image" : "Upload main image"}
              >
                {uploading === "main" ? (
                  <Loader2 className="h-6 w-6 animate-spin text-primaryColor" />
                ) : form.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={assetUrl(form.imageUrl)} alt="Main product" className="h-full w-full object-cover" />
                ) : (
                  <span className="flex flex-col items-center gap-1 text-xs text-zinc-400">
                    <ImagePlus className="h-6 w-6 text-primaryColor" />
                    Upload
                  </span>
                )}
              </button>
              <input ref={mainInput} type="file" accept={ACCEPTED} hidden onChange={(e) => void upload(e.target.files, "main")} />
              {errorText("imageUrl")}
            </div>

            <div>
              <span className={label}>
                Gallery ({form.galleryImages.length}/{MAX_GALLERY})
              </span>
              <div className="flex flex-wrap gap-2">
                {form.galleryImages.map((url) => (
                  <div key={url} className="relative h-20 w-20 overflow-hidden rounded-lg border border-lime-900/60">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={assetUrl(url)} alt="Gallery" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => set("galleryImages", form.galleryImages.filter((g) => g !== url))}
                      className="absolute right-1 top-1 rounded-full bg-black/70 p-0.5 text-white hover:bg-red-600"
                      aria-label="Remove gallery image"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {form.galleryImages.length < MAX_GALLERY && (
                  <button
                    type="button"
                    onClick={() => galleryInput.current?.click()}
                    disabled={uploading !== null}
                    className="flex h-20 w-20 items-center justify-center rounded-lg border-2 border-dashed border-lime-900/60 text-zinc-400 hover:border-primaryColor focus:outline-none focus-visible:ring-2 focus-visible:ring-primaryColor"
                    aria-label="Add gallery images"
                  >
                    {uploading === "gallery" ? (
                      <Loader2 className="h-5 w-5 animate-spin text-primaryColor" />
                    ) : (
                      <ImagePlus className="h-5 w-5" />
                    )}
                  </button>
                )}
              </div>
              <input
                ref={galleryInput}
                type="file"
                accept={ACCEPTED}
                multiple
                hidden
                onChange={(e) => void upload(e.target.files, "gallery")}
              />
              <p className="mt-2 text-xs text-zinc-500">JPG, PNG or WEBP up to 5 MB each.</p>
            </div>
          </div>

          <div>
            <label htmlFor="product-title" className={label}>Title *</label>
            <input id="product-title" className={inputClass} value={form.title} maxLength={120}
              onChange={(e) => set("title", e.target.value)} placeholder="e.g. First Mile Club Tee" />
            {errorText("title")}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="product-price" className={label}>Price (£) *</label>
              <input id="product-price" className={inputClass} inputMode="decimal" value={form.price}
                onChange={(e) => set("price", e.target.value)} placeholder="25.00" />
              {errorText("price")}
            </div>
            <div>
              <label htmlFor="product-category" className={label}>Category *</label>
              <select id="product-category" className={inputClass} value={form.category}
                onChange={(e) => set("category", e.target.value as ProductCategory)}>
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="product-sort" className={label}>Display order</label>
              <input id="product-sort" className={inputClass} inputMode="numeric" value={form.sortOrder}
                onChange={(e) => set("sortOrder", e.target.value.replace(/\D/g, ""))} placeholder="0" />
            </div>
          </div>

          <div>
            <label htmlFor="product-description" className={label}>Description</label>
            <textarea id="product-description" rows={4} className={inputClass} value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="Material, fit, and anything members should know" />
            {errorText("description")}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="product-sizes" className={label}>Sizes</label>
              <input id="product-sizes" className={inputClass} value={form.sizes}
                onChange={(e) => set("sizes", e.target.value)} placeholder="S, M, L, XL" />
              <p className="mt-1 text-xs text-zinc-500">Comma separated. Leave empty if not applicable.</p>
            </div>
            <div>
              <label htmlFor="product-link" className={label}>External link</label>
              <input id="product-link" className={inputClass} value={form.externalUrl}
                onChange={(e) => set("externalUrl", e.target.value)} placeholder="https://" />
              {errorText("externalUrl")}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 rounded-xl border border-lime-900/40 bg-lime-950/20 p-3">
            <label className="flex items-center gap-3 text-sm text-stone-200">
              <Toggle checked={form.isActive} onChange={(v) => set("isActive", v)} />
              Visible in the app
            </label>
            <label className="flex items-center gap-3 text-sm text-stone-200">
              <Toggle checked={form.isFeatured} onChange={(v) => set("isFeatured", v)} />
              <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 text-amber-400" /> Featured</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => onOpenChange(false)} disabled={saving}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-50">
              Cancel
            </button>
            <button type="submit" disabled={saving || uploading !== null}
              className="inline-flex items-center gap-2 rounded-lg bg-primaryColor px-4 py-2 text-sm font-bold text-blackColor transition-colors hover:bg-lime-400 disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {product ? "Save changes" : "Add product"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
