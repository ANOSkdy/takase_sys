import "server-only";
import { z } from "zod";
import { getSql } from "@/db/client";
import { toReviewStatus, type ReviewStatus } from "@/domain/review-status";
import { orderSheetVendorNames } from "@/domain/sheet-vendor-order";
import { getProductSourceSummaries } from "@/services/products/sources";
import type { ProductSourceSummary } from "@/services/products/types";

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
const maxChangedCells = 500;

export const productSheetCategoryParamSchema = z.object({
  category: z
    .string()
    .transform((value, ctx) => {
      try {
        return decodeURIComponent(value).trim();
      } catch {
        ctx.addIssue({ code: "custom", message: "Invalid category encoding" });
        return z.NEVER;
      }
    })
    .pipe(z.string().min(1).max(200)),
});

const updateProductSheetCellSchema = z
  .object({
    vendorPriceId: z.string().uuid(),
    unitPrice: z
      .union([z.number(), z.string()])
      .optional()
      .transform((value, ctx) => {
        if (value === undefined) return undefined;
        if (typeof value === "string" && value.trim() === "") {
          ctx.addIssue({ code: "custom", message: "unitPrice is required when present" });
          return z.NEVER;
        }
        const numeric = typeof value === "number" ? value : Number(value);
        if (!Number.isFinite(numeric) || numeric < 0 || numeric > 999999999) {
          ctx.addIssue({ code: "custom", message: "unitPrice must be between 0 and 999999999" });
          return z.NEVER;
        }
        return numeric;
      }),
    priceUpdatedOn: z
      .union([z.string().trim().regex(dateRegex), z.null()])
      .optional()
      .transform((value) => (value === "" ? null : value)),
  })
  .refine((cell) => cell.unitPrice !== undefined || cell.priceUpdatedOn !== undefined, {
    message: "At least one editable field is required",
  });

export const updateProductSheetCellsSchema = z
  .object({
    cells: z.array(updateProductSheetCellSchema).min(1).max(maxChangedCells),
  })
  .refine(
    (payload) =>
      new Set(payload.cells.map((cell) => cell.vendorPriceId)).size === payload.cells.length,
    {
      message: "Duplicate vendorPriceId is not allowed",
      path: ["cells"],
    },
  );

export type ProductSheetCategory = {
  category: string;
  productCount: number;
  vendorCount: number;
};

export type ProductSheetVendor = {
  vendorName: string;
};

export type ProductSheetPrice = {
  vendorPriceId: string;
  unitPrice: string | number;
  priceUpdatedOn: string | Date | null;
  updatedAt: string | Date | null;
};

export type ProductSheetRow = {
  productId: string;
  productName: string;
  productMaker: string | null;
  spec: string | null;
  qualityFlag: string;
  reviewStatus: ReviewStatus;
  /** 代表出典と出典件数。出典のない商品は null。 */
  sourceSummary: ProductSourceSummary | null;
  lastUpdatedAt: string | Date | null;
  prices: Record<string, ProductSheetPrice>;
};

export type ProductSheetGrid = {
  category: string;
  vendors: ProductSheetVendor[];
  rows: ProductSheetRow[];
  totalCount?: number;
  page?: number;
  pageSize?: number;
};

export const productSheetsSearchSchema = z.object({
  category: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined)),
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined)),
  productName: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v ? v : undefined)),
  vendor: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type ProductSheetsSearchParams = z.infer<typeof productSheetsSearchSchema>;

export type UpdateProductSheetCell = z.infer<typeof updateProductSheetCellSchema>;
export type UpdateProductSheetCellsInput = z.infer<typeof updateProductSheetCellsSchema>;

export class ProductSheetCellsNotFoundError extends Error {
  constructor() {
    super("Product sheet cells were not found in the requested category");
    this.name = "ProductSheetCellsNotFoundError";
  }
}

type CategoryRow = {
  category: string;
  productCount: string | number;
  vendorCount: string | number;
};

type GridRow = {
  productId: string;
  productName: string;
  productMaker: string | null;
  spec: string | null;
  category: string | null;
  qualityFlag: string;
  reviewStatus: string;
  lastUpdatedAt: string | Date | null;
  vendorPriceId: string | null;
  vendorName: string | null;
  unitPrice: string | number | null;
  priceUpdatedOn: string | Date | null;
  updatedAt: string | Date | null;
};

