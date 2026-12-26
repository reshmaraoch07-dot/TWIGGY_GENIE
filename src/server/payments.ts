import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "./db";
import { orders } from "./db/schema";
import { AppError } from "./errors";
import { trackOrder } from "./orders";

export type PaymentMethod = "upi" | "card";

/** Marks an uncancelled, unpaid order as paid with a demo payment method. */
export async function payOrder(db: Db, userId: string, orderId: string, method: PaymentMethod, now = new Date()) {
  const current = await trackOrder(db, userId, orderId, now);
  if (current.status === "CANCELLED") {
    throw new AppError("ORDER_CANCELLED", "Cancelled orders can't be paid.", 409);
  }
  if (current.payment.status === "PAID") {
    throw new AppError("ALREADY_PAID", "This order has already been paid.", 409);
  }

  const [updated] = await db.update(orders)
    .set({ paymentMethod: method, paidAt: now })
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId), isNull(orders.paidAt), isNull(orders.cancelledAt)))
    .returning();

  if (!updated) {
    const latest = await trackOrder(db, userId, orderId, now);
    if (latest.status === "CANCELLED") {
      throw new AppError("ORDER_CANCELLED", "Cancelled orders can't be paid.", 409);
    }
    throw new AppError("ALREADY_PAID", "This order has already been paid.", 409);
  }

  return trackOrder(db, userId, orderId, now);
}
