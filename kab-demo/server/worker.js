/* K.A.B cosmetics — order server for Cloudflare Workers (free plan).

   Stores orders and admin settings in a KV namespace bound as KAB, and sends every new
   order to the shop's Telegram through a bot. Secrets live in Cloudflare, never in this file:
     BOT_TOKEN  — token from @BotFather
     ADMIN_PIN  — PIN for the admin panel and for linking Telegram (defaults to 1234)
     OWNER_PIN  — the developer's PIN for the catalogue page (tovar.html); without it nobody can change products

   Routes
     GET    /                    health check
     GET    /settings            the catalogue {custom: [products]} (public)
     PUT    /settings            save it                           (OWNER_PIN)
     GET    /owner               check the OWNER_PIN               (OWNER_PIN)
     POST   /img                 upload a product photo {data: base64 JPEG}, returns {url}  (OWNER_PIN)
     GET    /img/:id             the photo
     DELETE /img/:id             delete a photo                    (OWNER_PIN)
     POST   /order               place an order (delivery priced by distance), notify Telegram
     POST   /order/:no/paid      mark a demo online payment as paid
     GET    /orders              list orders                       (PIN)
     PATCH  /orders/:no          change status {status}            (PIN)
     DELETE /orders              wipe demo orders                  (PIN)
     GET    /reviews             approved product reviews (public)
     POST   /review              leave a review; it waits for approval, Telegram is notified
     GET    /reviews/all         every review, approved or waiting  (PIN)
     PATCH  /reviews/:id         approve or hide {ok}               (PIN)
     DELETE /reviews/:id         delete a review                    (PIN)
     GET    /init?pin=…          connect the bot (sets the webhook) and show the link to subscribe
     POST   /tg                  Telegram webhook ("/start <PIN>" subscribes a chat)
*/

