"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { appNavigationItems } from "./navigation";
import styles from "./app-shell.module.css";

function isActivePath(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * 左サイドバーを持たず、ナビゲーションはヘッダーに横並びで置く。
 * 仕切り表のグリッドが画面幅いっぱいを使えるようにするため。
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>
          タカセシステム
        </Link>
        <nav className={styles.nav} aria-label="アプリケーション">
          {appNavigationItems.map((item) => {
            const active = isActivePath(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={styles.navLink}
                data-active={active}
                aria-current={active ? "page" : undefined}
                title={item.description}
              >
                <span className={styles.navIcon} aria-hidden>
                  {item.icon}
                </span>
                <span>{item.title}</span>
              </Link>
            );
          })}
        </nav>
      </header>
      <main className={styles.content}>{children}</main>
    </div>
  );
}
