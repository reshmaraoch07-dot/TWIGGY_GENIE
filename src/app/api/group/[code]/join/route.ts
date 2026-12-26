import { cookies } from "next/headers";
import { GROUP_TTL_MS, groupCookieName, joinGroupOrder, viewGroupOrder } from "@/server/groups";
import { readBody, respond } from "@/server/http";
import { callerIp, useLimit } from "@/server/rate-limit";
import { joinGroupSchema } from "@/server/validation";

export const POST = (request: Request, { params }: { params: Promise<{ code: string }> }) => respond(async (db) => {
  const { code } = await params;
  await useLimit(db, "groupJoin", callerIp(request));
  const input = await readBody(request, joinGroupSchema);
  const { token } = await joinGroupOrder(db, code, input);
  (await cookies()).set(groupCookieName(code), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GROUP_TTL_MS / 1000,
  });
  return viewGroupOrder(db, code, { friendToken: token });
});
