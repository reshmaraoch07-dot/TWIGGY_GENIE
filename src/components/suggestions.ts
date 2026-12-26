import type { Weather } from "./weather";

type Meal = { greeting: string; phrase: string; dishes: string[] };

const BREAKFAST: Meal = { greeting: "Good morning", phrase: "for breakfast", dishes: ["Masala Dosa", "Idli Sambar", "Medu Vada", "Rava Upma", "Aloo Paratha"] };
const LUNCH: Meal = { greeting: "Good afternoon", phrase: "for lunch", dishes: ["Hyderabadi Chicken Biryani", "Veg Thali", "Paneer Biryani", "Chole Bhature", "Millet Khichdi", "Jeera Rice"] };
const SNACK: Meal = { greeting: "Good evening", phrase: "as a snack", dishes: ["Pani Puri", "Chicken Kathi Roll", "Pav Bhaji", "Vada Pav", "Sprouts Chaat", "Medu Vada"] };
const DINNER: Meal = { greeting: "Good evening", phrase: "for dinner", dishes: ["Butter Chicken", "Paneer Butter Masala", "Dal Makhani", "Kadai Paneer", "Millet Khichdi", "Idli Sambar"] };
const LATE: Meal = { greeting: "Hello", phrase: "for a late-night bite", dishes: ["Gulab Jamun", "Egg Fried Rice", "Schezwan Fried Rice", "Fruit Custard", "Jeera Rice", "Idli Sambar"] };

const RAIN_DISHES = ["Vada Pav", "Medu Vada", "Pav Bhaji", "Masala Dosa", "Idli Sambar", "Millet Khichdi", "Chilli Paneer", "Chicken Kathi Roll", "Aloo Paratha"];
const HOT_DISHES = ["Fruit Custard", "Rasmalai", "Sprouts Chaat", "Paneer Tikka Salad", "Quinoa Salad", "Lemon Rice", "Bhel Puri", "Pani Puri"];
const COOL_DISHES = ["Butter Chicken", "Dal Makhani", "Paneer Butter Masala", "Hyderabadi Chicken Biryani", "Rogan Josh", "Aloo Paratha", "Millet Khichdi", "Gulab Jamun"];

function mealAt(hour: number): Meal {
  if (hour >= 5 && hour < 11) return BREAKFAST;
  if (hour >= 11 && hour < 16) return LUNCH;
  if (hour >= 16 && hour < 19) return SNACK;
  return hour >= 19 && hour < 23 ? DINNER : LATE;
}

function periodAt(hour: number): string {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 16) return "afternoon";
  return hour >= 16 && hour < 23 ? "evening" : "night";
}

export function isRainCode(code: number): boolean {
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99);
}

function weatherMatch(weather: Weather | null | undefined, hour: number): { dishes: string[]; phrase: string } | null {
  if (!weather) return null;
  const period = periodAt(hour);
  if (isRainCode(weather.weatherCode)) return { dishes: RAIN_DISHES, phrase: `for a rainy ${period}` };
  if (weather.temperature >= 32) return { dishes: HOT_DISHES, phrase: `for a hot ${period}` };
  if (weather.temperature <= 18) return { dishes: COOL_DISHES, phrase: `for a cool ${period}` };
  return null;
}

/** Ideas that suit the time in India and current weather, using only dishes this customer can order in their city today. */
export function suggestionsFor(now: Date, canOrder: ReadonlySet<string>, hasOrdered: boolean, weather?: Weather | null) {
  const hour = Number(now.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false })) % 24;
  const meal = mealAt(hour);
  const match = weatherMatch(weather, hour);
  const fitting = match ? match.dishes.filter((d) => canOrder.has(d)) : [];
  const dishes = fitting.length > 0
    ? [...new Set([...fitting, ...meal.dishes.filter((d) => canOrder.has(d))])]
    : meal.dishes.filter((d) => canOrder.has(d));
  return {
    greeting: meal.greeting,
    phrase: fitting.length > 0 && match ? match.phrase : meal.phrase,
    dishes,
    ideas: [hasOrdered ? "My usual, please" : "Bhai, kuch meetha mangwa do", "Something spicy under ₹300"],
  };
}
