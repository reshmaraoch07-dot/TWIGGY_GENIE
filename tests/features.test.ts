import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DELETE as deleteCart, GET as getCart, POST as postCart } from "@/app/api/cart/route";
import { POST as payOrderRoute } from "@/app/api/orders/[id]/pay/route";
import type { Order } from "@/components/api";
import { nearestCity } from "@/components/location";
import { OrderCard } from "@/components/order-cards";
import { DISHES } from "@/components/photos";
import { suggestionsFor } from "@/components/suggestions";
import { clearWeatherCache, weatherForCity } from "@/components/weather";
import { createEvalUser } from "@/server/auth";
import { addToCart } from "@/server/cart";
import { createLocalDb, type Db } from "@/server/db";
import { CITY_CENTRES } from "@/server/domain";
import { cancelOrder, placeOrder, previewOrder } from "@/server/orders";
import { payOrder } from "@/server/payments";
import { addToCartSchema, evalProfileSchema } from "@/server/validation";

const all = new Set(DISHES);

describe("clear cart API", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createLocalDb();
    (globalThis as { __twiggyDb?: unknown }).__twiggyDb = db;
  });

  const makeToken = async (city = "Bengaluru") =>
    (await createEvalUser(db, evalProfileSchema.parse({ diet: "nonveg", allergens: [], city, budget: 500 }))).token;

  it("clears the user's own cart and returns empty viewCart", async () => {
    const token = await makeToken();
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const added = await postCart(new Request("http://localhost/api/cart", {
      method: "POST", headers, body: JSON.stringify({ dish_id: "D0008", quantity: 2 }),
    }));
    expect(added.status).toBe(200);
    expect((await added.json()).items.length).toBe(1);

    const cleared = await deleteCart(new Request("http://localhost/api/cart", { method: "DELETE", headers }));
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({ restaurant: null, items: [], total: 0 });
  });

  it("does not allow one user to clear another user's cart", async () => {
    const tokenA = await makeToken();
    const tokenB = await makeToken();
    const headersA = { authorization: `Bearer ${tokenA}`, "content-type": "application/json" };
    const headersB = { authorization: `Bearer ${tokenB}`, "content-type": "application/json" };

    await postCart(new Request("http://localhost/api/cart", {
      method: "POST", headers: headersA, body: JSON.stringify({ dish_id: "D0008", quantity: 1 }),
    }));

    const clearedB = await deleteCart(new Request("http://localhost/api/cart", { method: "DELETE", headers: headersB }));
    expect(clearedB.status).toBe(200);
    expect((await clearedB.json()).items).toEqual([]);

    const cartA = await getCart(new Request("http://localhost/api/cart", { method: "GET", headers: headersA }));
    expect(cartA.status).toBe(200);
    expect((await cartA.json()).items).toMatchObject([{ dish_id: "D0008", quantity: 1 }]);
  });

  it("requires authentication", async () => {
    const res = await deleteCart(new Request("http://localhost/api/cart", {
      method: "DELETE", headers: { authorization: "Bearer nope" },
    }));
    expect(res.status).toBe(401);
  });
});

describe("nearestCity", () => {
  it("picks the nearest city within 50 km", () => {
    expect(nearestCity({ lat: CITY_CENTRES.Bengaluru.lat + 0.03, lng: CITY_CENTRES.Bengaluru.lng - 0.02 })).toMatchObject({
      ok: true, city: "Bengaluru",
    });
    expect(nearestCity({ lat: CITY_CENTRES.Mumbai.lat - 0.04, lng: CITY_CENTRES.Mumbai.lng + 0.03 })).toMatchObject({
      ok: true, city: "Mumbai",
    });
  });

  it("rejects locations more than 50 km from any served city", () => {
    // Jaipur is hundreds of km from all 6 served cities.
    const result = nearestCity({ lat: 26.9124, lng: 75.7873 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.nearest).toBe("Delhi");
      expect(result.distanceKm).toBeGreaterThan(50);
    }
  });
});

