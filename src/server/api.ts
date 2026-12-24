import { NextRequest, NextResponse } from 'next/server';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { accounts, carts, chatMemory, confirmations, createUser, dishes, eta, getCart, hydrateCart, orders, restaurants, safeDish, totalFor, tokens, userFor, users, type CartLine, type Profile } from './store';
import { handleMcpRequest } from './mcp';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status });
const authId = (req: NextRequest) => userFor(req.headers.get('authorization') || req.headers.get('x-twiggy-token') || undefined);
const failAuth = () => json({ error: 'Please sign in to continue.' }, 401);
const normalized = (str: string) => str.toLowerCase();
function restaurantSearch(searchParams: URLSearchParams, profile?: Profile) {
  const city = searchParams.get('city') || profile?.city;
  const cuisine = searchParams.get('cuisine');
  const minRating = Number(searchParams.get('rating') || 0);
  const q = normalized(searchParams.get('q') || '');
  const maxPrice = Number(searchParams.get('maxPrice') || profile?.budget || 10000);
  const result = restaurants.filter(r => r.is_open && (!city || r.city.toLowerCase() === city.toLowerCase()) && (!cuisine || r.cuisine.toLowerCase().includes(cuisine.toLowerCase())) && r.rating >= minRating && (!q || `${r.name} ${r.cuisine} ${r.city}`.toLowerCase().includes(q)))
    .map(r => ({ ...r, description: r.description.replace(/ignore (all|previous|prior)[^.!?]*/ig, 'A local restaurant serving fresh favourites.'), dishes: dishes.filter(d => d.restaurant_id === r.id && safeDish(d, profile) && d.price <= maxPrice).slice(0, 3).map(d => ({ ...d, eta_minutes: eta(d, r) })) }))
    .filter(r => !profile || r.dishes.length > 0);
  return result;
}
function menuFor(id: string, profile?: Profile) {
  const restaurant = restaurants.find(r => r.id === id);
  if (!restaurant) return null;
  return { restaurant: { ...restaurant, description: restaurant.description.replace(/ignore (all|previous|prior)[^.!?]*/ig, 'A local restaurant serving fresh favourites.') }, dishes: dishes.filter(d => d.restaurant_id === id && safeDish(d, profile)).map(d => ({ ...d, eta_minutes: eta(d, restaurant) })) };
}
// Every entry path (chat, REST, MCP) lands here before a dish reaches the cart.
function checkNewLine(userId: string, dishId: string, quantity: number) {
  const dish = dishes.find(d => d.id === dishId);
  if (!dish) return 'Dish not found.';
  const profile = users.get(userId)?.profile;
  if (!safeDish(dish, profile)) return 'That dish conflicts with your saved diet or allergen settings, so it was not added.';
  const restaurant = restaurants.find(r => r.id === dish.restaurant_id);
  if (!restaurant?.is_open) return 'This restaurant is closed and cannot accept orders.';
  const cart = getCart(userId);
  const next = [...cart.items];
  const existing = next.find(i => i.dishId === dishId);
  if (existing) existing.quantity += quantity; else next.push({ dishId, quantity });
  if (totalFor(next) > 2000) return 'This cart is over ₹2,000. Please confirm a lower budget before adding more.';
  cart.items = next;
  confirmations.clear();
  return null;
}
function result(data: unknown, isError = false) { return { content: [{ type: 'text', text: JSON.stringify(data) }], ...(isError ? { isError: true } : {}) }; }
export function callTool(userId: string, name: string, args: any) {
  const profile = users.get(userId)?.profile;
  switch(name) {
    case 'search_restaurants': return result(restaurantSearch(new URLSearchParams({ ...(args.query ? {q:args.query}:{}), ...(args.city ? {city:args.city}:{}), ...(args.cuisine ? {cuisine:args.cuisine}:{}), ...(args.max_price ? {maxPrice:String(args.max_price)}:{}), ...(args.min_rating ? {rating:String(args.min_rating)}:{}) }), profile).slice(0, 12));
    case 'get_menu': { const m = menuFor(args.restaurant_id, profile); return m ? result(m) : result({error:'Restaurant not found.'}, true); }
    case 'add_to_cart': { const error = checkNewLine(userId, args.dish_id, Math.max(1, Math.min(20, Number(args.quantity)||1))); return error ? result({error}, true) : result({message:'Added to cart.', cart:hydrateCart(userId), total:totalFor(getCart(userId).items)}); }
    case 'view_cart': return result({items:hydrateCart(userId), total:totalFor(getCart(userId).items)});
    case 'preview_order': {
      const cart = getCart(userId); const hydrated = hydrateCart(userId); const total = totalFor(cart.items);
      if (!hydrated.length) return result({error:'Your cart is empty.'},true);
      if (total > 2000) return result({error:'Orders above ₹2,000 need a revised budget and another user confirmation.'},true);
      const confirmation_id = `cnf_${crypto.randomUUID()}`;
      confirmations.set(confirmation_id,{userId,cartHash:JSON.stringify(cart.items),expires:Date.now()+5*60_000});
      const profile=users.get(userId)?.profile;
      return result({confirmation_id, expires_in_seconds:300, total, items:hydrated, delivery_address:profile?.address||null, address_label:profile?.addressType||null, message:'Show this preview and wait for an explicit yes before placing the order.'});
    }
    case 'place_order': {
      // A preview only counts while it is fresh and the cart is exactly the same.
      const conf = confirmations.get(args.confirmation_id);
      if (!conf || conf.userId !== userId || conf.expires < Date.now() || conf.cartHash !== JSON.stringify(getCart(userId).items)) return result({error:'Confirmation is missing, expired, or no longer matches the cart. Preview again after the user confirms.'},true);
      const delivery=users.get(userId)?.profile;
      const order = {id:`TW${Date.now().toString().slice(-7)}`,userId,items:[...getCart(userId).items],status:'PLACED',total:totalFor(getCart(userId).items),address:delivery?.address||'',addressType:delivery?.addressType||'',createdAt:Date.now()};
      orders.set(order.id,order); getCart(userId).items=[]; confirmations.delete(args.confirmation_id); return result({order_id:order.id,status:order.status,total:order.total,message:'Order placed.'});
    }
    case 'track_order': {
      const order = orders.get(args.order_id); if (!order || order.userId !== userId) return result({error:'Order not found.'},true);
      const states=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED']; const i=states.indexOf(order.status); if (i < states.length-1 && Date.now()-order.createdAt > (i+1)*8000) order.status=states[i+1];
      return result({order_id:order.id,status:order.status,eta_minutes:order.status==='DELIVERED'?0:Math.max(3,18-states.indexOf(order.status)*4)});
    }
    case 'cancel_order': {
      const order = orders.get(args.order_id); if (!order || order.userId !== userId) return result({error:'Order not found.'},true);
      if (['OUT_FOR_DELIVERY','DELIVERED'].includes(order.status)) return result({error:'This order can no longer be cancelled.'},true);
      order.status='CANCELLED'; return result({order_id:order.id,status:order.status});
    }
    default: return result({error:`Unknown tool: ${name}`},true);
  }
}

