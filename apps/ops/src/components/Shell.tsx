import Link from "next/link";
import type { Session } from "@/lib/supabase";
import { canManageTeam, ROLE_LABELS } from "@takemore/core";
import ConnectionBanner from "./ConnectionBanner";
import GlobalSearch from "./GlobalSearch";
import NavLink from "./NavLink";
import NewItemButton from "./NewItemButton";
import NewButton from "./NewButton";
import NewOrderButton from "./NewOrderButton";
import SignOutButton from "./SignOutButton";

/**
 * The app frame.
 *
 * Bottom navigation on a phone and a left rail on a desk, because the primary
 * device here is a phone held one-handed in a warehouse — a top nav puts every
 * destination at the far end of a thumb's reach.
 *
 * Navigation is role-aware, but only as a courtesy: RLS refuses the underlying
 * data regardless, so hiding a link is about not offering someone a door that
 * opens onto an error.
 */

type NavItem = { href: string; label: string; icon: string; badge?: number };

/**
 * The people, and what the people did — one destination.
 *
 * Team and Activity were two entries for one question. An owner asking who
 * dropped a price read a timeline on one page and a roster on the other; see
 * the header on app/(app)/team/page.tsx. The badge stays on this entry because
 * it is the only notification in the app and it still means the same thing:
 * somebody is standing at the door.
 */
const TEAM: NavItem = {
  href: "/team",
  label: "Team",
  icon: "solar:users-group-rounded-linear",
};

/**
 * The till, past and in progress.
 *
 * Kept out of navFor() for the same reason WEBSITE is: that list is also the
 * phone's bottom bar, and it is full. It sits in the desk rail, in the phone's
 * header next to the globe, and — the way it is actually reached — behind New,
 * which asks whether you are starting a sale or booking in a machine.
 */
const PURCHASES: NavItem = {
  href: "/purchases",
  label: "Purchases",
  icon: "solar:box-linear",
};

const ORDERS: NavItem = {
  href: "/orders",
  label: "Orders",
  icon: "solar:cart-large-2-linear",
};

/**
 * Today, Board and Money were three entries for one job.
 *
 * A manager opened Today for the counts, Money for the margin and Board to see
 * where a machine was, and had to hold all three in their head to answer any
 * question worth asking. Dashboard is all of it, filtered by category and
 * period — see the header on app/(app)/page.tsx.
 *
 * The board itself still exists at /board, because moving a machine between
 * stages is a real thing somebody does with a phone in one hand and it is not a
 * chart. It is reached from the stage strip at the bottom of the Dashboard
 * rather than from here: it is somewhere you go to DO something, not somewhere
 * you check. /money is gone entirely — the dashboard supersedes it, and the
 * per-machine numbers live on the machine's own page where the edit is.
 */
const navFor = (
  role: Session["role"],
  pendingCount: number,
  queuedCount: number
): NavItem[] => [
  { href: "/", label: "Dashboard", icon: "solar:chart-square-linear" },
  { href: "/items", label: "Stock", icon: "solar:box-linear" },
  { href: "/leads", label: "Clients", icon: "solar:users-group-two-rounded-linear" },
  {
    href: "/outreach",
    label: "Outreach",
    icon: "solar:magic-stick-3-linear",
    // Suggestions the matcher found and nobody has acted on. Unlike the access
    // badge this is not somebody standing still — but a machine somebody has
    // been waiting months for goes stale in days, so it earns the interruption.
    badge: queuedCount,
  },
  // Only the owner gets it in the bottom bar, because only the owner can be
  // interrupted by it. Everyone else reaches the same page from the desk rail
  // below — where Activity has always lived, and for the same reason: it is
  // something you go looking for when a question has come up, not something
  // you tap while carrying a fryer.
  ...(canManageTeam(role) ? [{ ...TEAM, badge: pendingCount }] : []),
];

/**
 * The storefront, seen from inside the tool that fills it.
 *
 * Deliberately not in the list above, because that list is also the phone's
 * bottom bar and it is already full — a ninth destination there would shrink
 * every other target under a thumb that has learnt where they are. On a desk
 * it sits with the rest of the rail, where there is room; on a phone it is the
 * globe in the header. Both go to the same in-app page rather than off to the
 * live site, so checking the website never costs you your place in the app.
 */
const WEBSITE: NavItem = {
  href: "/website",
  label: "Website",
  icon: "solar:global-linear",
};