type CurrentVendorPriceRow = {
  vendorPriceId: string;
  productId: string;
  vendorName: string;
  unitPrice: string | number;
  priceUpdatedOn: string | Date | null;
};

function toIsoDate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (dateRegex.test(trimmed)) return trimmed;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}

function normalizePrice(value: string | number): string {
  return Number(value).toFixed(2);
}

export async function listProductSheetCategories(): Promise<ProductSheetCategory[]> {
  const sql = getSql();
  const rows = await sql<CategoryRow[]>`
    SELECT
      pm.category AS "category",
      COUNT(DISTINCT pm.product_id) AS "productCount",
      COUNT(DISTINCT vp.vendor_name) AS "vendorCount"
    FROM product_master pm
    LEFT JOIN vendor_prices vp ON vp.product_id = pm.product_id
    WHERE pm.category IS NOT NULL AND BTRIM(pm.category) <> ''
      AND pm.review_status <> 'MERGED'
    GROUP BY pm.category
    ORDER BY pm.category ASC
  `;

  return rows.map((row) => ({
    category: row.category,
    productCount: Number(row.productCount),
    vendorCount: Number(row.vendorCount),
  }));
}

export async function getProductSheetGrid(category: string): Promise<ProductSheetGrid> {
  const sql = getSql();
  const rows = await sql<GridRow[]>`
    SELECT
      pm.product_id AS "productId",
      pm.product_name AS "productName",
      pm.product_maker AS "productMaker",
      pm.spec AS "spec",
      pm.category AS "category",
      pm.quality_flag AS "qualityFlag",
      pm.review_status AS "reviewStatus",
      pm.last_updated_at AS "lastUpdatedAt",
      vp.vendor_price_id AS "vendorPriceId",
      vp.vendor_name AS "vendorName",
      vp.unit_price AS "unitPrice",
      vp.price_updated_on AS "priceUpdatedOn",
      vp.updated_at AS "updatedAt"
    FROM product_master pm
    LEFT JOIN vendor_prices vp ON vp.product_id = pm.product_id
    WHERE pm.category = ${category}
      AND pm.review_status <> 'MERGED'
    ORDER BY
      pm.product_name ASC,
      pm.spec ASC NULLS LAST,
      pm.product_maker ASC NULLS LAST,
      vp.vendor_name ASC
  `;

  const vendorNames = new Set<string>();
  const rowMap = new Map<string, ProductSheetRow>();

  for (const row of rows) {
    if (!rowMap.has(row.productId)) {
      rowMap.set(row.productId, {
        productId: row.productId,
        productName: row.productName,
        productMaker: row.productMaker,
        spec: row.spec,
        qualityFlag: row.qualityFlag,
        reviewStatus: toReviewStatus(row.reviewStatus),
        sourceSummary: null,
        lastUpdatedAt: row.lastUpdatedAt,
        prices: {},
      });
    }

    if (row.vendorName && row.vendorPriceId && row.unitPrice != null) {
      vendorNames.add(row.vendorName);
      const productRow = rowMap.get(row.productId);
      if (productRow && !productRow.prices[row.vendorName]) {
        productRow.prices[row.vendorName] = {
          vendorPriceId: row.vendorPriceId,
          unitPrice: row.unitPrice,
          priceUpdatedOn: row.priceUpdatedOn,
          updatedAt: row.updatedAt,
        };
      }
    }
  }

  await attachSourceSummaries(rowMap);

  return {
    category,
    vendors: orderSheetVendorNames(vendorNames, Array.from(rowMap.values())).map((vendorName) => ({
      vendorName,
    })),
    rows: Array.from(rowMap.values()),
  };
}

async function attachSourceSummaries(rowMap: Map<string, ProductSheetRow>) {
  const summaries = await getProductSourceSummaries(Array.from(rowMap.keys()));
  for (const [productId, summary] of summaries) {
    const row = rowMap.get(productId);
    if (row) row.sourceSummary = summary;
  }
}

function likePattern(value: string) {
  return `%${value.replace(/([%_\\])/g, "\\$1")}%`;
}