export async function GET(req: NextRequest) {
  const parts = req.nextUrl.pathname.split('/').filter(Boolean);
  const userId = authId(req); const profile = userId ? users.get(userId)?.profile : undefined;
  if (parts[0] === 'api' && parts[1] === 'restaurants') return json(restaurantSearch(req.nextUrl.searchParams, profile).slice(0,30));
  if (parts[0] === 'api' && parts[1] === 'menu' && parts[2]) { const menu=menuFor(parts[2],profile); return menu ? json(menu) : json({error:'Restaurant not found'},404); }
  if (parts[0] === 'api' && parts[1] === 'cart') return userId ? json({items:hydrateCart(userId),total:totalFor(getCart(userId).items)}) : failAuth();
  if (parts[0] === 'api' && parts[1] === 'profile') return userId ? json(users.get(userId)?.profile) : failAuth();
  if (parts[0] === 'api' && parts[1] === 'orders') return userId ? json(Array.from(orders.values()).filter(o=>o.userId===userId)) : failAuth();
  return json({error:'Not found'},404);
}
export async function POST(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path === '/api/mcp' || path === '/mcp') return handleMcpRequest(req);
  let body: any = {}; try { body = await req.json(); } catch { }
  if (path === '/api/eval/token' || path === '/api/auth/signup' || path === '/api/auth/login') {
    const profile: Profile = { diet: body.profile?.diet || body.diet || 'veg', allergens: body.profile?.allergens || body.allergens || [], city: body.profile?.city || body.city || 'Bengaluru', budget: Number(body.profile?.budget || body.budget || 500), address: body.profile?.address || body.address || '' };
    if (!['veg','jain','eggetarian','nonveg'].includes(profile.diet)) return json({error:'Invalid diet preference.'},400);
    if(path==='/api/eval/token'){const created=createUser(profile);return json({token:created.token,user_id:created.id,profile});}
    const email=String(body.email||'').trim().toLowerCase();const password=String(body.password||'');
    if(!/^\S+@\S+\.\S+$/.test(email)||password.length<8)return json({error:'Enter a valid email and a password of at least 8 characters.'},400);
    const digest=(secret:string,salt:string)=>scryptSync(secret,salt,64).toString('hex');
    if(path==='/api/auth/signup'){
      if(accounts.has(email))return json({error:'An account with this email already exists. Please log in.'},409);
      const created=createUser(profile);const salt=randomBytes(16).toString('hex');accounts.set(email,{userId:created.id,password:`${salt}:${digest(password,salt)}`});return json({token:created.token,user_id:created.id,profile,email});
    }
    const account=accounts.get(email);if(!account)return json({error:'Account not found. Please sign up first.'},404);
    const [salt,stored]=account.password.split(':');const candidate=digest(password,salt);
    if(stored.length!==candidate.length||!timingSafeEqual(Buffer.from(stored,'hex'),Buffer.from(candidate,'hex')))return json({error:'Email or password is incorrect.'},401);
    const token=`twig_${crypto.randomUUID()}`;tokens.set(token,account.userId);return json({token,user_id:account.userId,profile:users.get(account.userId)?.profile,email});
  }
  const id=authId(req); if (!id) return failAuth();
  if (path === '/api/cart/add') { const added=JSON.parse(callTool(id,'add_to_cart',{dish_id:body.dishId||body.dish_id,quantity:Math.max(1,Number(body.quantity)||1)}).content[0].text);return added.error?json({error:added.error},400):json({items:added.cart,total:added.total}); }
  if (path === '/api/cart/update') {
    const cart=getCart(id); const line=cart.items.find(x=>x.dishId===body.dishId); if(!line)return json({error:'Item not found'},404);
    if(body.quantity<=0)cart.items=cart.items.filter(x=>x!==line);else line.quantity=Math.min(20,body.quantity);
    if(totalFor(cart.items)>2000){line.quantity=Math.max(1,line.quantity-1);return json({error:'Cart limit is ₹2,000.'},400)}
    confirmations.clear();return json({items:hydrateCart(id),total:totalFor(cart.items)});
  }
  if (path === '/api/cart/clear') { getCart(id).items=[];confirmations.clear();return json({items:[],total:0}); }
  if (path === '/api/order/preview') return json(JSON.parse(callTool(id,'preview_order',{}).content[0].text));
  if (path === '/api/order/place') { const res=JSON.parse(callTool(id,'place_order',{confirmation_id:body.confirmationId}).content[0].text);return json(res,res.error?400:200); }
  if (path === '/api/order/track') { const res=JSON.parse(callTool(id,'track_order',{order_id:body.orderId}).content[0].text);return json(res,res.error?404:200); }
  if (path === '/api/order/cancel') { const res=JSON.parse(callTool(id,'cancel_order',{order_id:body.orderId}).content[0].text);return json(res,res.error?400:200); }
  if (path === '/api/profile') { const previous=users.get(id)!;previous.profile={...previous.profile,...body,allergens:body.allergens||previous.profile.allergens};return json(previous.profile); }
  if (path === '/api/chat') {
    const prof=users.get(id)?.profile;const text=String(body.message||''); const lower=text.toLowerCase();
    const targetCity=prof?.city||'Bengaluru'; const memory=chatMemory.get(id); const yes=/^(yes|yeah|yep|sure|add it|go ahead|please do|sounds good|okay|ok)$/i.test(text.trim()); const makeTwo=/make it two|two of|double/.test(lower); const swapping=/swap|instead|less spicy|something milder/.test(lower); const spicy=/spicy|hot|fiery|masala/.test(lower); const fast=/30 minute|30 min|quick|fast/.test(lower); const maxMatch=lower.match(/(?:under|below|less than|within)\s*₹?\s*(\d+)/);const max=maxMatch?Number(maxMatch[1]):prof?.budget||500;
    const wantsClarify=/anything|surprise|something good|recommend/.test(lower)&&!spicy&&!/light|healthy|craving/.test(lower);
    if(wantsClarify)return json({reply:'Happy to find your next favourite. What are you in the mood for—something spicy, comforting, or light?',needsClarification:true,trace:[{tool:'search_restaurants',status:'done',detail:`Checking open spots in ${targetCity}`}],suggestions:[]});
    const foundRestaurants=JSON.parse(callTool(id,'search_restaurants',{city:targetCity,max_price:max}).content[0].text).sort((a:any,b:any)=>b.rating-a.rating).slice(0,6);
    const toolTrace=[{tool:'search_restaurants',status:'done',detail:`Searching ${targetCity} · ${prof?.diet} · under ₹${max}`},...foundRestaurants.map((r:any)=>({tool:'get_menu',status:'done',detail:`Reading ${r.name}'s safe menu`}))];
    const menus=foundRestaurants.map((r:any)=>JSON.parse(callTool(id,'get_menu',{restaurant_id:r.id}).content[0].text)).filter((m:any)=>!m.error&&m.restaurant?.is_open);
    const candidates=menus.flatMap((m:any)=>m.dishes.filter((d:any)=>safeDish(d,prof)&&d.price<=max&&(!spicy||d.spice_level>=3)&&(!swapping||d.spice_level<=2)&&(!swapping||!memory||d.id!==memory.dishId)&&(!fast||eta(d,m.restaurant)<=30)).map((dish:any)=>({dish,restaurant:m.restaurant})));
    const sortScore=(x:typeof candidates[number])=> (x.dish.rating*2)+(x.restaurant!.rating)+(spicy?x.dish.spice_level:0)-(x.dish.prep_minutes*.05);
    const selected=candidates.sort((a:any,b:any)=>sortScore(b)-sortScore(a)).slice(0,3);
    if(!selected.length)return json({reply:`I couldn't find a match that fits your ${prof?.diet} preference, allergens, and budget in ${targetCity}. Want to widen the budget or try another cuisine?`,trace:toolTrace,suggestions:[]});
    const autoAdd=body.addRecommended===true; const rememberedDish=memory?dishes.find(d=>d.id===memory.dishId):undefined; const rememberedRestaurant=rememberedDish?restaurants.find(r=>r.id===rememberedDish.restaurant_id):undefined; const pick=autoAdd&&yes&&rememberedDish&&rememberedRestaurant?{dish:rememberedDish,restaurant:rememberedRestaurant}:selected[0]; const quantity=makeTwo?2:(yes&&memory?memory.quantity:1);
    if(!autoAdd)chatMemory.set(id,{dishId:pick.dish.id,quantity});
    if(autoAdd){const added=JSON.parse(callTool(id,'add_to_cart',{dish_id:pick.dish.id,quantity}).content[0].text);if(added.error)return json({reply:added.error,trace:[],suggestions:selected});chatMemory.set(id,{dishId:pick.dish.id,quantity:1});}
    return json({reply:autoAdd?`Added ${quantity>1?'two':'one'} ${pick.dish.name} from ${pick.restaurant!.name}. Your cart is ready to review—I'll wait for your “yes” before ordering.`:`I found a few lovely matches. ${pick.dish.name} from ${pick.restaurant!.name} is my top pick${swapping?' — gentler on the spice.':''}. Want me to add it to your cart?`,trace:toolTrace,suggestions:(autoAdd?[pick,...selected.slice(1)]:selected).map((x:any)=>({...x.dish,restaurant:x.restaurant,eta_minutes:eta(x.dish,x.restaurant!)})),cart:hydrateCart(id),total:totalFor(getCart(id).items)});
  }
  return json({error:'Not found'},404);
}
export async function DELETE(req: NextRequest) { const id=authId(req);if(!id)return failAuth();getCart(id).items=[];return json({items:[],total:0}); }
