"use client";

import { useEffect, useId, useRef, useState } from "react";
import { api, rupees, type Order } from "./api";
import { Food, FoodIcon } from "./food";
import { Icon } from "./icons";

export type Bill = {
  restaurant: { name: string }; items: Order["items"]; total: number; delivery_address: string; eta_minutes: number;
  over_budget: boolean; budget: number;
};

const Lines = ({ items }: { items: Order["items"] }) => (
  <ul className="lines">{items.map((i) => (
    <li key={i.dish_id}><span>{i.quantity} × {i.name}</span><span className="num">{rupees(i.line_total)}</span></li>))}
  </ul>
);

const Confirm = ({ onYes, onChange, label }: { onYes: () => void; onChange: () => void; label: string }) => (
  <div className="actions">
    <button className="primary" onClick={onYes}>{label}</button>
    <button className="secondary" onClick={onChange}>Change something</button>
  </div>
);

type Actions = { active: boolean; onYes: () => void; onChange: () => void };

export function BillCard({ bill, safety, active, onYes, onChange }: { bill: Bill; safety: string } & Actions) {
  return (
    <section className="card" aria-label="Your bill">
      <Food dish={bill.items[0]?.name ?? ""} />
      <div className="card-body">
        <h2>{bill.restaurant.name}</h2>
        <p className="big-price num">{rupees(bill.total)}</p>
        <ul className="facts">
          <li><Icon name="clock" />{bill.eta_minutes} min</li>
          <li><Icon name="shield" />{safety}</li>
        </ul>
        <Lines items={bill.items} />
        <p className="muted with-icon"><Icon name="pin" />{bill.delivery_address}</p>
        {bill.over_budget && <p className="notice">This is above your usual budget of {rupees(bill.budget)}.</p>}
        {active && <Confirm onYes={onYes} onChange={onChange} label={`Yes, order for ${rupees(bill.total)}`} />}
      </div>
    </section>
  );
}

export function SecondConfirmCard({ total, active, onYes, onChange }: { total: number } & Actions) {
  return (
    <section className="card" aria-label="Confirm a large order">
      <div className="card-body">
        <h2>Nothing is ordered yet</h2>
        <p>This order comes to <strong className="num">{rupees(total)}</strong>. We ask twice for anything above ₹2,000.</p>
        {active && <Confirm onYes={onYes} onChange={onChange} label={`Yes, order for ${rupees(total)}`} />}
      </div>
    </section>
  );
}

const STEPS = [
  ["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Being prepared"], ["OUT_FOR_DELIVERY", "On its way"], ["DELIVERED", "Delivered"],
] as const;

const PAYMENT_LABELS: Record<"PAY_ON_DELIVERY" | "PAID" | "REFUNDED", string> = {
  PAY_ON_DELIVERY: "Pay on delivery",
  PAID: "Paid",
  REFUNDED: "Refunded",
};

export function OrderCard({ initial }: { initial: Order }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState("");
  const [method, setMethod] = useState<"upi" | "card">("upi");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const payDialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const cancelled = order.status === "CANCELLED";
  const ended = order.status === "DELIVERED" || cancelled;

  useEffect(() => {
    if (ended) return;
    const events = new EventSource(`/api/orders/${initial.order_id}/events`);
    events.onmessage = (event) => setOrder(JSON.parse(event.data) as Order);
    return () => events.close();
  }, [initial.order_id, ended]);

  const cancel = async () => {
    setError("");
    try { setOrder(await api<Order>(`/api/orders/${order.order_id}/cancel`, "POST")); } catch (e) { setError((e as Error).message); }
  };

  const pay = async () => {
    setPaying(true);
    setPayError("");
    try {
      setOrder(await api<Order>(`/api/orders/${order.order_id}/pay`, "POST", { method }));
      payDialog.current?.close();
    } catch (e) {
      setPayError((e as Error).message);
    } finally {
      setPaying(false);
    }
  };

  const reached = STEPS.findIndex(([status]) => status === order.status);
  const dish = order.items[0]?.name ?? "";
  const canPay = order.payment?.status === "PAY_ON_DELIVERY" && !ended;
  return (
    <section className="order card" data-ended={ended || undefined} aria-label={`Order from ${order.restaurant.name}`}>
      <header><FoodIcon dish={dish} /><h2>{order.restaurant.name}</h2><strong className="num">{rupees(order.total)}</strong></header>
      <div className="order-end">
        <Lines items={order.items} />
        {!cancelled && <ol className="steps" aria-hidden="true">{STEPS.map(([status], i) => <li key={status} data-reached={i <= reached || undefined} />)}</ol>}
        <p className="status" role="status">
          <strong>{cancelled ? "Cancelled" : STEPS[reached]?.[1]}</strong>
          {!ended && <span>about {order.eta_minutes} minutes in all</span>}
          {order.can_cancel && <button type="button" className="link" onClick={cancel}>Cancel order</button>}
        </p>
        {order.payment && (
          <div className="pay-row">
            <span className="muted">{PAYMENT_LABELS[order.payment.status]}</span>
            {canPay && <button type="button" className="secondary" onClick={() => { setPayError(""); payDialog.current?.showModal(); }}>Pay now</button>}
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {canPay && (
        <dialog ref={payDialog} className="ask-dialog panel" aria-labelledby={titleId}
          onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
          <h2 id={titleId}>Pay {rupees(order.total)}</h2>
          <p>Demo payment. No real money is taken.</p>
          <fieldset className="pay-methods">
            <legend>Payment method</legend>
            <div className="chips">
              <label className="chip"><input type="radio" name={`method-${order.order_id}`} value="upi" checked={method === "upi"} onChange={() => setMethod("upi")} />UPI</label>
              <label className="chip"><input type="radio" name={`method-${order.order_id}`} value="card" checked={method === "card"} onChange={() => setMethod("card")} />Card</label>
            </div>
          </fieldset>
          {payError && <p className="error" role="alert">{payError}</p>}
          <div className="actions">
            <button type="button" className="primary" disabled={paying} onClick={pay}>{paying ? "Paying…" : `Pay ${rupees(order.total)}`}</button>
            <button type="button" className="secondary" disabled={paying} onClick={() => payDialog.current?.close()}>Pay on delivery instead</button>
          </div>
        </dialog>
      )}
    </section>
  );
}
