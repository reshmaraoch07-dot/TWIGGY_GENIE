"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ALLERGENS, DIETS, type Allergen, type Diet } from "@/server/domain";
import { api, errorCode, rupees } from "./api";
import { Food, Rating, VegMark } from "./food";
import { Icon } from "./icons";

const DIET_LABELS: Record<Diet, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian" };
const ALLERGEN_LABELS: Record<Allergen, string> = {
  peanut: "Peanut", tree_nut: "Tree nuts", dairy: "Dairy", gluten: "Gluten", soy: "Soy", egg: "Egg", shellfish: "Shellfish",
};

export type GroupView = {
  code: string;
  status: "open" | "closed" | "expired";
  expires_at: string;
  host_first_name: string;
  is_host: boolean;
  restaurant: { id: string; name: string; cuisine: string; is_open: boolean; open_hours: string };
  me: { id: string; name: string } | null;
  members: { id: string; name: string; items: { dish_id: string; name: string; unit_price: number; quantity: number; line_total: number }[] }[];
  total: number;
  menu: {
    id: string; name: string; price: number; veg_type: "veg" | "egg" | "nonveg";
    jain_friendly: boolean; spice_level: number; rating: number; prep_minutes: number;
  }[];
};

export function GroupOrder({ initial }: { initial: GroupView }) {
  const [group, setGroup] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const swapDialog = useRef<HTMLDialogElement>(null);

  const refresh = useCallback(async () => {
    if (document.hidden) return;
    try {
      setGroup(await api<GroupView>(`/api/group/${group.code}`));
    } catch {
      // Keep current state if a poll fails transiently.
    }
  }, [group.code]);

  useEffect(() => {
    if (group.status !== "open") return;
    const timer = setInterval(refresh, 5000);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [group.status, refresh]);

  const join = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const updated = await api<GroupView>(`/api/group/${group.code}/join`, "POST", {
        name: form.get("name"),
        diet: form.get("diet"),
        allergens: form.getAll("allergens"),
      });
      setGroup(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setQty = async (dish_id: string, quantity: number) => {
    setBusy(true);
    setError("");
    try {
      setGroup(await api<GroupView>(`/api/group/${group.code}/items`, "POST", { dish_id, quantity }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const removeMemberDish = async (member_id: string, dish_id: string) => {
    setBusy(true);
    setError("");
    try {
      setGroup(await api<GroupView>(`/api/group/${group.code}/items`, "DELETE", { member_id, dish_id }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const finish = async (replace_cart = false) => {
    swapDialog.current?.close();
    setBusy(true);
    setError("");
    try {
      await api(`/api/group/${group.code}/finish`, "POST", { replace_cart });
      window.location.assign("/?showBill=1");
    } catch (e) {
      if (errorCode(e) === "DIFFERENT_RESTAURANT") {
        swapDialog.current?.showModal();
        setBusy(false);
        return;
      }
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/group/${group.code}` : `/group/${group.code}`;
  const copyLink = async () => {
    await navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const shareLink = async () => {
    if (navigator.share) await navigator.share({ title: `Group order from ${group.restaurant.name}`, url: shareUrl }).catch(() => {});
    else await copyLink();
  };

  const myItems = new Map(group.members.find((m) => m.id === group.me?.id)?.items.map((i) => [i.dish_id, i.quantity]) ?? []);
  const hasAnyItems = group.members.some((m) => m.items.length > 0);

  return (
    <main className="panel sheet group-page">
      <header className="group-header">
        <div>
          <Link href="/" className="brand">Twiggy Genie</Link>
          <h1>Group order from {group.restaurant.name}</h1>
          <p className="muted">Hosted by {group.host_first_name}. This order also follows {group.host_first_name}&apos;s food rules.</p>
        </div>
      </header>

      {group.status === "closed" && (
        <div className="notice" role="status">
          <p><strong>This group order is closed.</strong> {group.host_first_name} has already moved the items to their cart.</p>
          <p><Link href="/" className="link">Go to Twiggy Genie</Link></p>
        </div>
      )}
      {group.status === "expired" && (
        <div className="notice" role="status">
          <p><strong>This group order link has expired.</strong> Ask {group.host_first_name} to start a new group order.</p>
          <p><Link href="/" className="link">Go to Twiggy Genie</Link></p>
        </div>
      )}

      {group.is_host && group.status === "open" && (
        <section className="group-share" aria-label="Share group link">
          <p>Share this link with friends. Updates appear every 5 seconds.</p>
          <p>Add your own dishes from <Link href={`/?restaurant=${group.restaurant.id}`}>the restaurant&apos;s menu</Link>. They&apos;ll join the same order.</p>
          <div className="group-share-actions">
            <input type="text" readOnly value={shareUrl} aria-label="Group order link" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="secondary" onClick={copyLink}>{copied ? "Copied" : "Copy"}</button>
            <button type="button" className="secondary" onClick={shareLink}>Share</button>
          </div>
        </section>
      )}

      {error && <p className="error" role="alert">{error}</p>}

      {!group.is_host && !group.me && group.status === "open" && (
        <form onSubmit={join} className="form">
          <h2>Join and pick your food</h2>
          <label>Your name<input name="name" maxLength={50} required /></label>
          <fieldset><legend>Your diet</legend><div className="chips">
            {(Object.keys(DIET_LABELS) as Diet[]).map((d) => (
              <label key={d} className="chip"><input type="radio" name="diet" value={d} required />{DIET_LABELS[d]}</label>))}
          </div></fieldset>
          <fieldset><legend>Your allergies</legend><div className="chips">
            {ALLERGENS.map((a) => (
              <label key={a} className="chip"><input type="checkbox" name="allergens" value={a} />{ALLERGEN_LABELS[a]}</label>))}
          </div></fieldset>
          <button type="submit" className="primary" disabled={busy}>{busy ? "Joining…" : "See dishes for me"}</button>
        </form>
      )}

      {!group.is_host && group.me && group.status === "open" && (
        <section aria-labelledby="group-menu-title">
          <h2 id="group-menu-title">Dishes you can add, {group.me.name}</h2>
          <p className="muted">Showing only dishes that fit both your rules and {group.host_first_name}&apos;s food rules.</p>
          {group.menu.length === 0 ? (
            <p className="notice">No dishes on this menu match both your food rules and {group.host_first_name}&apos;s rules.</p>
          ) : (
            <ul className="menu-list">{group.menu.map((d) => {
              const quantity = myItems.get(d.id) ?? 0;
              return (
                <li key={d.id}>
                  <div className="dish-words">
                    <h3><VegMark type={d.veg_type} />{d.name}</h3>
                    <p className="num"><strong>{rupees(d.price)}</strong></p>
                    <p className="dish-facts"><Rating value={d.rating} /><span className="num">{d.prep_minutes} min</span></p>
                  </div>
                  <div className="dish-photo">
                    <Food dish={d.name} lazy />
                    {quantity > 0 ? (
                      <span className="stepper">
                        <button type="button" disabled={busy} aria-label={quantity === 1 ? `Remove ${d.name}` : `One less ${d.name}`} onClick={() => setQty(d.id, quantity - 1)}><Icon name="minus" /></button>
                        <span className="num" aria-label={`${quantity} in group order`}>{quantity}</span>
                        <button type="button" disabled={busy || quantity >= 10} aria-label={`One more ${d.name}`} onClick={() => setQty(d.id, quantity + 1)}><Icon name="plus" /></button>
                      </span>
                    ) : (
                      <button type="button" className="add" disabled={busy} onClick={() => setQty(d.id, 1)}>Add<span className="sr-only"> {d.name}</span></button>
                    )}
                  </div>
                </li>
              );
            })}</ul>
          )}
        </section>
      )}

      <section className="group-summary" aria-labelledby="group-summary-title">
        <h2 id="group-summary-title">Added so far</h2>
        {group.members.length === 0 ? (
          <p className="muted">No friends have joined yet.</p>
        ) : (
          <ul className="group-members">{group.members.map((m) => (
            <li key={m.id}>
              <strong>{m.name}</strong>
              {m.items.length === 0 ? <span className="muted">No dishes yet</span> : (
                <ul className="lines">{m.items.map((i) => (
                  <li key={i.dish_id} className="group-item-row">
                    <span>{i.quantity} × {i.name}</span>
                    <span className="num">{rupees(i.line_total)}</span>
                    {group.is_host && group.status === "open" && (
                      <button type="button" className="link" disabled={busy}
                        aria-label={`Remove ${i.name} for ${m.name}`}
                        onClick={() => removeMemberDish(m.id, i.dish_id)}>Remove</button>
                    )}
                  </li>
                ))}</ul>
              )}
            </li>
          ))}</ul>
        )}
        <p className="total"><span>Group total</span><span className="num">{rupees(group.total)}</span></p>
        {group.is_host && group.status === "open" && (
          <button type="button" className="primary" disabled={busy || !hasAnyItems} onClick={() => finish(false)}>
            {busy ? "Adding to your cart…" : "Add everything to my cart"}
          </button>
        )}
      </section>

      <dialog ref={swapDialog} className="ask-dialog panel" aria-labelledby="group-swap-title">
        <h2 id="group-swap-title">Start a new cart?</h2>
        <p>Your cart already has food from another restaurant. Adding this group order will replace it.</p>
        <div className="actions">
          <button type="button" className="primary" onClick={() => finish(true)}>Start a new cart</button>
          <button type="button" className="secondary" onClick={() => swapDialog.current?.close()}>Keep my cart</button>
        </div>
      </dialog>
    </main>
  );
}
