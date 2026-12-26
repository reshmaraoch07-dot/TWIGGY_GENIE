import { cookies } from "next/headers";
import { groupCookieName, removeGroupDish, setGroupDishQuantity } from "@/server/groups";
import { readBody, requireUser, respond } from "@/server/http";
import { removeGroupItemSchema, setGroupItemSchema } from "@/server/validation";

export const POST = (request: Request, { params }: { params: Promise<{ code: string }> }) => respond(async (db) => {
  const { code } = await params;
  const friendToken = (await cookies()).get(groupCookieName(code))?.value ?? null;
  const input = await readBody(request, setGroupItemSchema);
  return setGroupDishQuantity(db, code, friendToken, input);
});

export const DELETE = (request: Request, { params }: { params: Promise<{ code: string }> }) => respond(async (db) => {
  const host = await requireUser(db, request);
  const { code } = await params;
  const { member_id, dish_id } = await readBody(request, removeGroupItemSchema);
  return removeGroupDish(db, host, code, member_id, dish_id);
});
