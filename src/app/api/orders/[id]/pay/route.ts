import { requireUser, respond } from "@/server/http";
import { payOrder } from "@/server/payments";
import { readBody } from "@/server/http";
import { payOrderSchema } from "@/server/validation";

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) => respond(async (db) => {
  const user = await requireUser(db, request);
  const { method } = await readBody(request, payOrderSchema);
  return payOrder(db, user.id, (await params).id, method);
});
