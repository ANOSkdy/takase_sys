/**
 * 仕切り表の業者列の並び順。
 *
 * - 山田機械は常に左端に置く（業者名に「山田機械」を含むもの）。
 * - 残りの業者は、最終更新日が入っている行数の多い順に左から並べる。
 *   行数が少ない業者ほど右端に寄る。
 * - 行数が同じなら業者名の五十音順。
 */
export const PINNED_LEFT_VENDOR_KEYWORDS = ["山田機械"] as const;

type PriceLike = { priceUpdatedOn: string | Date | null };
type RowLike = { prices: Readonly<Record<string, PriceLike | undefined>> };

function pinnedRank(vendorName: string) {
  const index = PINNED_LEFT_VENDOR_KEYWORDS.findIndex((keyword) => vendorName.includes(keyword));
  return index === -1 ? PINNED_LEFT_VENDOR_KEYWORDS.length : index;
}

export function countRowsWithUpdatedDate(vendorName: string, rows: readonly RowLike[]) {
  let count = 0;
  for (const row of rows) {
    if (row.prices[vendorName]?.priceUpdatedOn != null) count += 1;
  }
  return count;
}

export function orderSheetVendorNames(
  vendorNames: Iterable<string>,
  rows: readonly RowLike[],
): string[] {
  const entries = Array.from(new Set(vendorNames), (vendorName) => ({
    vendorName,
    pinned: pinnedRank(vendorName),
    datedRows: countRowsWithUpdatedDate(vendorName, rows),
  }));

  entries.sort(
    (a, b) =>
      a.pinned - b.pinned ||
      b.datedRows - a.datedRows ||
      a.vendorName.localeCompare(b.vendorName, "ja"),
  );

  return entries.map((entry) => entry.vendorName);
}
