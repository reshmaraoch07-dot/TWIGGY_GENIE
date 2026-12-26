import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt } from "drizzle-orm";
import type { User } from "./auth";
import { addToCart, assertCanDeliver, viewCart } from "./cart";
import type { Db } from "./db";
import { dishes, groupItems, groupMembers, groupOrders, restaurants, users } from "./db/schema";
import type { Allergen, Diet } from "./domain";
import { AppError } from "./errors";
import { assertSafe, findBlock, type Eater } from "./safety";

export const GROUP_TTL_MS = 3 * 60 * 60_000;
export const MAX_GROUP_MEMBERS = 20;
export const MAX_GROUP_ITEM_QUANTITY = 10;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const firstName = (name: string) => name.trim().split(/\s+/)[0] || "Your friend";

export const groupCookieName = (code: string) => `twiggy_group_${code}`;

async function loadGroupContext(db: Db, code: string) {
  const [row] = await db
    .select({ group: groupOrders, restaurant: restaurants, host: users })
    .from(groupOrders)
    .innerJoin(restaurants, eq(restaurants.id, groupOrders.restaurantId))
    .innerJoin(users, eq(users.id, groupOrders.hostId))
    .where(eq(groupOrders.code, code));
  if (!row) throw new AppError("GROUP_NOT_FOUND", "This group order link isn't valid.", 404);
  return row;
}

function assertGroupOpen(group: typeof groupOrders.$inferSelect, now: Date) {
  if (group.status === "closed") {
    throw new AppError("GROUP_CLOSED", "This group order has already been closed by the host.", 409);
  }
  if (group.expiresAt <= now) {
    throw new AppError("GROUP_EXPIRED", "This group order link has expired.", 410);
  }
}

export async function createGroupOrder(db: Db, host: User, restaurantId: string, now = new Date()) {
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new AppError("RESTAURANT_NOT_FOUND", "No restaurant has that id.", 404);
  assertCanDeliver(host, restaurant);

  const code = randomBytes(16).toString("base64url");
  const expiresAt = new Date(now.getTime() + GROUP_TTL_MS);
  const [group] = await db.insert(groupOrders).values({
    code,
    hostId: host.id,
    restaurantId: restaurant.id,
    status: "open",
    createdAt: now,
    expiresAt,
  }).returning();

  return {
    id: group!.id,
    code: group!.code,
    restaurant: { id: restaurant.id, name: restaurant.name },
    expires_at: group!.expiresAt.toISOString(),
  };
}

export async function viewGroupOrder(
  db: Db,
  code: string,
  options: { viewerUserId?: string; friendToken?: string | null; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  const { group, restaurant, host } = await loadGroupContext(db, code);
  const expired = group.expiresAt <= now;
  const effectiveStatus = group.status === "closed" ? "closed" : expired ? "expired" : "open";
  const isHost = options.viewerUserId === host.id;

  const members = await db.select().from(groupMembers)
    .where(eq(groupMembers.groupId, group.id))
    .orderBy(asc(groupMembers.createdAt));

  const itemRows = await db
    .select({ item: groupItems, dish: dishes })
    .from(groupItems)
    .innerJoin(groupMembers, eq(groupMembers.id, groupItems.memberId))
    .innerJoin(dishes, eq(dishes.id, groupItems.dishId))
    .where(eq(groupMembers.groupId, group.id))
    .orderBy(asc(dishes.id));

  const itemsByMember = new Map<string, { dish_id: string; name: string; unit_price: number; quantity: number; line_total: number }[]>();
  for (const { item, dish } of itemRows) {
    const list = itemsByMember.get(item.memberId) ?? [];
    list.push({
      dish_id: dish.id,
      name: dish.name,
      unit_price: dish.price,
      quantity: item.quantity,
      line_total: dish.price * item.quantity,
    });
    itemsByMember.set(item.memberId, list);
  }

  const tokenHash = options.friendToken ? hashToken(options.friendToken) : null;
  const me = tokenHash ? members.find((m) => m.tokenHash === tokenHash) ?? null : null;

  let menu: {
    id: string; name: string; price: number; veg_type: "veg" | "egg" | "nonveg";
    jain_friendly: boolean; spice_level: number; rating: number; prep_minutes: number;
  }[] = [];

  if (me && effectiveStatus === "open") {
    const restaurantDishes = await db.select().from(dishes)
      .where(eq(dishes.restaurantId, restaurant.id))
      .orderBy(asc(dishes.id));
    const hostEater: Eater = { diet: host.diet, allergens: host.allergens };
    const friendEater: Eater = { diet: me.diet, allergens: me.allergens };
    menu = restaurantDishes
      .filter((d) => !findBlock(hostEater, d) && !findBlock(friendEater, d))
      .map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        veg_type: d.vegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        rating: d.rating,
        prep_minutes: d.prepMinutes,
      }));
  }

  // Never expose host's address, email, budget, chat, orders, or any friend's allergens/diet to others.
  return {
    code: group.code,
    status: effectiveStatus as "open" | "closed" | "expired",
    expires_at: group.expiresAt.toISOString(),
    host_first_name: firstName(host.name),
    is_host: isHost,
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      cuisine: restaurant.cuisine,
      is_open: restaurant.isOpen,
      open_hours: restaurant.openHours,
    },
    me: me ? { id: me.id, name: me.name } : null,
    members: members.map((m) => ({
      id: m.id,
      name: m.name,
      items: itemsByMember.get(m.id) ?? [],
    })),
    total: itemRows.reduce((sum, { item, dish }) => sum + dish.price * item.quantity, 0),
    menu,
  };
}

