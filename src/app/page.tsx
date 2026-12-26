import { restaurantCards } from "@/components/browse";
import { Genie } from "@/components/genie";
import { suggestionsFor } from "@/components/suggestions";
import { weatherForCity } from "@/components/weather";
import { Welcome } from "@/components/welcome";
import { loadChat } from "@/server/agent/genie";
import { viewCart } from "@/server/cart";
import { getDb } from "@/server/db";
import { sessionUser } from "@/server/http";
import { listOrders } from "@/server/orders";

export default async function Home() {
  const user = await sessionUser();
  if (!user) return <Welcome />;
  const db = await getDb();
  const [messages, cart, restaurants, orders, weather] = await Promise.all([
    loadChat(db, user.id), viewCart(db, user), restaurantCards(db, user), listOrders(db, user.id), weatherForCity(user.city),
  ]);
  const suggestions = suggestionsFor(
    new Date(), new Set(restaurants.filter((r) => r.isOpen).flatMap((r) => r.dishes.map((d) => d.name))), orders.length > 0, weather,
  );
  return <Genie name={user.name} diet={user.diet} allergens={user.allergens} city={user.city} address={user.address}
    initialMessages={messages} initialCart={cart} suggestions={suggestions} restaurants={restaurants} />;
}
