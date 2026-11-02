/* K.A.B cosmetics — demo data shared by the store (index.html) and the admin panel (admin.html).
   Everything lives in the visitor's browser (localStorage), so orders placed in the store show up in the admin. */

const KAB = {
  shop: {
    name: "K.A.B cosmetics",
    address: { ru: "Chirchiq bozor, Чирчик", uz: "Chirchiq bozor, Chirchiq" },
    hours: "9:00–17:00",
    telegram: "Kab_cosmetics",
    instagram: "k.a.b_cosmetics"
  },

  categories: [
    { id: "perfume", ru: "Парфюм",     uz: "Atirlar" },
    { id: "care",    ru: "Уход",       uz: "Parvarish" },
    { id: "makeup",  ru: "Макияж",     uz: "Makiyaj" },
    { id: "jewelry", ru: "Бижутерия",  uz: "Zargarlik" }
  ],

  // products are added only on tovar.html (developer's PIN) and come from the server
  products: [],

  // delivery: base + perKm for every started kilometre from the shop to the customer's pin on the map
  // TODO: exact shop point from the client's map link (same numbers in server/worker.js)
  delivery: { shop: { lat: 41.4689, lng: 69.5822 }, base: 7000, perKm: 5000 },
  zones: [
    { id: "courier", ru: "Доставка курьером",         uz: "Kuryer orqali yetkazish" },
    { id: "pickup",  ru: "Самовывоз: Chirchiq bozor", uz: "Olib ketish: Chirchiq bozor", days: { ru: "9:00–17:00", uz: "9:00–17:00" } }
  ],

  payments: [
    { id: "payme", name: "Payme", online: true },
    { id: "click", name: "Click", online: true },
    { id: "uzum",  name: "Uzum Bank", online: true },
    { id: "cash",  ru: "Наличными при получении", uz: "Qabul qilganda naqd", online: false },
    { id: "card",  ru: "Переводом на карту",      uz: "Kartaga o'tkazma",    online: false }
  ],

  statuses: [
    { id: "new",       ru: "Новый",        color: "#e0789a" },
    { id: "paid",      ru: "Оплачен",      color: "#2e9e6b" },
    { id: "packing",   ru: "Собирается",   color: "#d49a2a" },
    { id: "shipping",  ru: "В пути",       color: "#3d7fd1" },
    { id: "done",      ru: "Выполнен",     color: "#6b6b6b" },
    { id: "cancelled", ru: "Отменён",      color: "#b5473a" }
  ]
};

/* ---------- money ---------- */
KAB.fmt = (n, lang = 'ru') => Math.round(n).toLocaleString('ru-RU').replace(/ |,/g, ' ') + (lang === 'uz' ? " so'm" : ' сум');

/* ---------- state kept in the browser ---------- */
KAB.KEY = 'kab_v2';
KAB.load = () => {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KAB.KEY)); } catch (e) {}
  if (!s || s.v !== 2) s = KAB.fresh();
  return s;
};
KAB.save = s => { try { localStorage.setItem(KAB.KEY, JSON.stringify(s)); } catch (e) {} };
KAB.fresh = () => ({ v: 2, custom: [], orders: [], reviews: [], nextNo: 1048 });
// products saved on tovar.html, with defaults for anything left empty
KAB.LOOK = { perfume: ['perfume', ['#f9e0e8', '#d98aa5']], care: ['jar', ['#eef4f0', '#9cc9b0']], makeup: ['lipstick', ['#f9d5dd', '#b8305f']], jewelry: ['ring', ['#fdf3ea', '#d6b06a']] };
KAB.catalog = s => (s.custom || []).map(p => {
  const look = KAB.LOOK[p.cat] || KAB.LOOK.care;
  return { art: look[0], c: look[1], sub: { ru: '', uz: '' }, desc: { ru: '', uz: '' }, ...p, price: +p.price || 0, stock: +p.stock || 0, hidden: !!p.hidden };
});

/* ---------- delivery by distance ---------- */
KAB.km = (lat, lng) => {
  const o = KAB.delivery.shop, r = x => x * Math.PI / 180;
  const a = Math.sin(r(lat - o.lat) / 2) ** 2 + Math.cos(r(o.lat)) * Math.cos(r(lat)) * Math.sin(r(lng - o.lng) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(a)) * 10) / 10;
};
KAB.shipFor = km => KAB.delivery.base + KAB.delivery.perKm * Math.ceil(km);

