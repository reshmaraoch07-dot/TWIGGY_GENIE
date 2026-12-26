"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { getMenu } from "@/server/catalog";
import { api, rupees, type Cart } from "./api";
import { Food, Rating, VegMark } from "./food";
import { Icon } from "./icons";

type Menu = Awaited<ReturnType<typeof getMenu>>;
type Dish = Menu["dishes"][number];
type Props = { id: string; safety: string; cart: Cart; disabled: boolean; error: string; onQuantity: (dishId: string, quantity: number) => void; onBack: () => void };

const SORTS: Record<string, (a: Dish, b: Dish) => number> = {
  "Best rated": (a, b) => b.rating - a.rating, "Price, low to high": (a, b) => a.price - b.price, "Fastest": (a, b) => a.eta_minutes - b.eta_minutes,
};
const describe = (d: Dish) => [
  d.spice_level >= 3 ? "Spicy" : d.spice_level <= 1 ? "Mild" : "Medium spicy", d.jain_friendly && "Jain friendly",
  d.allergens === null ? "allergens unknown" : d.allergens.length > 0 && `contains ${d.allergens.map((a) => a.replace("_", " ")).join(", ")}`,
].filter(Boolean).join(", ");

/** One restaurant's menu. Dishes that break the customer's diet or allergies are listed apart, with the reason. */
export function RestaurantScreen({ id, safety, cart, disabled, error, onQuantity, onBack }: Props) {
  const [menu, setMenu] = useState<Menu>();
  const [problem, setProblem] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("Best rated");
  const [groupCode, setGroupCode] = useState("");
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let current = true;
    api<Menu>(`/api/restaurants/${encodeURIComponent(id)}/menu`).then((m) => { if (current) setMenu(m); }, (e: Error) => { if (current) setProblem(e.message); });
    return () => { current = false; };
  }, [id]);

  const back = <button className="round" aria-label="Back to all restaurants" onClick={onBack}><Icon name="back" /></button>;
  if (!menu) return <div className="restaurant">{back}{problem ? <p className="error" role="alert">{problem}</p> : <p className="muted" role="status">Loading the menu…</p>}</div>;

  const { restaurant: r, dishes } = menu;
  const can = dishes.filter((d) => d.can_order);
  const blocked = dishes.filter((d) => !d.can_order);
  const shown = can.filter((d) => d.name.toLowerCase().includes(search.trim().toLowerCase())).sort(SORTS[sort]);
  const inCart = new Map(cart.items.map((i) => [i.dish_id, i.quantity]));
  const groupUrl = groupCode && typeof window !== "undefined" ? `${window.location.origin}/group/${groupCode}` : "";

  const startGroup = async () => {
    setGroupBusy(true);
    setGroupError("");
    try {
      const created = await api<{ code: string }>("/api/group", "POST", { restaurant_id: r.id });
      setGroupCode(created.code);
    } catch (e) {
      setGroupError((e as Error).message);
    } finally {
      setGroupBusy(false);
    }
  };

  const copyLink = async () => {
    if (!groupUrl) return;
    await navigator.clipboard?.writeText(groupUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareLink = async () => {
    if (!groupUrl) return;
    if (navigator.share) {
      await navigator.share({ title: `Group order from ${r.name}`, url: groupUrl }).catch(() => {});
    } else {
      await copyLink();
    }
  };

  return (
    <div className="restaurant">
      <header>
        {back}
        <div>
          <h1>{r.name}</h1>
          <p className="muted">{r.cuisine}. Open {r.open_hours}</p>
        </div>
        <Rating value={r.rating} />
      </header>
      {!r.is_open && <p className="notice">{r.name} is closed now and can&apos;t take orders.</p>}
      <div className="group-banner">
        {!groupCode ? (
          <button type="button" className="secondary" disabled={!r.is_open || groupBusy} onClick={startGroup}>
            {groupBusy ? "Starting group order…" : "Start a group order"}
          </button>
        ) : (
          <div className="group-share">
            <p><strong>Group order link ready.</strong> Share it with friends so they can add dishes.</p>
            <div className="group-share-actions">
              <input type="text" readOnly value={groupUrl} aria-label="Group order link" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="secondary" onClick={copyLink}>{copied ? "Copied" : "Copy"}</button>
              <button type="button" className="secondary" onClick={shareLink}>Share</button>
              <Link href={`/group/${groupCode}`} className="primary">Open group</Link>
            </div>
          </div>
        )}
        {groupError && <p className="error" role="alert">{groupError}</p>}
      </div>
      <div className="filters">
        <label className="filter"><span className="sr-only">Search this menu</span><input type="search" value={search} placeholder="Search this menu" onChange={(e) => setSearch(e.target.value)} /></label>
        <label className="filter">Sort by <select value={sort} onChange={(e) => setSort(e.target.value)}>{Object.keys(SORTS).map((s) => <option key={s}>{s}</option>)}</select></label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <h2>{shown.length} {shown.length === 1 ? "dish" : "dishes"} for you</h2>
      <ul className="menu-list">{shown.map((d) => {
        const quantity = inCart.get(d.id) ?? 0;
        return (
          <li key={d.id}>
            <div className="dish-words">
              <h3><VegMark type={d.veg_type} />{d.name}</h3>
              <p className="num"><strong>{rupees(d.price)}</strong></p>
              <p className="dish-facts"><Rating value={d.rating} /><span className="num">{d.eta_minutes} min</span></p>
              <p className="muted">{describe(d)}</p>
            </div>
            <div className="dish-photo">
              <Food dish={d.name} lazy />
              {quantity > 0 ? (
                <span className="stepper">
                  <button disabled={disabled} aria-label={quantity === 1 ? `Remove ${d.name}` : `One less ${d.name}`} onClick={() => onQuantity(d.id, quantity - 1)}><Icon name="minus" /></button>
                  <span className="num" aria-label={`${quantity} in cart`}>{quantity}</span>
                  <button disabled={disabled} aria-label={`One more ${d.name}`} onClick={() => onQuantity(d.id, quantity + 1)}><Icon name="plus" /></button>
                </span>
              ) : <button className="add" disabled={disabled || !r.is_open} onClick={() => onQuantity(d.id, 1)}>Add<span className="sr-only"> {d.name}</span></button>}
            </div>
          </li>);
      })}</ul>
      {shown.length === 0 && <p>Nothing on this menu matches. {can.length === 0 && `Your profile says: ${safety}.`}</p>}
      {blocked.length > 0 && (
        <details className="blocked"><summary>{blocked.length} {blocked.length === 1 ? "dish doesn't" : "dishes don't"} suit your profile</summary>
          <ul>{blocked.map((d) => <li key={d.id}><span><VegMark type={d.veg_type} />{d.name}</span><span className="muted">{d.blocked_reason}</span></li>)}</ul></details>
      )}
    </div>
  );
}
