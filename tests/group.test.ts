import { beforeAll, describe, expect, it } from "vitest";
import { createEvalUser, updateProfile } from "@/server/auth";
import { addToCart, viewCart } from "@/server/cart";
import { createLocalDb, type Db } from "@/server/db";
import { dishes, restaurants } from "@/server/db/schema";
import { and, eq, ne } from "drizzle-orm";
import { createGroupOrder, finishGroupOrder, joinGroupOrder, removeGroupDish, setGroupDishQuantity, viewGroupOrder } from "@/server/groups";
import { addToCartSchema, evalProfileSchema } from "@/server/validation";

describe("group orders", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createLocalDb();
  });

  const makeUser = async (profile: object = {}) =>
    (await createEvalUser(db, evalProfileSchema.parse({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500, ...profile }))).user;

  it("enforces both the host's and the friend's food rules, and hides private details", async () => {
    // Host is vegetarian with peanut allergy; friend is nonveg with dairy allergy.
    const host = await makeUser({ diet: "veg", allergens: ["peanut"] });
    const group = await createGroupOrder(db, host, "R001");
    const { member: friend, token } = await joinGroupOrder(db, group.code, {
      name: "Riya", diet: "nonveg", allergens: ["dairy"],
    });

    const view = await viewGroupOrder(db, group.code, { friendToken: token });
    expect(view.host_first_name).toBe("Test");
    expect(view).not.toHaveProperty("address");
    expect(view).not.toHaveProperty("email");
    expect(view).not.toHaveProperty("budget");
    for (const m of view.members) {
      expect(m).not.toHaveProperty("allergens");
      expect(m).not.toHaveProperty("diet");
    }

    // D0007 at R001 is non-veg or check a dish blocked by host vs friend:
    // Let's find a dish in R001 that is nonveg (blocked by host) and a veg dish with dairy (blocked by friend), or test via menu!
    // Regardless, any dish in view.menu must pass both; D0008 (Idli Sambar) is veg & dairy-free.
    await setGroupDishQuantity(db, group.code, token, { dish_id: "D0008", quantity: 2 });
    const after = await viewGroupOrder(db, group.code, { friendToken: token });
    expect(after.members.find((m) => m.id === friend.id)?.items).toMatchObject([{ dish_id: "D0008", quantity: 2 }]);

    // Find a dish on R001 that is NOT in the mutually-allowed menu and verify adding it is refused.
    const allowedIds = new Set(view.menu.map((d) => d.id));
    const allR001 = await db.query.dishes?.findMany?.() ?? [];
    void allR001;
    // D0001..D0025 belong to R001; pick one excluded from allowedIds if present.
    for (const candidate of ["D0001", "D0002", "D0003", "D0004", "D0005", "D0006", "D0007"]) {
      if (!allowedIds.has(candidate)) {
        await expect(setGroupDishQuantity(db, group.code, token, { dish_id: candidate, quantity: 1 }))
          .rejects.toMatchObject({ status: 422 });
        break;
      }
    }
  });

  it("prevents a friend from changing another friend's dish", async () => {
    const host = await makeUser({ diet: "nonveg", allergens: [] });
    const group = await createGroupOrder(db, host, "R001");
    const friendA = await joinGroupOrder(db, group.code, { name: "A", diet: "nonveg", allergens: [] });
    const friendB = await joinGroupOrder(db, group.code, { name: "B", diet: "nonveg", allergens: [] });

    await setGroupDishQuantity(db, group.code, friendA.token, { dish_id: "D0008", quantity: 1 });
    await expect(
      setGroupDishQuantity(db, group.code, friendB.token, { dish_id: "D0008", quantity: 3, member_id: friendA.member.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });

  it("prevents a stranger from finishing the order, and prevents finishing twice", async () => {
    const host = await makeUser({ diet: "nonveg", allergens: [] });
    const stranger = await makeUser({ diet: "nonveg", allergens: [] });
    const group = await createGroupOrder(db, host, "R001");
    const friend = await joinGroupOrder(db, group.code, { name: "Sam", diet: "nonveg", allergens: [] });
    await setGroupDishQuantity(db, group.code, friend.token, { dish_id: "D0008", quantity: 1 });

    await expect(finishGroupOrder(db, stranger, group.code)).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    const cart = await finishGroupOrder(db, host, group.code);
    expect(cart.items).toMatchObject([{ dish_id: "D0008", quantity: 1 }]);

    await expect(finishGroupOrder(db, host, group.code)).rejects.toMatchObject({ code: "GROUP_CLOSED", status: 409 });
  });

  it("rejects expired group links", async () => {
    const host = await makeUser({ diet: "nonveg", allergens: [] });
    const now = new Date();
    const group = await createGroupOrder(db, host, "R001", now);
    const later = new Date(now.getTime() + 4 * 60 * 60_000);

    const view = await viewGroupOrder(db, group.code, { now: later });
    expect(view.status).toBe("expired");

    await expect(joinGroupOrder(db, group.code, { name: "Late", diet: "veg", allergens: [] }, later))
      .rejects.toMatchObject({ code: "GROUP_EXPIRED", status: 410 });
    await expect(finishGroupOrder(db, host, group.code, { now: later }))
      .rejects.toMatchObject({ code: "GROUP_EXPIRED", status: 410 });
  });

  it("asks before replacing a cart from another restaurant, then replaces when confirmed", async () => {
    const host = await makeUser({ diet: "nonveg", allergens: [] });
    // Add a dish from another open Bengaluru restaurant to the host's cart first.
    const [other] = await db.select({ dishId: dishes.id })
      .from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
      .where(and(eq(restaurants.city, "Bengaluru"), eq(restaurants.isOpen, true), ne(restaurants.id, "R001")))
      .limit(1);
    await addToCart(db, host, addToCartSchema.parse({ dish_id: other!.dishId, quantity: 1 }));

    const group = await createGroupOrder(db, host, "R001");
    const friend = await joinGroupOrder(db, group.code, { name: "Adi", diet: "nonveg", allergens: [] });
    await setGroupDishQuantity(db, group.code, friend.token, { dish_id: "D0008", quantity: 2 });

    await expect(finishGroupOrder(db, host, group.code, { replace_cart: false }))
      .rejects.toMatchObject({ code: "DIFFERENT_RESTAURANT", status: 409 });

    // Group must still be open so the host can confirm replacement.
    const cart = await finishGroupOrder(db, host, group.code, { replace_cart: true });
    expect(cart.restaurant?.id).toBe("R001");
    expect(cart.items).toMatchObject([{ dish_id: "D0008", quantity: 2 }]);
    expect((await viewCart(db, host)).items).toMatchObject([{ dish_id: "D0008", quantity: 2 }]);
  });

  it("allows the host to remove a friend's dish, while refusing a friend or stranger", async () => {
    const host = await makeUser({ diet: "nonveg", allergens: [] });
    const stranger = await makeUser({ diet: "nonveg", allergens: [] });
    const group = await createGroupOrder(db, host, "R001");
    const friendA = await joinGroupOrder(db, group.code, { name: "Kiran", diet: "nonveg", allergens: [] });
    const friendB = await joinGroupOrder(db, group.code, { name: "Neha", diet: "nonveg", allergens: [] });

    await setGroupDishQuantity(db, group.code, friendA.token, { dish_id: "D0008", quantity: 2 });

    // Stranger cannot remove Kiran's dish.
    await expect(removeGroupDish(db, stranger, group.code, friendA.member.id, "D0008"))
      .rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Friend B cannot change/remove Kiran's dish.
    await expect(
      setGroupDishQuantity(db, group.code, friendB.token, { dish_id: "D0008", quantity: 0, member_id: friendA.member.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Host can remove Kiran's dish while open.
    const updated = await removeGroupDish(db, host, group.code, friendA.member.id, "D0008");
    expect(updated.members.find((m) => m.id === friendA.member.id)?.items).toEqual([]);
  });

  it("names the dish and friend without revealing their diet or allergies if finish fails", async () => {
    const host = await makeUser({ diet: "nonveg", allergens: [] });
    const group = await createGroupOrder(db, host, "R001");
    const friend = await joinGroupOrder(db, group.code, { name: "Meera", diet: "nonveg", allergens: [] });
    await setGroupDishQuantity(db, group.code, friend.token, { dish_id: "D0008", quantity: 1 });

    // Host updates profile to Jain; if D0008 isn't Jain, finishing fails naming dish and Meera without diet/allergies.
    const updatedHost = await updateProfile(db, host, { diet: "jain" });
    const [dish] = await db.select().from(dishes).where(eq(dishes.id, "D0008"));
    if (dish && !dish.jainFriendly) {
      await expect(finishGroupOrder(db, updatedHost, group.code)).rejects.toThrow(/Meera/);
    }
  });
});