export async function searchProductSheetGrid(
  params: ProductSheetsSearchParams,
): Promise<ProductSheetGrid> {
  const sql = getSql();
  const offset = (params.page - 1) * params.pageSize;
  const category = params.category ?? null;
  const q = params.q ? likePattern(params.q) : null;
  const productName = params.productName ? likePattern(params.productName) : null;
  const vendor = params.vendor ? likePattern(params.vendor) : null;

  const productIds = await sql<{ productId: string }[]>`
    SELECT pm.product_id AS "productId"
    FROM product_master pm
    WHERE pm.review_status <> 'MERGED'
      AND (${category}::text IS NULL OR pm.category = ${category})
      AND (${productName}::text IS NULL OR pm.product_name ILIKE ${productName} ESCAPE '\\')
      AND (
        ${q}::text IS NULL
        OR pm.product_name ILIKE ${q} ESCAPE '\\'
        OR pm.spec ILIKE ${q} ESCAPE '\\'
        OR pm.product_id::text ILIKE ${q} ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM vendor_prices vpq
          WHERE vpq.product_id = pm.product_id
            AND vpq.vendor_name ILIKE ${q} ESCAPE '\\'
        )
      )
      AND (
        ${vendor}::text IS NULL
        OR EXISTS (
          SELECT 1 FROM vendor_prices vpv
          WHERE vpv.product_id = pm.product_id
            AND vpv.vendor_name ILIKE ${vendor} ESCAPE '\\'
        )
      )
    ORDER BY pm.product_name ASC, pm.spec ASC NULLS LAST, pm.product_maker ASC NULLS LAST
    LIMIT ${params.pageSize}
    OFFSET ${offset}
  `;

  const counts = await sql<{ count: string | number }[]>`
    SELECT COUNT(*) AS "count"
    FROM product_master pm
    WHERE pm.review_status <> 'MERGED'
      AND (${category}::text IS NULL OR pm.category = ${category})
      AND (${productName}::text IS NULL OR pm.product_name ILIKE ${productName} ESCAPE '\\')
      AND (
        ${q}::text IS NULL
        OR pm.product_name ILIKE ${q} ESCAPE '\\'
        OR pm.spec ILIKE ${q} ESCAPE '\\'
        OR pm.product_id::text ILIKE ${q} ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM vendor_prices vpq WHERE vpq.product_id = pm.product_id AND vpq.vendor_name ILIKE ${q} ESCAPE '\\')
      )
      AND (${vendor}::text IS NULL OR EXISTS (SELECT 1 FROM vendor_prices vpv WHERE vpv.product_id = pm.product_id AND vpv.vendor_name ILIKE ${vendor} ESCAPE '\\'))
  `;

  const ids = productIds.map((row) => row.productId);
  if (ids.length === 0) {
    return {
      category: params.category ?? "",
      vendors: [],
      rows: [],
      totalCount: Number(counts[0]?.count ?? 0),
      page: params.page,
      pageSize: params.pageSize,
    };
  }

  const rows = await sql<GridRow[]>`
    SELECT
      pm.product_id AS "productId", pm.product_name AS "productName", pm.product_maker AS "productMaker",
      pm.spec AS "spec", pm.category AS "category", pm.quality_flag AS "qualityFlag", pm.review_status AS "reviewStatus", pm.last_updated_at AS "lastUpdatedAt",
      vp.vendor_price_id AS "vendorPriceId", vp.vendor_name AS "vendorName", vp.unit_price AS "unitPrice",
      vp.price_updated_on AS "priceUpdatedOn", vp.updated_at AS "updatedAt"
    FROM product_master pm
    LEFT JOIN vendor_prices vp ON vp.product_id = pm.product_id
    WHERE pm.product_id = ANY(${ids}::uuid[])
    ORDER BY pm.product_name ASC, pm.spec ASC NULLS LAST, pm.product_maker ASC NULLS LAST, vp.vendor_name ASC
  `;

  const vendorNames = new Set<string>();
  const rowMap = new Map<string, ProductSheetRow>();
  for (const row of rows) {
    if (!rowMap.has(row.productId)) {
      rowMap.set(row.productId, {
        productId: row.productId,
        productName: row.productName,
        productMaker: row.productMaker,
        spec: row.spec,
        qualityFlag: row.qualityFlag,
        reviewStatus: toReviewStatus(row.reviewStatus),
        sourceSummary: null,
        lastUpdatedAt: row.lastUpdatedAt,
        prices: {},
      });
    }
    if (row.vendorName && row.vendorPriceId && row.unitPrice != null) {
      vendorNames.add(row.vendorName);
      rowMap.get(row.productId)!.prices[row.vendorName] = {
        vendorPriceId: row.vendorPriceId,
        unitPrice: row.unitPrice,
        priceUpdatedOn: row.priceUpdatedOn,
        updatedAt: row.updatedAt,
      };
    }
  }
  await attachSourceSummaries(rowMap);
  return {
    category: params.category ?? "",
    vendors: orderSheetVendorNames(vendorNames, Array.from(rowMap.values())).map((vendorName) => ({
      vendorName,
    })),
    rows: Array.from(rowMap.values()),
    totalCount: Number(counts[0]?.count ?? 0),
    page: params.page,
    pageSize: params.pageSize,
  };
}

