import { createGroupOrder } from "@/server/groups";
import { readBody, requireUser, respond } from "@/server/http";
import { createGroupSchema } from "@/server/validation";

export const POST = (request: Request) => respond(async (db) => {
  const host = await requireUser(db, request);
  const { restaurant_id } = await readBody(request, createGroupSchema);
  return createGroupOrder(db, host, restaurant_id);
});
