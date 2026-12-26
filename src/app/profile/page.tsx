import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/account-forms";
import { publicProfile } from "@/server/auth";
import { viewCart } from "@/server/cart";
import { getDb } from "@/server/db";
import { sessionUser } from "@/server/http";

export default async function ProfilePage() {
  const user = await sessionUser();
  if (!user) redirect("/login");
  const cart = await viewCart(await getDb(), user);
  const cartCount = cart.items.reduce((n, i) => n + i.quantity, 0);
  return <ProfileForm profile={publicProfile(user)} cartCount={cartCount} />;
}
