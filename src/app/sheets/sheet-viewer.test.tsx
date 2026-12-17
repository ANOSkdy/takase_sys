import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import ProductSheetViewer from "./sheet-viewer";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

it("仕切り表の操作を見出しにまとめ、検索条件を閉じても入力を保持する", () => {
  // jsdom does not implement scrolling to the selected sheet tab.
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const category = "ガス部材白";
  const vendors = [{ vendorName: "業者A" }, { vendorName: "業者B" }];
  render(
    <ProductSheetViewer
      categories={[{ category, productCount: 2, vendorCount: 2 }]}
      grid={{ category, totalCount: 2, vendors, rows: [] }}
    />,
  );

  const header = within(screen.getByRole("banner"));
  const toggle = header.getByRole("button", { name: "検索・表示条件" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("searchbox")).toBeNull();
  fireEvent.click(header.getByRole("button", { name: "表示業者" }));
  fireEvent.click(header.getByRole("checkbox", { name: "業者B" }));
  expect(header.getByText("2 商品 / 1 業者を表示中")).toBeVisible();
  expect(header.getByRole("combobox", { name: "業者へ移動" })).toBeVisible();

  fireEvent.click(toggle);
  expect(header.queryByRole("checkbox")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "継手" } });
  fireEvent.click(toggle);
  expect(screen.queryByRole("searchbox")).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByRole("searchbox")).toHaveValue("継手");
  fireEvent.click(header.getByRole("button", { name: "商品追加" }));
  expect(screen.getByRole("dialog", { name: "商品追加" })).toBeVisible();
});
