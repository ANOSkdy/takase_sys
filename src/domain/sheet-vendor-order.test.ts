import { describe, expect, it } from "vitest";
import { orderSheetVendorNames } from "./sheet-vendor-order";

const dated = { priceUpdatedOn: "2026-01-01" };
const undated = { priceUpdatedOn: null };

describe("orderSheetVendorNames", () => {
  it("puts 山田機械 at the left even when it has the fewest dated rows", () => {
    const rows = [
      { prices: { トーナカ: dated, 渡辺パイプ: dated } },
      { prices: { トーナカ: dated, 渡辺パイプ: dated, 山田機械: undated } },
      { prices: { トーナカ: dated } },
    ];
    expect(orderSheetVendorNames(["渡辺パイプ", "トーナカ", "山田機械"], rows)).toEqual([
      "山田機械",
      "トーナカ",
      "渡辺パイプ",
    ]);
  });

  it("moves the vendor with fewer dated rows to the right", () => {
    const rows = [
      { prices: { 山田機械: dated, トーナカ: dated, 渡辺パイプ: dated } },
      { prices: { 山田機械: dated, 渡辺パイプ: dated } },
      { prices: { 渡辺パイプ: dated, トーナカ: undated } },
    ];
    expect(orderSheetVendorNames(["トーナカ", "山田機械", "渡辺パイプ"], rows)).toEqual([
      "山田機械",
      "渡辺パイプ",
      "トーナカ",
    ]);
  });

  it("matches 山田機械 inside a longer company name", () => {
    const rows = [{ prices: { トーナカ: dated } }];
    expect(orderSheetVendorNames(["トーナカ", "株式会社山田機械"], rows)).toEqual([
      "株式会社山田機械",
      "トーナカ",
    ]);
  });

  it("falls back to name order when dated row counts tie", () => {
    expect(orderSheetVendorNames(["渡辺パイプ", "トーナカ"], [])).toEqual([
      "トーナカ",
      "渡辺パイプ",
    ]);
  });
});