describe("weather suggestions", () => {
  beforeEach(() => clearWeatherCache());

  it("falls back to time-of-day suggestions when the weather request fails", async () => {
    const weather = await weatherForCity("Bengaluru", {
      fetch: async () => { throw new Error("Network down"); },
    });
    expect(weather).toBeNull();

    const evening = new Date("2026-12-24T14:30:00Z"); // 20:00 IST
    expect(suggestionsFor(evening, all, false, weather)).toEqual(suggestionsFor(evening, all, false));
  });

  it("caches weather for 30 minutes per city centre", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async (input) => {
      calls += 1;
      expect(String(input)).toContain(`latitude=${CITY_CENTRES.Chennai.lat}`);
      expect(String(input)).toContain(`longitude=${CITY_CENTRES.Chennai.lng}`);
      return new Response(JSON.stringify({ current: { temperature_2m: 34, weather_code: 0 } }), { status: 200 });
    };

    const t0 = 1_700_000_000_000;
    expect(await weatherForCity("Chennai", { fetch: mockFetch, now: t0 })).toEqual({ temperature: 34, weatherCode: 0 });
    expect(await weatherForCity("Chennai", { fetch: mockFetch, now: t0 + 10 * 60_000 })).toEqual({ temperature: 34, weatherCode: 0 });
    expect(calls).toBe(1);

    // After 30 minutes it fetches again.
    expect(await weatherForCity("Chennai", { fetch: mockFetch, now: t0 + 31 * 60_000 })).toEqual({ temperature: 34, weatherCode: 0 });
    expect(calls).toBe(2);
  });

  it("puts fitting dishes first and explains why for rain, heat, and cool weather", () => {
    const evening = new Date("2026-12-24T14:30:00Z"); // 20:00 IST

    const rainy = suggestionsFor(evening, all, false, { temperature: 24, weatherCode: 61 });
    expect(rainy.phrase).toBe("for a rainy evening");
    expect(rainy.dishes[0]).toBe("Vada Pav");

    const hot = suggestionsFor(evening, all, false, { temperature: 35, weatherCode: 0 });
    expect(hot.phrase).toBe("for a hot evening");
    expect(hot.dishes[0]).toBe("Fruit Custard");

    const cool = suggestionsFor(evening, all, false, { temperature: 16, weatherCode: 0 });
    expect(cool.phrase).toBe("for a cool evening");
    expect(cool.dishes[0]).toBe("Butter Chicken");
  });
});

describe("demo payments", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createLocalDb();
    (globalThis as { __twiggyDb?: unknown }).__twiggyDb = db;
  });

  const makeAccount = () => createEvalUser(db, evalProfileSchema.parse({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 }));

  async function placeSampleOrder() {
    const { user, token } = await makeAccount();
    await addToCart(db, user, addToCartSchema.parse({ dish_id: "D0008", quantity: 1 }));
    const preview = await previewOrder(db, user.id);
    const placed = await placeOrder(db, user.id, preview.confirmation_id);
    if (!placed.placed) throw new Error("Expected order to be placed");
    expect(placed.order.payment).toEqual({ method: null, status: "PAY_ON_DELIVERY" });
    return { user, token, orderId: placed.order.order_id };
  }

  it("pays an order via POST /api/orders/[id]/pay and rejects paying twice", async () => {
    const { token, orderId } = await placeSampleOrder();
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };

    const res = await payOrderRoute(
      new Request(`http://localhost/api/orders/${orderId}/pay`, { method: "POST", headers, body: JSON.stringify({ method: "upi" }) }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ order_id: orderId, payment: { method: "upi", status: "PAID" } });

    const again = await payOrderRoute(
      new Request(`http://localhost/api/orders/${orderId}/pay`, { method: "POST", headers, body: JSON.stringify({ method: "card" }) }),
      { params: Promise.resolve({ id: orderId }) },
    );
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "ALREADY_PAID" } });
  });

  it("returns ORDER_NOT_FOUND when another user tries to pay", async () => {
    const { orderId } = await placeSampleOrder();
    const other = await makeAccount();
    await expect(payOrder(db, other.user.id, orderId, "card")).rejects.toMatchObject({ code: "ORDER_NOT_FOUND", status: 404 });
  });

  it("refuses payment for a cancelled order", async () => {
    const { user, orderId } = await placeSampleOrder();
    await cancelOrder(db, user.id, orderId);
    await expect(payOrder(db, user.id, orderId, "upi")).rejects.toMatchObject({ code: "ORDER_CANCELLED", status: 409 });
  });

  it("marks a paid order as REFUNDED when cancelled", async () => {
    const { user, orderId } = await placeSampleOrder();
    const paid = await payOrder(db, user.id, orderId, "card");
    expect(paid.payment).toEqual({ method: "card", status: "PAID" });

    const cancelled = await cancelOrder(db, user.id, orderId);
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.payment).toEqual({ method: "card", status: "REFUNDED" });
  });

  it("still refuses to place an order without a valid confirmation id", async () => {
    const { user } = await makeAccount();
    await addToCart(db, user, addToCartSchema.parse({ dish_id: "D0008", quantity: 1 }));
    await expect(placeOrder(db, user.id, "conf_invalid")).rejects.toMatchObject({ code: "CONFIRMATION_INVALID", status: 409 });
  });

  it("renders an OrderCard for an old order without payment", () => {
    const oldOrder: Order = {
      order_id: "ord_legacy",
      restaurant: { id: "R001", name: "Chaat Hub 1" },
      items: [{ dish_id: "D0008", name: "Idli Sambar", unit_price: 120, quantity: 1, line_total: 120 }],
      total: 120,
      delivery_address: "12 MG Road, Bengaluru",
      eta_minutes: 25,
      placed_at: new Date().toISOString(),
      status: "PLACED",
      history: [{ status: "PLACED", at: new Date().toISOString() }],
      can_cancel: true,
      simulated_delivery_at: null,
    };
    const html = renderToStaticMarkup(createElement(OrderCard, { initial: oldOrder }));
    expect(html).toContain("Chaat Hub 1");
    expect(html).not.toContain("Pay now");
    expect(html).not.toContain("Pay on delivery");
    expect(html).not.toContain("Paid");
  });
});