/* ---------- product illustrations (inline SVG, no photos needed for the demo) ---------- */
KAB.art = (type, c1, c2, id = 'a') => {
  const g = `<defs><linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    <linearGradient id="s${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="m${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b8956a"/><stop offset=".5" stop-color="#f3e2bf"/><stop offset="1" stop-color="#a7834f"/></linearGradient></defs>`;
  const shadow = `<ellipse cx="100" cy="182" rx="52" ry="7" fill="#000" opacity=".08"/>`;
  const shapes = {
    perfume: `<rect x="86" y="28" width="28" height="22" rx="4" fill="url(#m${id})"/><rect x="92" y="48" width="16" height="10" fill="#d9cdb8"/>
      <rect x="58" y="58" width="84" height="120" rx="16" fill="url(#g${id})"/><rect x="58" y="58" width="84" height="120" rx="16" fill="url(#s${id})"/>
      <rect x="74" y="104" width="52" height="30" rx="3" fill="#fff" opacity=".82"/><text x="100" y="124" font-family="Georgia,serif" font-size="12" text-anchor="middle" fill="#3b2b30">K.A.B</text>`,
    perfume2: `<rect x="80" y="30" width="40" height="30" rx="20" fill="url(#m${id})"/><rect x="93" y="58" width="14" height="10" fill="#cbbd9f"/>
      <circle cx="100" cy="124" r="56" fill="url(#g${id})"/><circle cx="100" cy="124" r="56" fill="url(#s${id})"/>
      <circle cx="100" cy="124" r="40" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="2"/><text x="100" y="129" font-family="Georgia,serif" font-size="13" text-anchor="middle" fill="#fff" fill-opacity=".9">K.A.B</text>`,
    jar: `<rect x="52" y="78" width="96" height="22" rx="8" fill="url(#m${id})"/><rect x="48" y="98" width="104" height="80" rx="18" fill="url(#g${id})"/>
      <rect x="48" y="98" width="104" height="80" rx="18" fill="url(#s${id})"/><rect x="66" y="124" width="68" height="28" rx="4" fill="#fff" opacity=".8"/>
      <text x="100" y="142" font-family="Georgia,serif" font-size="11" text-anchor="middle" fill="#3b2b30">K.A.B</text>`,
    serum: `<rect x="92" y="18" width="16" height="30" rx="8" fill="#2b2430"/><rect x="88" y="46" width="24" height="14" rx="3" fill="url(#m${id})"/>
      <path d="M72 70 Q72 60 82 60 L118 60 Q128 60 128 70 L128 168 Q128 178 118 178 L82 178 Q72 178 72 168Z" fill="url(#g${id})"/>
      <path d="M72 70 Q72 60 82 60 L118 60 Q128 60 128 70 L128 168 Q128 178 118 178 L82 178 Q72 178 72 168Z" fill="url(#s${id})"/>
      <rect x="80" y="110" width="40" height="34" rx="3" fill="#fff" opacity=".85"/><text x="100" y="131" font-family="Georgia,serif" font-size="11" text-anchor="middle" fill="#3b2b30">C</text>`,
    bottle: `<rect x="84" y="20" width="32" height="26" rx="5" fill="url(#m${id})"/><path d="M88 46 L112 46 L112 58 Q140 66 140 92 L140 170 Q140 180 130 180 L70 180 Q60 180 60 170 L60 92 Q60 66 88 58Z" fill="url(#g${id})"/>
      <path d="M88 46 L112 46 L112 58 Q140 66 140 92 L140 170 Q140 180 130 180 L70 180 Q60 180 60 170 L60 92 Q60 66 88 58Z" fill="url(#s${id})"/>
      <rect x="72" y="112" width="56" height="40" rx="4" fill="#fff" opacity=".82"/><text x="100" y="136" font-family="Georgia,serif" font-size="11" text-anchor="middle" fill="#3b2b30">K.A.B</text>`,
    tube: `<path d="M66 30 L134 30 L126 150 L74 150Z" fill="url(#g${id})"/><path d="M66 30 L134 30 L126 150 L74 150Z" fill="url(#s${id})"/>
      <rect x="64" y="22" width="72" height="10" rx="2" fill="#e8dcc8"/><rect x="78" y="150" width="44" height="30" rx="6" fill="url(#m${id})"/>
      <text x="100" y="86" font-family="Georgia,serif" font-size="13" text-anchor="middle" fill="#fff">SPF 50</text>`,
    lipstick: `<rect x="76" y="110" width="48" height="70" rx="6" fill="#1f1a1d"/><rect x="76" y="110" width="48" height="70" rx="6" fill="url(#s${id})"/>
      <rect x="80" y="84" width="40" height="30" rx="3" fill="url(#m${id})"/><path d="M86 84 L86 46 Q86 30 114 22 L114 84Z" fill="${c2}"/>
      <path d="M86 84 L86 46 Q86 30 114 22 L114 84Z" fill="url(#s${id})"/>`,
    tint: `<rect x="82" y="22" width="36" height="60" rx="18" fill="#1f1a1d"/><rect x="74" y="80" width="52" height="100" rx="14" fill="url(#g${id})"/>
      <rect x="74" y="80" width="52" height="100" rx="14" fill="url(#s${id})"/><text x="100" y="138" font-family="Georgia,serif" font-size="11" text-anchor="middle" fill="#fff">TINT</text>`,
    palette: `<rect x="34" y="52" width="132" height="110" rx="14" fill="#1f1a1d"/><rect x="42" y="60" width="116" height="94" rx="8" fill="#2c2528"/>
      ${['#f3d9c9', '#e7b9a0', '#c98e74', '#a06850', '#f0c2b6', '#d89a8c', '#b86f62', '#7c4a3f', '#f6e3cf', '#e2c19e', '#c7a07a', '#8d6a4e']
        .map((col, i) => `<circle cx="${58 + (i % 4) * 28}" cy="${78 + Math.floor(i / 4) * 28}" r="11" fill="${col}"/>`).join('')}`,
    foundation: `<rect x="86" y="24" width="28" height="30" rx="4" fill="#1f1a1d"/><rect x="68" y="52" width="64" height="128" rx="10" fill="url(#g${id})"/>
      <rect x="68" y="52" width="64" height="128" rx="10" fill="url(#s${id})"/><rect x="78" y="100" width="44" height="34" rx="3" fill="#fff" opacity=".7"/>
      <text x="100" y="121" font-family="Georgia,serif" font-size="10" text-anchor="middle" fill="#3b2b30">SKIN</text>`,
    mascara: `<rect x="90" y="18" width="20" height="74" rx="10" fill="url(#m${id})"/><rect x="88" y="88" width="24" height="94" rx="10" fill="${c2}"/>
      <rect x="88" y="88" width="24" height="94" rx="10" fill="url(#s${id})"/><text x="100" y="140" font-family="Georgia,serif" font-size="9" text-anchor="middle" fill="#fff" transform="rotate(-90 100 140)">VOLUME</text>`,
    necklace: `<path d="M40 40 Q100 190 160 40" fill="none" stroke="#cdbb98" stroke-width="2"/>
      ${Array.from({ length: 15 }, (_, i) => { const t = i / 14, x = 40 + 120 * t, y = 40 + 2 * (150 - 40) * t * (1 - t) * 1.0 + (1 - 4 * (t - .5) ** 2) * 18; return `<circle cx="${x}" cy="${y}" r="${i === 7 ? 13 : 8}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${i === 7 ? 13 : 8}" fill="url(#g${id})" opacity=".55"/><circle cx="${x - 2.5}" cy="${y - 2.5}" r="2.5" fill="#fff"/>`; }).join('')}`,
    earrings: `${[70, 130].map(x => `<circle cx="${x}" cy="44" r="7" fill="none" stroke="url(#m${id})" stroke-width="4"/>
      <path d="M${x} 52 Q${x - 26} 112 ${x} 150 Q${x + 26} 112 ${x} 52Z" fill="url(#m${id})"/><path d="M${x} 72 Q${x - 14} 112 ${x} 134 Q${x + 14} 112 ${x} 72Z" fill="#fff" opacity=".5"/>`).join('')}`,
    bracelet: `<ellipse cx="100" cy="110" rx="62" ry="40" fill="none" stroke="url(#m${id})" stroke-width="10" stroke-dasharray="14 5"/>
      <ellipse cx="100" cy="110" rx="62" ry="40" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="2"/>`,
    ring: `<ellipse cx="100" cy="128" rx="44" ry="44" fill="none" stroke="url(#m${id})" stroke-width="10"/>
      <path d="M100 52 L122 76 L100 98 L78 76Z" fill="#fff"/><path d="M100 52 L122 76 L100 98 L78 76Z" fill="url(#g${id})" opacity=".35"/><path d="M100 52 L111 76 L100 98Z" fill="#fff" opacity=".7"/>`,
    gift: `<rect x="44" y="82" width="112" height="96" rx="8" fill="url(#g${id})"/><rect x="40" y="66" width="120" height="26" rx="6" fill="${c2}"/>
      <rect x="92" y="66" width="16" height="112" fill="#fff" opacity=".85"/><path d="M100 66 Q76 30 66 50 Q60 66 100 66 Q140 66 134 50 Q124 30 100 66Z" fill="#fff" opacity=".9"/>`
  };
  return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${g}${shadow}${shapes[type] || shapes.jar}</svg>`;
};

/* ---------- photos (free Unsplash licence, loaded straight from images.unsplash.com) ----------
   If a photo fails to load, KAB.fail swaps it for the drawn illustration, so nothing ever shows broken. */
KAB.SCENE = {
  hero: '1487412947147-5cebf100ffc2',
  cats: { perfume: '1541643600914-78b084683601', care: '1556228578-8c89e6adf883', makeup: '1522335789203-aabd1fc54bc9', jewelry: '1515562141207-7a88fb7ce338' },
  insta: ['1522337360788-8b13dee7a37e', '1571781926291-c477ebfd024b', '1512496015851-a90fb38ba796', '1599643478518-a784e5dc4c8f', '1594035910387-fea47794261f', '1586495777744-4413f21062fa'],
  gift: '1549465220-1a8b9238cd48'
};
KAB.photo = (id, w = 600, h = w, zoom = 0) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&h=${h}&q=78` + (zoom ? `&crop=focalpoint&fp-x=.5&fp-y=.5&fp-z=${zoom}` : '');
let artSeq = 0;
// <img> for a product (p.img = the photo's address on the server), falling back to its illustration (data-* carry what to draw)
KAB.pic = (p, w = 600, zoom = 0, c2) => p.img
  ? `<img class="ph" src="${String(p.img).replace(/"/g, '')}" alt="" loading="lazy" decoding="async" onerror="KAB.fail(this)" data-t="${p.art}" data-a="${p.c[0]}" data-b="${c2 || p.c[1]}">`
  : KAB.art(p.art, p.c[0], c2 || p.c[1], 'n' + (++artSeq));
// <img> for a scene photo; on failure the box just keeps its gradient background
KAB.scene = (id, w, h, cls = 'ph') => `<img class="${cls}" src="${KAB.photo(id, w, h)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">`;
KAB.fail = img => { const d = img.dataset; img.outerHTML = KAB.art(d.t, d.a, d.b, 'x' + (++artSeq)); };

KAB.howto = {
  perfume: { ru: 'Нанесите 2–3 распыления на запястья, шею и за ушами с расстояния 15–20 см. Не растирайте — так аромат раскрывается лучше и держится дольше.',
             uz: "15–20 sm masofadan bilak, bo'yin va quloq orqasiga 2–3 marta seping. Ishqalamang — shunda atir yaxshiroq ochiladi va uzoqroq saqlanadi." },
  care:    { ru: 'Наносите на чистую кожу утром и вечером лёгкими похлопывающими движениями. Перед первым применением проверьте на небольшом участке кожи.',
             uz: "Ertalab va kechqurun toza teriga yengil urib surting. Birinchi qo'llashdan oldin terining kichik qismida sinab ko'ring." },
  makeup:  { ru: 'Наносите на подготовленную кожу после увлажняющего крема. Для стойкости зафиксируйте пудрой или спреем.',
             uz: "Namlovchi kremdan keyin tayyorlangan teriga surting. Uzoq saqlanishi uchun upa yoki sprey bilan mahkamlang." },
  jewelry: { ru: 'Храните в мешочке отдельно от других украшений. Снимайте перед душем и бассейном, избегайте контакта с парфюмом.',
             uz: "Boshqa taqinchoqlardan alohida xaltachada saqlang. Dush va basseyndan oldin yeching, atir tegishidan saqlang." }
};

/* ---------- reviews ----------
   Real reviews only: a new review waits until the owner approves it in the admin panel. */
KAB.rating = (reviews, pid) => {
  const L = reviews.filter(r => r.pid === pid);
  return { n: L.length, avg: L.length ? L.reduce((a, r) => a + r.rating, 0) / L.length : 0 };
};
KAB.stars = v => [1, 2, 3, 4, 5].map(i => `<i class="fa-solid fa-star${v >= i ? '' : v >= i - .5 ? '-half-stroke' : ''}" style="${v >= i - .5 ? '' : 'opacity:.25'}"></i>`).join('');

/* ---------- order server (Cloudflare Worker, see server/worker.js) ----------
   Empty = demo mode: orders stay in this browser only.
   Set to the Worker address, e.g. 'https://kab-orders.<name>.workers.dev', and orders from any phone
   reach the admin panel on any device and the shop's Telegram. */
KAB.API = 'https://kab-orders.lamineyamaljan.workers.dev';
KAB.call = async (path, { method = 'GET', body, pin } = {}) => {
  const r = await fetch(KAB.API.replace(/\/$/, '') + path, { method, headers: { 'Content-Type': 'application/json', ...(pin ? { 'X-Pin': pin } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error((data && data.error) || 'HTTP ' + r.status), { status: r.status });
  return data;
};
// take the catalogue saved on tovar.html from the server into a local state object
KAB.applyRemote = (S, st) => {
  if (st && Array.isArray(st.custom)) S.custom = st.custom;
  return S;
};
