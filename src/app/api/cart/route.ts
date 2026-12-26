import { addToCart, clearCart, lockCart, viewCart } from "@/server/cart";
import { readBody, requireUser, respond } from "@/server/http";
import { addToCartSchema } from "@/server/validation";

export const GET = (request: Request) => respond(async (db) => viewCart(db, await requireUser(db, request)));

export const POST = (request: Request) => respond(async (db) => {
  const user = await requireUser(db, request);
  return addToCart(db, user, await readBody(request, addToCartSchema));
});

export const DELETE = (request: Request) => respond(async (db) => {
  const user = await requireUser(db, request);
  await db.transaction(async (tx) => {
    await lockCart(tx, user.id);
    await clearCart(tx, user.id);
  });
  return viewCart(db, user);
});
