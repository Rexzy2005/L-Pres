"use client";

import { ArrowUpRight, Menu, Store, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { LpresBrand } from "../brand/lpres-brand";
import "./public-site.css";

const links = [
  ["Features", "/#features"],
  ["Who it’s for", "/#who-it-is-for"],
  ["Marketplace", "/marketplace"],
  ["About", "/about"],
];

export function PublicHeader({ currentPage = "home", overPhoto = false }: {
  currentPage?: "home" | "marketplace" | "about" | "support";
  overPhoto?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    function dismissOutside(event: Event) {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    }

    const desktop = window.matchMedia("(min-width: 68rem)");
    const close = () => setOpen(false);
    desktop.addEventListener("change", close);
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      desktop.removeEventListener("change", close);
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const closeMenu = () => setOpen(false);
  const primaryLinks = (inMenu = false) => links.map(([label, href]) => (
    <Link key={href} href={href} prefetch={false} onClick={closeMenu}
      aria-current={href === "/" + currentPage ? "page" : undefined}>
      {inMenu && href === "/marketplace" ? "Browse marketplace" : label}
    </Link>
  ));

  return (
    <header className="landing-header" data-photo={overPhoto}>
      <nav ref={nav} className="site-wrap" aria-label="Main navigation">
        <div className="landing-header__bar">
          <Link className="landing-header__brand" href="/" aria-label="L-PRES ILMS home" onClick={closeMenu}>
            <LpresBrand />
          </Link>
          <div className="landing-header__links">{primaryLinks()}</div>
          <Link
            href="/marketplace"
            className="landing-header__market"
            prefetch={false}
            aria-label="Marketplace"
            title="Marketplace"
            aria-current={currentPage === "marketplace" ? "page" : undefined}
            onClick={closeMenu}
          >
            <Store size={20} aria-hidden="true" /> <span>Marketplace</span>
          </Link>
          <Link className="landing-header__signin" href="/login" onClick={closeMenu}>
            Sign in <ArrowUpRight aria-hidden="true" size={17} />
          </Link>
          <button
            ref={toggle}
            type="button"
            className="landing-header__toggle"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen(value => !value)}
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>
        <div id={menuId} className="landing-header__panel" hidden={!open}>
          {primaryLinks(true)}
          <Link href="/register" onClick={closeMenu}>Create a farmer account</Link>
          <Link href="/support" onClick={closeMenu}>Account support</Link>
        </div>
      </nav>
    </header>
  );
}
