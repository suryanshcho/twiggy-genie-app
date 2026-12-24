import restaurantsData from '../../data/restaurants.json';
import dishesData from '../../data/dishes.json';

export type Profile = { diet: 'veg'|'jain'|'eggetarian'|'nonveg'; allergens: string[]; city: string; budget: number; address?: string; addressType?: 'Home'|'Work'|'Office'; addresses?: Array<{label:'Home'|'Work'|'Office';address:string}> };
export type Restaurant = (typeof restaurantsData)[number];
export type Dish = (typeof dishesData)[number];
export type CartLine = { dishId: string; quantity: number };
export type Cart = { userId: string; items: CartLine[] };
export type Order = { id: string; userId: string; items: CartLine[]; status: string; total: number; createdAt: number };

// Keep the dataset IDs unchanged; the sample intents and API checks refer to them directly.
export const restaurants = restaurantsData as Restaurant[];
export const dishes = dishesData as Dish[];

// This in-memory store keeps the challenge easy to run locally. Replace it with a database before production.
export const users = new Map<string, { id: string; profile: Profile }>();
export const accounts = new Map<string, { userId: string; password: string }>();
export const tokens = new Map<string, string>();
export const carts = new Map<string, Cart>();
export const orders = new Map<string, Order>();
export const confirmations = new Map<string, { userId: string; cartHash: string; expires: number }>();
export const chatMemory = new Map<string, { dishId: string; quantity: number }>();

export function createUser(profile: Profile) {
  const id = `u_${crypto.randomUUID()}`;
  const token = `twig_${crypto.randomUUID()}`;
  users.set(id, { id, profile: { ...profile, allergens: profile.allergens || [] } });
  tokens.set(token, id);
  carts.set(id, { userId: id, items: [] });
  return { id, token };
}
export function userFor(token?: string) { return token ? tokens.get(token.replace(/^Bearer\s+/i, '')) : undefined; }
export function getCart(userId: string) { let cart = carts.get(userId); if (!cart) { cart = { userId, items: [] }; carts.set(userId, cart); } return cart; }
export function totalFor(lines: CartLine[]) { return lines.reduce((sum, line) => sum + (dishes.find(d => d.id === line.dishId)?.price || 0) * line.quantity, 0); }
// Keep diet and allergen checks on the server; a hidden button in the UI is not a safety check.
export function safeDish(dish: Dish, profile?: Profile) {
  if (!profile) return true;
  const diet = profile.diet;
  if ((diet === 'veg' || diet === 'jain') && dish.veg_type !== 'veg') return false;
  if (diet === 'jain' && !dish.jain_friendly) return false;
  if (diet === 'eggetarian' && dish.veg_type === 'nonveg') return false;
  const allergens = (dish.allergens as string[]).map(a => a.toLowerCase());
  return !(profile.allergens || []).some(a => allergens.includes(a.toLowerCase()));
}
export function hydrateCart(userId: string) {
  const profile = users.get(userId)?.profile;
  return getCart(userId).items.map(line => ({ ...line, dish: dishes.find(d => d.id === line.dishId), restaurant: restaurants.find(r => r.id === dishes.find(d => d.id === line.dishId)?.restaurant_id) })).filter(x => x.dish && safeDish(x.dish, profile));
}
const cityCenters: Record<string,[number,number]> = { Bengaluru:[12.9716,77.5946], Mumbai:[19.076,72.8777], Delhi:[28.6139,77.209], Hyderabad:[17.385,78.4867], Chennai:[13.0827,80.2707], Pune:[18.5204,73.8567] };
function distanceKm(a:[number,number],b:[number,number]) { const rad=(n:number)=>n*Math.PI/180;const dLat=rad(b[0]-a[0]),dLng=rad(b[1]-a[1]);const h=Math.sin(dLat/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dLng/2)**2;return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h)); }
export function eta(dish: Dish, restaurant: Restaurant) { const center=cityCenters[restaurant.city]||[0,0];const km=distanceKm(center,[restaurant.lat,restaurant.lng]);const travelMinutes=3+Math.ceil(km*1.4);return dish.prep_minutes+travelMinutes; }
