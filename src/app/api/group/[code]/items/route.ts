import { cookies } from "next/headers";
import { groupCookieName, setGroupDishQuantity } from "@/server/groups";
import { readBody, respond } from "@/server/http";
import { setGroupItemSchema } from "@/server/validation";

export const POST = (request: Request, { params }: { params: Promise<{ code: string }> }) => respond(async (db) => {
  const { code } = await params;
  const friendToken = (await cookies()).get(groupCookieName(code))?.value ?? null;
  const input = await readBody(request, setGroupItemSchema);
  return setGroupDishQuantity(db, code, friendToken, input);
});
