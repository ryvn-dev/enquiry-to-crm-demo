"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

function links(pathname: string) {
  // Stay in the scenario the reviewer is working in.
  const freight = pathname.startsWith("/freight");
  const records = pathname.startsWith("/records") || pathname.startsWith("/freight/records");
  return [
    { href: freight ? "/freight" : "/", label: "Inbox", current: !records },
    { href: freight ? "/freight/records" : "/records", label: "Records", current: records },
  ];
}

export function Nav() {
  const pathname = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {links(pathname).map((l) => (
        <Link key={l.href} href={l.href} className="nav-link" aria-current={l.current ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </nav>
  );
}