const STATUS = { new: 'Новый', paid: 'Оплачен', packing: 'Собирается', shipping: 'В пути', done: 'Выполнен', cancelled: 'Отменён' };
const ZONES = { courier: 'Доставка курьером', pickup: 'Самовывоз: Chirchiq bozor' };
// delivery = BASE + PER_KM for every started kilometre from the shop (straight line); keep in sync with KAB.delivery in data.js
const SHOP = { lat: 41.4689, lng: 69.5822 }, BASE = 7000, PER_KM = 5000;
const MAX_IMG = 400 * 1024;
const PAYS = { payme: 'Payme', click: 'Click', uzum: 'Uzum Bank', cash: 'Наличными при получении', card: 'Переводом на карту' };
const MAX_ORDERS = 500, MAX_REVIEWS = 1000, MAX_WAITING = 100;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,X-Pin',
  'Access-Control-Max-Age': '86400'
};
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors } });
const fail = (msg, status = 400) => json({ error: msg }, status);
const pinOf = env => String(env.ADMIN_PIN || '1234');
const authed = (req, env) => req.headers.get('X-Pin') === pinOf(env);
const owner = (req, env) => !!env.OWNER_PIN && req.headers.get('X-Pin') === String(env.OWNER_PIN);
const kmTo = (lat, lng) => {
  const R = 6371, r = x => x * Math.PI / 180, a = Math.sin(r(lat - SHOP.lat) / 2) ** 2 + Math.cos(r(SHOP.lat)) * Math.cos(r(lat)) * Math.sin(r(lng - SHOP.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};
const shipFor = km => BASE + PER_KM * Math.ceil(km);
const esc = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const money = n => Math.round(+n || 0).toLocaleString('ru-RU').replace(/ |,/g, ' ') + ' сум';
const str = (v, max) => String(v ?? '').trim().slice(0, max);
// Telegram only accepts A-Z a-z 0-9 _ - in the webhook secret
const hookSecret = env => String(env.BOT_TOKEN || '').split(':')[1]?.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'none';

async function getJSON(env, key, fallback){ return (await env.KAB.get(key, 'json')) ?? fallback; }
const putJSON = (env, key, value) => env.KAB.put(key, JSON.stringify(value));

async function tg(env, method, body){
  if (!env.BOT_TOKEN) return { ok: false, description: 'BOT_TOKEN is not set' };
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json();
  } catch (e) { return { ok: false, description: 'Telegram is unreachable: ' + e.message }; }
}
// a Telegram hiccup must never lose an order, so failures here are swallowed
async function notify(env, text){
  try {
    const chats = await getJSON(env, 'chats', []);
    await Promise.all(chats.map(chat_id => tg(env, 'sendMessage', { chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true }).catch(() => null)));
  } catch (e) {}
}
function orderText(o, title){
  const paid = ['paid', 'packing', 'shipping', 'done'].includes(o.status);
  return [`🛍 <b>${title} #${o.no}</b>${paid ? ' — ✅ оплачен' : ''}`,
    `👤 ${esc(o.name)}, ${esc(o.phone)}`,
    `📍 ${esc(ZONES[o.zone] || o.zone)}${o.km ? ` (${o.km} км)` : ''}${o.address ? ', ' + esc(o.address) : ''}`,
    o.lat ? `🗺 https://maps.google.com/?q=${o.lat},${o.lng}` : '',
    ...o.items.map(i => `• ${esc(i.name)} × ${i.q} — ${money(i.price * i.q)}`),
    `🚚 Доставка: ${o.ship ? money(o.ship) : 'бесплатно'}`,
    `💰 <b>Итого: ${money(o.total)}</b> · ${esc(PAYS[o.pay] || o.pay)}`,
    o.comment ? `💬 ${esc(o.comment)}` : ''].filter(Boolean).join('\n');
}

// prices and delivery come from the server's catalogue and the customer's location, never from the browser
function cleanOrder(b, catalog){
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map(i => {
    const p = catalog.find(x => x.id === +i.id);
    if (!p || p.hidden) throw new Error('product is no longer sold');
    // a product with volumes (30 / 50 / 100 ml) is priced by the chosen one
    const vs = Array.isArray(p.variants) && p.variants.length ? p.variants : null, v = vs ? vs[+i.v] || vs[0] : null;
    return { id: p.id, q: Math.max(1, Math.min(99, +i.q || 1)), price: v ? +v.price || 0 : +p.price || 0, name: str((p.name && p.name.ru) + (v ? ' · ' + v.ru : ''), 120) };
  });
  if (!items.length) throw new Error('empty order');
  const name = str(b.name, 80), phone = str(b.phone, 30);
  if (!name || phone.replace(/\D/g, '').length < 9) throw new Error('name and phone are required');
  const zone = b.zone === 'pickup' ? 'pickup' : 'courier';
  let lat = 0, lng = 0, km = 0, ship = 0;
  if (zone === 'courier'){
    lat = +b.lat; lng = +b.lng;
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (!lat && !lng)) throw new Error('delivery location is required');
    km = Math.round(kmTo(lat, lng) * 10) / 10; ship = shipFor(km);
  }
  const sum = items.reduce((a, i) => a + i.price * i.q, 0);
  return { name, phone, zone, lat, lng, km, address: str(b.address, 200), comment: str(b.comment, 300), pay: str(b.pay, 20),
    items, sum, ship, total: sum + ship };
}

function cleanReview(b){
  const pid = +b.pid, rating = Math.round(+b.rating), name = str(b.name, 40), text = str(b.text, 600);
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('unknown product');
  if (!(rating >= 1 && rating <= 5)) throw new Error('rating must be 1–5');
  if (name.length < 2 || text.length < 5) throw new Error('name and text are required');
  return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), pid, pname: str(b.pname, 120), name, rating, text, at: Date.now(), ok: false };
}
const publicReview = ({ id, pid, name, rating, text, at }) => ({ id, pid, name, rating, text, at });