export async function joinGroupOrder(
  db: Db,
  code: string,
  input: { name: string; diet: Diet; allergens: Allergen[] },
  now = new Date(),
) {
  const { group } = await loadGroupContext(db, code);
  assertGroupOpen(group, now);

  const existing = await db.select({ id: groupMembers.id }).from(groupMembers).where(eq(groupMembers.groupId, group.id));
  if (existing.length >= MAX_GROUP_MEMBERS) {
    throw new AppError("GROUP_FULL", `This group order already has ${MAX_GROUP_MEMBERS} friends.`, 409);
  }

  const token = `grp_${randomBytes(24).toString("base64url")}`;
  const [member] = await db.insert(groupMembers).values({
    groupId: group.id,
    name: input.name.trim(),
    diet: input.diet,
    allergens: input.allergens,
    tokenHash: hashToken(token),
    createdAt: now,
  }).returning();

  return { member: member!, token };
}

export async function setGroupDishQuantity(
  db: Db,
  code: string,
  friendToken: string | null | undefined,
  input: { dish_id: string; quantity: number; member_id?: string },
  now = new Date(),
) {
  if (!friendToken) {
    throw new AppError("UNAUTHENTICATED", "Join the group order first.", 401);
  }
  const { group, restaurant, host } = await loadGroupContext(db, code);
  assertGroupOpen(group, now);

  const [member] = await db.select().from(groupMembers)
    .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.tokenHash, hashToken(friendToken))));
  if (!member) {
    throw new AppError("UNAUTHENTICATED", "Join the group order first.", 401);
  }
  if (input.member_id && input.member_id !== member.id) {
    throw new AppError("FORBIDDEN", "You can only change your own dishes.", 403);
  }

  if (input.quantity > MAX_GROUP_ITEM_QUANTITY) {
    throw new AppError("BAD_QUANTITY", `You can add at most ${MAX_GROUP_ITEM_QUANTITY} of each dish.`, 400);
  }

  const key = and(eq(groupItems.memberId, member.id), eq(groupItems.dishId, input.dish_id));
  if (input.quantity === 0) {
    await db.delete(groupItems).where(key);
    return viewGroupOrder(db, code, { friendToken, now });
  }

  const [dish] = await db.select().from(dishes)
    .where(and(eq(dishes.id, input.dish_id), eq(dishes.restaurantId, restaurant.id)));
  if (!dish) {
    throw new AppError("DISH_NOT_FOUND", "That dish isn't on this restaurant's menu.", 404);
  }

  assertCanDeliver(host, restaurant);
  // Both the host's profile and the friend's profile must allow this dish.
  assertSafe({ diet: host.diet, allergens: host.allergens }, dish);
  assertSafe({ diet: member.diet, allergens: member.allergens }, dish);

  await db.insert(groupItems)
    .values({ memberId: member.id, dishId: dish.id, quantity: input.quantity })
    .onConflictDoUpdate({ target: [groupItems.memberId, groupItems.dishId], set: { quantity: input.quantity } });

  return viewGroupOrder(db, code, { friendToken, now });
}

