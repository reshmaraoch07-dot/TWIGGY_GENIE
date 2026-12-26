import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { GroupOrder } from "@/components/group-order";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { groupCookieName, viewGroupOrder } from "@/server/groups";
import { sessionUser } from "@/server/http";

export const metadata: Metadata = { title: "Group order | Twiggy Genie" };

export default async function GroupOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [viewer, cookieStore] = await Promise.all([sessionUser(), cookies()]);
  const friendToken = cookieStore.get(groupCookieName(code))?.value ?? null;

  try {
    const initial = await viewGroupOrder(await getDb(), code, { viewerUserId: viewer?.id, friendToken });
    return <GroupOrder initial={initial} />;
  } catch (e) {
    const message = e instanceof AppError ? e.message : "This group order link isn't valid.";
    return (
      <main className="panel sheet">
        <Link href="/" className="brand">Twiggy Genie</Link>
        <h1>Group order</h1>
        <p className="notice">{message}</p>
        <p><Link href="/" className="primary">Go to Twiggy Genie</Link></p>
      </main>
    );
  }
}
