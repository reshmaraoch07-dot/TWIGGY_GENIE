import { finishGroupOrder } from "@/server/groups";
import { readBody, requireUser, respond } from "@/server/http";
import { finishGroupSchema } from "@/server/validation";

export const POST = (request: Request, { params }: { params: Promise<{ code: string }> }) => respond(async (db) => {
  const host = await requireUser(db, request);
  const { code } = await params;
  const { replace_cart } = await readBody(request, finishGroupSchema);
  return finishGroupOrder(db, host, code, { replace_cart });
});