export default {
  async fetch(req, env, ctx){
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url), path = url.pathname.replace(/\/+$/, '') || '/', M = req.method;
    try {
      if (path === '/' && M === 'GET') return json({ ok: true, service: 'kab-orders', telegram: !!env.BOT_TOKEN, chats: (await getJSON(env, 'chats', [])).length });

      if (path === '/settings' && M === 'GET') return json(await getJSON(env, 'settings', null));
      if (path === '/settings' && M === 'PUT'){
        if (!owner(req, env)) return fail('wrong PIN', 401);
        const b = await req.json();
        await putJSON(env, 'settings', { custom: Array.isArray(b.custom) ? b.custom : [], at: Date.now() });
        return json({ ok: true });
      }
      if (path === '/owner' && M === 'GET') return owner(req, env) ? json({ ok: true }) : fail('wrong PIN', 401);

      if (path === '/img' && M === 'POST'){
        if (!owner(req, env)) return fail('wrong PIN', 401);
        const { data } = await req.json();
        const bytes = Uint8Array.from(atob(String(data || '')), c => c.charCodeAt(0));
        if (!bytes.length || bytes.length > MAX_IMG) return fail('photo must be under 400 KB');
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        await env.KAB.put('img:' + id, bytes);
        return json({ id, url: `${url.origin}/img/${id}` }, 201);
      }
      const im = path.match(/^\/img\/([a-z0-9]+)$/);
      if (im && M === 'GET'){
        const v = await env.KAB.get('img:' + im[1], 'arrayBuffer');
        if (!v) return fail('not found', 404);
        return new Response(v, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', ...cors } });
      }
      if (im && M === 'DELETE'){
        if (!owner(req, env)) return fail('wrong PIN', 401);
        await env.KAB.delete('img:' + im[1]); return json({ ok: true });
      }

      if (path === '/order' && M === 'POST'){
        const settings = await getJSON(env, 'settings', {});
        const catalog = Array.isArray(settings.custom) ? settings.custom : [];
        const o = cleanOrder(await req.json(), catalog);
        // take what was sold off the stock
        o.items.forEach(i => { const p = catalog.find(x => x.id === i.id); if (p) p.stock = Math.max(0, (+p.stock || 0) - i.q); });
        await putJSON(env, 'settings', { ...settings, custom: catalog });
        const no = (await getJSON(env, 'nextNo', 1048)); await putJSON(env, 'nextNo', no + 1);
        Object.assign(o, { no, at: Date.now(), status: 'new' });
        const orders = await getJSON(env, 'orders', []); orders.push(o); await putJSON(env, 'orders', orders.slice(-MAX_ORDERS));
        ctx.waitUntil(notify(env, orderText(o, 'Новый заказ')));
        return json(o, 201);
      }
      let m = path.match(/^\/order\/(\d+)\/paid$/);
      if (m && M === 'POST'){
        const orders = await getJSON(env, 'orders', []); const o = orders.find(x => x.no === +m[1]);
        if (!o) return fail('order not found', 404);
        if (o.status === 'new'){ o.status = 'paid'; await putJSON(env, 'orders', orders); ctx.waitUntil(notify(env, `✅ <b>Заказ #${o.no} оплачен</b> (${esc(PAYS[o.pay] || o.pay)}) — ${money(o.total)}`)); }
        return json(o);
      }

      if (path === '/orders' && M === 'GET'){ if (!authed(req, env)) return fail('wrong PIN', 401); return json(await getJSON(env, 'orders', [])); }
      if (path === '/orders' && M === 'DELETE'){ if (!authed(req, env)) return fail('wrong PIN', 401); await putJSON(env, 'orders', []); return json({ ok: true }); }
      m = path.match(/^\/orders\/(\d+)$/);
      if (m && M === 'PATCH'){
        if (!authed(req, env)) return fail('wrong PIN', 401);
        const { status } = await req.json(); if (!STATUS[status]) return fail('unknown status');
        const orders = await getJSON(env, 'orders', []); const o = orders.find(x => x.no === +m[1]);
        if (!o) return fail('order not found', 404);
        o.status = status; await putJSON(env, 'orders', orders);
        return json(o);
      }

      if (path === '/reviews' && M === 'GET') return json((await getJSON(env, 'reviews', [])).filter(r => r.ok).map(publicReview));
      if (path === '/review' && M === 'POST'){
        const r = cleanReview(await req.json());
        const reviews = await getJSON(env, 'reviews', []);
        if (reviews.filter(x => !x.ok).length >= MAX_WAITING) return fail('too many reviews waiting for approval', 429);
        reviews.push(r); await putJSON(env, 'reviews', reviews.slice(-MAX_REVIEWS));
        ctx.waitUntil(notify(env, [`⭐ <b>Новый отзыв — ждёт проверки</b>`, `${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)} ${esc(r.pname || 'товар #' + r.pid)}`,
          `👤 ${esc(r.name)}`, `💬 ${esc(r.text)}`, 'Одобрить или удалить: админ-панель → «Отзывы»'].join('\n')));
        return json({ ok: true }, 201);
      }
      if (path === '/reviews/all' && M === 'GET'){ if (!authed(req, env)) return fail('wrong PIN', 401); return json(await getJSON(env, 'reviews', [])); }
      m = path.match(/^\/reviews\/([a-z0-9]+)$/);
      if (m && (M === 'PATCH' || M === 'DELETE')){
        if (!authed(req, env)) return fail('wrong PIN', 401);
        const reviews = await getJSON(env, 'reviews', []); const r = reviews.find(x => x.id === m[1]);
        if (!r) return fail('review not found', 404);
        if (M === 'DELETE'){ await putJSON(env, 'reviews', reviews.filter(x => x !== r)); return json({ ok: true }); }
        r.ok = !!(await req.json()).ok; await putJSON(env, 'reviews', reviews);
        return json(r);
      }

      if (path === '/init' && M === 'GET'){
        if (url.searchParams.get('pin') !== pinOf(env)) return fail('add ?pin=YOUR_PIN to the link', 401);
        const hook = await tg(env, 'setWebhook', { url: `${url.origin}/tg`, secret_token: hookSecret(env), allowed_updates: ['message'] });
        const me = await tg(env, 'getMe', {});
        const link = me.ok ? `https://t.me/${me.result.username}?start=${encodeURIComponent(pinOf(env))}` : null;
        return json({ webhook: hook.ok ? 'connected' : hook.description, bot: me.ok ? '@' + me.result.username : me.description,
          next_step: link ? `Open ${link} in Telegram and press Start — orders will come to that chat. Every manager can do the same.` : 'Check BOT_TOKEN in the Worker settings.' });
      }
      if (path === '/tg' && M === 'POST'){
        if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== hookSecret(env)) return fail('forbidden', 403);
        const u = await req.json(); const msg = u.message; if (!msg || !msg.text) return json({ ok: true });
        const chat = msg.chat.id, [cmd, arg] = msg.text.trim().split(/\s+/);
        if (cmd === '/start' || cmd === '/stop'){
          let chats = await getJSON(env, 'chats', []);
          if (cmd === '/stop'){ chats = chats.filter(c => c !== chat); await putJSON(env, 'chats', chats); await tg(env, 'sendMessage', { chat_id: chat, text: 'Уведомления о заказах отключены.' }); }
          else if (arg === pinOf(env)){ if (!chats.includes(chat)) chats.push(chat); await putJSON(env, 'chats', chats); await tg(env, 'sendMessage', { chat_id: chat, text: '✅ Готово! Новые заказы K.A.B cosmetics будут приходить сюда.\nОтключить: /stop' }); }
          else await tg(env, 'sendMessage', { chat_id: chat, text: 'Это бот уведомлений K.A.B cosmetics. Чтобы получать заказы, откройте ссылку подключения из админ-панели.' });
        }
        return json({ ok: true });
      }
      return fail('not found', 404);
    } catch (e){
      return fail(e.message || 'server error', 400);
    }
  }
};