export async function finishGroupOrder(
  db: Db,
  host: User,
  code: string,
  options: { replace_cart?: boolean; now?: Date } = {},
) {
  const now = options.now ?? new Date();
  return db.transaction(async (tx) => {
    const { group, restaurant } = await loadGroupContext(tx, code);
    if (group.hostId !== host.id) {
      throw new AppError("FORBIDDEN", "Only the host can finish this group order.", 403);
    }

    const [closed] = await tx.update(groupOrders)
      .set({ status: "closed" })
      .where(and(
        eq(groupOrders.id, group.id),
        eq(groupOrders.hostId, host.id),
        eq(groupOrders.status, "open"),
        gt(groupOrders.expiresAt, now),
      ))
      .returning();

    if (!closed) {
      assertGroupOpen(group, now);
      throw new AppError("GROUP_CLOSED", "This group order has already been closed.", 409);
    }

    const rows = await tx
      .select({ item: groupItems, member: groupMembers, dish: dishes })
      .from(groupItems)
      .innerJoin(groupMembers, eq(groupMembers.id, groupItems.memberId))
      .innerJoin(dishes, eq(dishes.id, groupItems.dishId))
      .where(eq(groupMembers.groupId, group.id))
      .orderBy(asc(dishes.id));

    if (rows.length === 0) {
      throw new AppError("GROUP_EMPTY", "Nobody has added any dishes yet.", 409);
    }

    assertCanDeliver(host, restaurant);
    const hostEater: Eater = { diet: host.diet, allergens: host.allergens };
    const totalsByDish = new Map<string, number>();

    for (const { item, member, dish } of rows) {
      const hostBlock = findBlock(hostEater, dish);
      if (hostBlock) {
        throw new AppError(
          hostBlock.code,
          `${dish.name} (added by ${member.name}) can't be ordered because it doesn't match your profile.`,
          422,
        );
      }
      const friendBlock = findBlock({ diet: member.diet, allergens: member.allergens }, dish);
      if (friendBlock) {
        throw new AppError(
          friendBlock.code,
          `${dish.name} (added by ${member.name}) can't be ordered because it doesn't match ${member.name}'s food rules.`,
          422,
        );
      }
      totalsByDish.set(dish.id, (totalsByDish.get(dish.id) ?? 0) + item.quantity);
    }

    const entries = [...totalsByDish.entries()];
    for (let i = 0; i < entries.length; i++) {
      const [dishId, quantity] = entries[i]!;
      await addToCart(tx, host, {
        dish_id: dishId,
        quantity,
        mode: "add",
        replace_cart: i === 0 && Boolean(options.replace_cart),
        exclude_allergens: [],
      });
    }

    return viewCart(tx, host);
  });
}

export async function removeGroupDish(
  db: Db,
  host: User,
  code: string,
  memberId: string,
  dishId: string,
  now = new Date(),
) {
  const { group } = await loadGroupContext(db, code);
  if (group.hostId !== host.id) {
    throw new AppError("FORBIDDEN", "Only the host can remove another person's dish.", 403);
  }
  assertGroupOpen(group, now);

  const [member] = await db.select().from(groupMembers)
    .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, group.id)));
  if (!member) {
    throw new AppError("MEMBER_NOT_FOUND", "That person isn't in this group order.", 404);
  }

  await db.delete(groupItems).where(and(eq(groupItems.memberId, member.id), eq(groupItems.dishId, dishId)));
  return viewGroupOrder(db, code, { viewerUserId: host.id, now });
}
