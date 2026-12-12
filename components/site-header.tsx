import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="border-b border-e2e-neutral-800">
      <div className="mx-auto flex h-e2e-8 w-full max-w-312 items-center justify-between px-e2e-3 md:px-e2e-6">
        <Link
          href="/"
          className="type-h4 text-e2e-off-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-e2e-green"
        >
          Mushroom &amp; Co.
        </Link>
        <p className="type-caption text-e2e-neutral-500">support chat</p>
      </div>
    </header>
  );
}
