import { cookies } from "next/headers";
import { userForToken } from "@/server/auth";
import { groupCookieName, viewGroupOrder } from "@/server/groups";
import { currentToken, respond } from "@/server/http";

export const GET = (request: Request, { params }: { params: Promise<{ code: string }> }) => respond(async (db) => {
  const { code } = await params;
  const token = await currentToken(request);
  const viewer = token ? await userForToken(db, token) : null;
  const friendToken = (await cookies()).get(groupCookieName(code))?.value ?? null;
  return viewGroupOrder(db, code, { viewerUserId: viewer?.id, friendToken });
});