const mobileHeaderLink = "flex size-11 shrink-0 items-center justify-center rounded-xl transition-colors";

/** A count that only exists when it is worth interrupting someone for. */
function Badge({ count, className = "" }: { count?: number; className?: string }) {
  if (!count) return null;
  return (
    <span
      aria-label={`${count} waiting`}
      className={`min-w-[18px] h-[18px] px-1 rounded-full bg-accent text-background text-[10px]
                  font-medium leading-[18px] text-center tabular-nums ${className}`}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}

export default function Shell({
  staff,
  pendingCount = 0,
  queuedCount = 0,
  purchasesAllowed = false,
  children,
}: {
  staff: Session;
  /** Access requests waiting on the owner. Zero for everyone else. */
  pendingCount?: number;
  /** Stock matches waiting for somebody to send or dismiss. */
  queuedCount?: number;
  purchasesAllowed?: boolean;
  children: React.ReactNode;
}) {
  const nav = navFor(staff.role, pendingCount, queuedCount);
  // The rail has room for what the bottom bar cannot hold. Team appears here
  // for everyone who did not already get it above — the log on it is readable
  // by any staff member, and always has been.
  const rail = [...nav, ORDERS, ...(purchasesAllowed ? [PURCHASES] : []), ...(canManageTeam(staff.role) ? [] : [TEAM]), WEBSITE];

  return (
    <div className="ops-viewport flex flex-col desktop:flex-row">
      {/* Desktop rail.

          Pinned: the rail is one viewport tall and sticks to the top, so a long
          Stock list scrolls past it rather than dragging it off the screen.
          `self-start` is what makes that work at all — the row would otherwise
          stretch the rail to the full height of the page, and a sticky box as
          tall as the thing it scrolls inside has nowhere to stick to.

          The z-index is not decoration. Sticky positioning opens a stacking
          context, which traps the search overlay rendered inside this rail at
          whatever level the rail sits on; below 40 and the connection banner in
          <main> would paint over an open search box. Sitting at 50 keeps the
          overlay on top, while a dialog opened from a page — same level, later
          in the document — still covers the rail as a modal should. */}
      <aside
        className="hidden desktop:flex w-56 lg:w-64 shrink-0 flex-col border-r border-border bg-card/40
                   sticky top-[var(--ops-safe-top)] z-50 self-start h-[calc(100dvh-var(--ops-safe-top)-var(--ops-safe-bottom))]"
      >
        <div className="px-5 py-6">
          <div className="flex items-center space-x-3 mb-1">
            <div className="w-5 h-1 rounded-full bg-accent" />
            <span className="text-accent uppercase text-[11px] tracking-wider">
              Take More
            </span>
          </div>
          <p className="text-sm font-medium tracking-tight">Operations</p>
        </div>

        {/* On a desk the search is a persistent affordance rather than a
            keyboard shortcut somebody has to know about. ⌘K works either way. */}
        <div className="px-3 pb-3 flex justify-start">
          <GlobalSearch />
        </div>

        {/* Now that the rail is capped at a viewport, the destinations are the
            part that gives when there is not enough room — a short laptop window
            scrolls the list rather than pushing New item and the account block
            off the bottom. `min-h-0` is the flexbox tax for letting it. */}
        <nav className="flex-1 min-h-0 overflow-y-auto px-3 space-y-1">
          {rail.map((item) => (
            <NavLink
              key={item.href}
              href={item.href}
              className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-colors"
              idle="font-light text-white/70 hover:text-white hover:bg-white/5"
              // The icon is not coloured separately: iconify draws in
              // currentColor, so the label and the glyph turn together.
              active="font-normal text-accent bg-accent/10 hover:bg-accent/15"
            >
              <iconify-icon icon={item.icon} width="18" height="18" noobserver="" />
              {item.label}
              <Badge count={item.badge} className="ml-auto" />
            </NavLink>
          ))}
        </nav>

        <div className="px-3 pb-4">
          {/* New order takes the accent and New item drops to an outline. Both
              are daily actions, but only one of them is the moment money
              arrives, and the eye should land on it first. */}
          <NewOrderButton
            formClassName="mb-2"
            className="w-full flex items-center justify-center gap-2 bg-accent text-background rounded-xl
                       px-4 py-3 text-sm font-medium hover:opacity-90 transition-opacity"
          >
            <iconify-icon icon="solar:cart-large-2-linear" width="18" height="18" noobserver="" />
            New order
          </NewOrderButton>

          <NewItemButton
            formClassName="mb-4"
            className="w-full flex items-center justify-center gap-2 border border-border text-white/85
                       rounded-xl px-4 py-3 text-sm font-medium hover:border-white/25 hover:text-white
                       transition-colors"
          >
            <iconify-icon icon="solar:add-circle-linear" width="18" height="18" noobserver="" />
            New item
          </NewItemButton>

          <div className="border-t border-white/5 pt-4 px-2">
            {/* The name is the way in to your own account — the convention
                everywhere else, and it costs no room in a nav that has none. */}
            <Link href="/account" className="block mb-2 group">
              <p className="text-sm font-light truncate text-white/90 group-hover:text-white transition-colors">
                {staff.fullName}
              </p>
              <p className="text-[11px] text-muted">{ROLE_LABELS[staff.role]}</p>
            </Link>
            <SignOutButton />
          </div>
        </div>
      </aside>

      {/* Mobile header */}
      <header className="desktop:hidden flex flex-wrap items-center justify-between px-2 py-2 border-b border-border">
        <div className="flex shrink-0 items-center gap-2 pl-1">
          <div className="hidden sm:block w-4 h-1 rounded-full bg-accent" />
          <span className="text-sm font-medium tracking-tight">Ops</span>
        </div>
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end sm:gap-2">
          <GlobalSearch />
          <NavLink
            href={ORDERS.href}
            ariaLabel="Orders"
            className={mobileHeaderLink}
            idle="text-muted active:text-accent"
            active="text-accent"
          >
            <iconify-icon icon={ORDERS.icon} width="18" height="18" noobserver="" />
          </NavLink>
          {purchasesAllowed && (
            <NavLink
              href={PURCHASES.href}
              ariaLabel="Purchases"
              className={mobileHeaderLink}
              idle="text-muted active:text-accent"
              active="text-accent"
            >
              <iconify-icon icon={PURCHASES.icon} width="18" height="18" noobserver="" />
            </NavLink>
          )}
          <NavLink
            href={WEBSITE.href}
            ariaLabel="View the website"
            className={mobileHeaderLink}
            idle="text-muted active:text-accent"
            active="text-accent"
          >
            <iconify-icon icon={WEBSITE.icon} width="18" height="18" noobserver="" />
          </NavLink>
          <Link
            href="/account"
            aria-label="Account"
            title="Account"
            className={`${mobileHeaderLink} text-muted hover:text-white`}
          >
            <iconify-icon icon="solar:user-linear" width="18" height="18" noobserver="" />
          </Link>
          <SignOutButton compact className="min-h-11 min-w-11 shrink-0 whitespace-nowrap" />
        </div>
      </header>

      <main className="flex-1 min-w-0">
        <ConnectionBanner />
        <div className="p-4 pb-[calc(5rem+var(--ops-safe-bottom))] desktop:p-6">{children}</div>
      </main>

      {/* Mobile bottom nav */}
      <nav
        aria-label="Main navigation"
        className="desktop:hidden fixed bottom-0 inset-x-0 z-30 border-t border-border bg-background
                   flex items-stretch pb-[var(--ops-safe-bottom)]
                   pl-[var(--ops-safe-left)] pr-[var(--ops-safe-right)]"
      >
        {nav.map((item) => (
          <NavLink
            key={item.href}
            href={item.href}
            className="relative flex-1 min-w-0 min-h-12 flex flex-col items-center justify-center gap-1 py-2 text-[10px] transition-colors"
            idle="font-light text-white/70 active:text-accent"
            // No wash down here: the bar is five slots wide on a phone and a
            // tinted block reads as a pressed button rather than a location.
            // Colour and weight carry it.
            active="font-medium text-accent"
          >
            <iconify-icon icon={item.icon} width="20" height="20" noobserver="" />
            {item.label}
            {/* Pinned to the icon rather than laid out in the row: the bottom
                nav divides the width evenly, so an inline badge would shift
                every other destination under the thumb that already knows
                where they are. */}
            <Badge count={item.badge} className="absolute top-1.5 right-[calc(50%-16px)]" />
          </NavLink>
        ))}
        {/* One slot, two things you can start. It asks rather than assuming —
            see NewButton. */}
        <NewButton className="flex-1 min-w-0 min-h-12 flex flex-col items-center justify-center gap-1 py-2 text-[10px] font-medium text-accent" />
      </nav>
    </div>
  );
}
