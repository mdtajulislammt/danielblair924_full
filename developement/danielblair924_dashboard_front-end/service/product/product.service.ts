import { Fetch } from "../../lib/Fetch";
import { unwrap } from "../../lib/apiResponse";

export type ProductCategory = "APPAREL" | "ACCESSORIES" | "MEDALS";

export const PRODUCT_CATEGORIES: { value: ProductCategory; label: string }[] = [
  { value: "APPAREL", label: "Apparel" },
  { value: "ACCESSORIES", label: "Accessories" },
  { value: "MEDALS", label: "Medals" },
];

export interface Product {
  id: string;
  title: string;
  description: string | null;
  price: number;
  currency: string;
  category: ProductCategory;
  imageUrl: string;
  galleryImages: string[];
  images: string[];
  sizes: string[];
  externalUrl: string | null;
  isActive: boolean;
  isFeatured: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductPayload {
  title: string;
  description?: string;
  price: number;
  category: ProductCategory;
  imageUrl: string;
  galleryImages: string[];
  sizes: string[];
  externalUrl?: string;
  isActive: boolean;
  isFeatured: boolean;
  sortOrder: number;
}

export interface ProductListResponse {
  items: Product[];
  pagination: { totalItems: number; currentPage: number; totalPages: number; itemsPerPage: number };
}

export const formatPrice = (price: number, currency = "GBP") =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(price);

export const ProductService = {
  list: async (query: { page?: number; limit?: number; search?: string; category?: ProductCategory | "" }) => {
    const params = new URLSearchParams();
    params.set("page", String(query.page ?? 1));
    params.set("limit", String(query.limit ?? 10));
    if (query.search) params.set("search", query.search);
    if (query.category) params.set("category", query.category);
    return unwrap<ProductListResponse>(await Fetch.get(`/admin/products?${params.toString()}`));
  },

  create: async (payload: ProductPayload) => unwrap<Product>(await Fetch.post("/admin/products", payload)),

  update: async (id: string, payload: Partial<ProductPayload>) =>
    unwrap<Product>(await Fetch.patch(`/admin/products/${id}`, payload)),

  toggleActive: async (id: string) => unwrap<Product>(await Fetch.patch(`/admin/products/${id}/toggle-active`, {})),

  remove: async (id: string) => unwrap(await Fetch.delete(`/admin/products/${id}`)),

  uploadImage: async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append("file", file);
    const data = unwrap<{ url: string }>(await Fetch.post("/admin/products/upload", formData));
    return data.url;
  },
};