export async function updateProductSheetCells(
  category: string | null,
  payload: UpdateProductSheetCellsInput,
): Promise<{ batchId: string; changedCount: number; grid: ProductSheetGrid }> {
  const sql = getSql();
  const batchId = crypto.randomUUID();
  const vendorPriceIds = payload.cells.map((cell) => cell.vendorPriceId);
  let changedCount = 0;

  await sql.begin(async (tx) => {
    const trx = tx as unknown as typeof sql;
    const currentRows = await trx<CurrentVendorPriceRow[]>`
      SELECT
        vp.vendor_price_id AS "vendorPriceId",
        vp.product_id AS "productId",
        vp.vendor_name AS "vendorName",
        vp.unit_price AS "unitPrice",
        vp.price_updated_on AS "priceUpdatedOn"
      FROM vendor_prices vp
      JOIN product_master pm ON pm.product_id = vp.product_id
      WHERE vp.vendor_price_id = ANY(${vendorPriceIds}::uuid[])
        AND (${category}::text IS NULL OR pm.category = ${category})
      FOR UPDATE OF vp
    `;

    if (currentRows.length !== payload.cells.length) {
      throw new ProductSheetCellsNotFoundError();
    }

    const currentById = new Map(currentRows.map((row) => [row.vendorPriceId, row]));

    for (const cell of payload.cells) {
      const current = currentById.get(cell.vendorPriceId);
      if (!current) throw new ProductSheetCellsNotFoundError();

      const unitPriceChanged =
        cell.unitPrice !== undefined &&
        normalizePrice(current.unitPrice) !== normalizePrice(cell.unitPrice);
      const priceUpdatedOnBefore = toIsoDate(current.priceUpdatedOn);
      const priceUpdatedOnChanged =
        cell.priceUpdatedOn !== undefined && priceUpdatedOnBefore !== cell.priceUpdatedOn;

      if (!unitPriceChanged && !priceUpdatedOnChanged) continue;

      const nextUnitPrice =
        unitPriceChanged && cell.unitPrice !== undefined ? cell.unitPrice : current.unitPrice;
      const nextPriceUpdatedOn =
        priceUpdatedOnChanged && cell.priceUpdatedOn !== undefined
          ? cell.priceUpdatedOn
          : priceUpdatedOnBefore;

      await trx`
        UPDATE vendor_prices
        SET
          unit_price = ${nextUnitPrice},
          price_updated_on = ${nextPriceUpdatedOn},
          updated_at = now()
        WHERE vendor_price_id = ${cell.vendorPriceId}
      `;

      if (unitPriceChanged) {
        changedCount += 1;
        await trx`
          INSERT INTO update_history (
            update_key,
            product_id,
            field_name,
            vendor_name,
            before_value,
            after_value,
            source_type,
            source_id,
            updated_by
          )
          VALUES (
            ${`${batchId}:${cell.vendorPriceId}:unit_price`},
            ${current.productId},
            'vendor_price',
            ${current.vendorName},
            ${String(current.unitPrice)},
            ${String(nextUnitPrice)},
            'MANUAL_GRID',
            ${batchId},
            'unknown'
          )
        `;
      }

      if (priceUpdatedOnChanged) {
        changedCount += 1;
        await trx`
          INSERT INTO update_history (
            update_key,
            product_id,
            field_name,
            vendor_name,
            before_value,
            after_value,
            source_type,
            source_id,
            updated_by
          )
          VALUES (
            ${`${batchId}:${cell.vendorPriceId}:price_updated_on`},
            ${current.productId},
            'price_updated_on',
            ${current.vendorName},
            ${priceUpdatedOnBefore},
            ${nextPriceUpdatedOn},
            'MANUAL_GRID',
            ${batchId},
            'unknown'
          )
        `;
      }
    }
  });

  return {
    batchId,
    changedCount,
    grid: await searchProductSheetGrid({
      category: category ?? undefined,
      q: undefined,
      productName: undefined,
      vendor: undefined,
      page: 1,
      pageSize: 50,
    }),
  };
}
