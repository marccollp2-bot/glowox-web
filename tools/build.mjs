// Web estatica de chollos de belleza de Glowox (repo publico marccollp2-bot/glowox-web, GitHub Pages).
// Uso: node tools/build.mjs <carpeta data del bot glowox-cosmetica> [carpeta de salida, por defecto la raiz del repo]
// Lee los chollos publicados en el canal (data/runs.json del bot), los suma al archivo de la web
// (data/chollos.json, que nunca se borra) y regenera todas las paginas.
// Nada de secretos: solo titulo, foto, precio, fecha y NUESTRO enlace de afiliado (el mismo del canal).
// Sin dependencias: Node 20.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync, copyFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const SITE = "https://marccollp2-bot.github.io/glowox-web";
const BASE = "/glowox-web";
const TG = "https://t.me/chollo_cosmetics";
const INDEXNOW_KEY = "877c7691f450eaf01dd2dbe6ff0c9cdb"; // clave publica de IndexNow (no es un secreto: va en la web)
const ACTIVE_DAYS = 2; // publicado hoy o ayer: activo; despues, "puede haber caducado"

// Categorias de la web y de que categorias del bot salen (src/growth.mjs de glowox-cosmetica)
const CATS = {
  maquillaje: { name: "Maquillaje", bot: ["Maquillaje", "Brochas y accesorios"], words: ["maquillaje", "sombra", "pintalabios", "labial", "mascara", "pestan", "delineador", "colorete", "corrector", "base", "polvos", "brocha", "esponja de maquillaje", "cejas", "gloss", "espejo", "neceser"] },
  skincare: { name: "Skincare", bot: ["Cuidado facial"], words: ["serum", "crema", "facial", "piel", "solar", "mascarilla", "limpiador", "limpieza", "gua sha", "jade", "ojeras", "acne", "hidratante", "esponjas faciales"] },
  cabello: { name: "Cabello", bot: ["Pelo"], words: ["pelo", "cabello", "capilar", "plancha", "rizador", "secador", "alisador", "champu", "cortapelos", "peine"] },
  unas: { name: "Uñas", bot: ["Uñas"], words: ["unas", "esmalte", "manicura", "semipermanente", "lampara uv", "gel uv", "pedicura"] },
  perfumes: { name: "Perfumes y cuerpo", bot: ["Perfumes y cuerpo"], words: ["perfume", "colonia", "fragancia", "corporal", "exfoliante", "depiladora", "afeitadora", "body"] },
};
const CAT_INTRO = {
  maquillaje: "paletas de sombras, bases, labiales, máscaras de pestañas, brochas y accesorios de maquillaje",
  skincare: "sérums, cremas, limpiadores, mascarillas y herramientas para el cuidado facial",
  cabello: "planchas, secadores, rizadores, cepillos y cuidado del cabello",
  unas: "esmaltes semipermanentes, lámparas UV, uñas postizas y kits de manicura",
  perfumes: "perfumes, exfoliantes, depiladoras y cuidado corporal",
  otros: "otros productos de belleza",
};

// ---------------------------------------------------------------- utilidades
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const eur = (n) => (n == null ? "" : Number(n).toFixed(2).replace(".", ",") + " €");
const slugify = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const plain = (s) => " " + slugify(s).replace(/-/g, " ") + " ";
const fecha = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const madridToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const readJson = (f, def) => { try { return JSON.parse(readFileSync(f, "utf8")); } catch { return def; } };

function cut(s, max) {
  if (s.length <= max) return s;
  const c = s.slice(0, max);
  return c.slice(0, Math.max(c.lastIndexOf(" "), max * 0.6)).replace(/[\s,.;:-]+$/, "").replace(/(\s+(de|del|con|para|y|a|en|el|la|los|las|por|sin|e|o))+$/i, "");
}
function productName(t) {
  let s = String(t).replace(/\b(19|20)\d{2}\b|\bnuevo\b|\bnew\b|\boriginal\b|\bhot\b|\bsale\b/gi, " ").replace(/\s+/g, " ").trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  const comma = s.indexOf(",");
  if (comma >= 20) s = s.slice(0, comma);
  return cut(s, 60);
}

/** Solo enlaces nuestros: s.click.aliexpress.com (API de afiliados con el tracking ID de Glowox) o amazon.es con nuestro tag. */
function ownLink(link, store) {
  let u;
  try { u = new URL(link); } catch { return false; }
  if (u.protocol !== "https:") return false;
  if (store === "aliexpress") return u.hostname === "s.click.aliexpress.com" && /^\/[es]\/[A-Za-z0-9_-]+$/.test(u.pathname);
  if (store === "amazon") {
    const tag = process.env.AMAZON_AFILIADO_TAG;
    if (!tag || !/^(www\.)?amazon\.es$/.test(u.hostname)) return false;
    const tags = u.searchParams.getAll("tag");
    return tags.length === 1 && tags[0] === tag && !["ascsubtag", "creative", "creativeASIN", "linkId", "camp"].some((k) => u.searchParams.has(k));
  }
  return false;
}

function categoryFor(d) {
  for (const [k, c] of Object.entries(CATS)) if (c.bot.includes(d.cat)) return k;
  const t = plain(d.title);
  for (const [k, c] of Object.entries(CATS)) if (c.words.some((w) => t.includes(plain(w).trimEnd()))) return k;
  return "otros";
}
const catName = (k) => (k === "otros" ? "Otros" : CATS[k].name);
const catTitle = (k) => (k === "otros" ? "Otros chollos de belleza" : `Chollos de ${CATS[k].name.toLowerCase()}`);
const storeName = (s) => (s === "amazon" ? "Amazon" : "AliExpress");

// ---------------------------------------------------------------- datos
/** Chollos publicados en el canal segun el bot (data/runs.json; foto/enlace que falten, de data/queue.json). */
function fromBot(botData) {
  const queue = readJson(join(botData, "queue.json"), {});
  const byId = {};
  for (const day of Object.values(queue)) {
    for (const it of [...Object.values(day?.slots ?? {}), ...Object.values(day?.backups ?? {}).flat()]) if (it?.id) byId[`${it.store}:${it.id}`] = it;
  }
  const out = [];
  for (const r of readJson(join(botData, "runs.json"), [])) {
    if (r.status !== "ok" || r.dry || !r.id || !r.at) continue;
    const q = byId[`${r.store}:${r.id}`] ?? {};
    out.push({
      key: `${r.store}:${r.id}`, store: r.store, id: String(r.id), date: r.date, at: r.at,
      title: r.title || q.title, image: r.image || q.image, link: r.link || q.link,
      price: r.price, final: r.final ?? r.price, original: r.original ?? q.original, approx: !!r.approx,
      discount: r.discount ?? q.discount, cat: r.cat || q.kwCat || undefined,
    });
  }
  return out;
}

/** Suma lo nuevo al archivo de la web. Un producto = una pagina (URL estable); si se repite, se actualiza. */
function merge(archive, fresh) {
  const map = new Map(archive.map((d) => [d.key, d]));
  for (const d of fresh) {
    if (!d.title || !d.image || !d.link || d.final == null || !ownLink(d.link, d.store)) continue; // solo enlaces nuestros
    const old = map.get(d.key);
    if (old && old.at >= d.at) continue;
    map.set(d.key, { ...old, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)), first: old?.first ?? d.date });
  }
  return [...map.values()].sort((a, b) => b.at.localeCompare(a.at));
}

// ---------------------------------------------------------------- html
const ICON_TG = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M21.4 3.6 2.9 10.7c-1.3.5-1.2 1.2-.2 1.5l4.7 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.4l2.3-2.2 4.7 3.5c.9.5 1.5.2 1.7-.8l3.1-14.5c.3-1.3-.5-1.9-1.4-1.6ZM9.6 14.1l8.6-7.7c.4-.3-.1-.5-.6-.2L7.9 13l-.1.1 1.7 5.2.1-4.2Z"/></svg>`;
const ICON_OUT = `<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11 11 5M6 5h5v5"/></svg>`;
const LOGO = `<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2c.6 3.9 2.3 6.2 6.2 7-3.9.8-5.6 3.1-6.2 7-.6-3.9-2.3-6.2-6.2-7C9.7 8.2 11.4 5.9 12 2Zm6.5 11.5c.3 1.9 1.1 3 3 3.4-1.9.4-2.7 1.5-3 3.4-.3-1.9-1.1-3-3-3.4 1.9-.4 2.7-1.5 3-3.4Z"/></svg>`;
const tgButton = (label, cls = "tg") => `<a class="${cls}" href="${TG}" rel="noopener">${ICON_TG}<span>${label}</span></a>`;
const catKeys = () => Object.keys(CATS);

function page({ path, title, description, image, body, jsonld, type = "website", noindex = false }) {
  const url = SITE + path;
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? `<meta name="robots" content="noindex">` : `<link rel="canonical" href="${esc(url)}">`}
<meta name="theme-color" content="#d6336c">
<link rel="icon" href="${BASE}/assets/favicon.svg" type="image/svg+xml">
<meta property="og:type" content="${type}"><meta property="og:site_name" content="Glowox"><meta property="og:locale" content="es_ES">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">${image ? `<meta property="og:image" content="${esc(image)}">` : ""}
<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">
<link rel="preload" href="${BASE}/assets/fonts/archivo-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${BASE}/assets/style.css">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>` : ""}
</head><body>
<header class="site-head"><div class="wrap top"><a class="logo" href="${BASE}/">${LOGO}<span class="wm">Glow<b>ox</b></span></a>
<nav class="nav" aria-label="Categorías">${catKeys().map((k) => `<a href="${BASE}/categoria/${k}/">${esc(CATS[k].name)}</a>`).join("")}<a href="${BASE}/chollos/">Todos</a></nav>
${tgButton("Únete en Telegram")}</div></header>
<main>${body}</main>
<footer class="site-foot"><div class="wrap">
<p><strong>Enlaces de afiliado:</strong> Glowox participa en los programas de afiliados de AliExpress y Amazon (Amazon EU). Si compras a través de nuestros enlaces podemos recibir una comisión, sin coste extra para ti. Como Afiliado de Amazon, obtenemos ingresos por las compras adscritas que cumplen los requisitos aplicables.</p>
<p><strong>Aviso legal:</strong> precios y disponibilidad comprobados al publicar el chollo; pueden cambiar en cualquier momento. El precio final aproximado incluye IVA, envío y aranceles estimados a España. La compra se hace en la tienda correspondiente, que es la responsable de la venta. Glowox no vende productos.</p>
<p>Chollos de belleza nuevos cada día en el canal de Telegram <a href="${TG}" rel="noopener">@chollo_cosmetics</a>.</p>
</div></footer></body></html>
`;
}

const isActive = (d, today) => d.date >= addDays(today, -(ACTIVE_DAYS - 1));
const dealPath = (d) => `/chollo/${slugify(productName(d.title)).slice(0, 70).replace(/-$/, "")}-${slugify(d.id)}/`;

function ticket(d, { big = false, ended = false } = {}) {
  return `<div class="ticket${big ? " big" : ""}${ended ? " is-ended" : ""}"><span class="price">${eur(d.final)}</span>${d.original > d.final ? `<s class="old"><span class="sr">Antes </span>${eur(d.original)}</s>` : ""}${d.discount ? `<span class="off">-${d.discount}%</span>` : ""}</div>`;
}

function card(d, today, hl = "h3") {
  const on = isActive(d, today);
  return `<a class="card${on ? "" : " ended"}" href="${BASE}${dealPath(d)}">
<div class="ph"><img src="${esc(d.image)}" alt="${esc(productName(d.title))}" loading="lazy" referrerpolicy="no-referrer" width="400" height="400">${d.discount ? `<span class="badge">-${d.discount}%</span>` : ""}</div>
<div class="b"><${hl} class="t">${esc(productName(d.title))}</${hl}>
${ticket(d)}
<div class="meta">${on ? `${esc(catName(categoryFor(d)))} · ${fecha(d.date)}` : `<span class="tag-ended">Puede haber caducado</span>`}</div></div></a>`;
}
const grid = (list, today, hl) => `<div class="grid">${list.map((d) => card(d, today, hl)).join("\n")}</div>`;
const joinBox = `<div class="box"><p><strong>¿Quieres los chollos de belleza al momento?</strong> En el canal de Telegram publicamos varios chollos al día, revisados uno a uno, con el precio final real.</p>${tgButton("Únete a Glowox en Telegram")}</div>`;
const hero = (h1, intro) => `<section class="hero"><div class="wrap hero-in"><h1>${esc(h1)}</h1>
<div class="hero-act"><p>${esc(intro)}</p>${tgButton("Únete a Glowox en Telegram", "tg big")}</div></div></section>`;

function describe(d) {
  const name = productName(d.title);
  const store = storeName(d.store);
  const cat = categoryFor(d);
  const parts = [`${name} en oferta en ${store} por ${eur(d.final)}${d.approx ? " aproximadamente" : ""} con IVA y envío a España`];
  if (d.original > d.final) parts.push(`antes costaba ${eur(d.original)}${d.discount ? `, un ${d.discount} % menos` : ""}`);
  return `${parts.join("; ")}. Lo encontramos buscando chollos de ${cat === "otros" ? "belleza" : CATS[cat].name.toLowerCase()} con descuento real, buenas valoraciones y muchas ventas, y lo publicamos en el canal de Telegram de Glowox el ${fecha(d.date)}.`;
}

function dealPage(d, today) {
  const name = productName(d.title);
  const on = isActive(d, today);
  const store = storeName(d.store);
  const cat = categoryFor(d);
  const title = `${name} por ${eur(d.final)}${d.discount ? ` (-${d.discount}%)` : ""} – chollo ${store} | Glowox`;
  const description = `${name} a ${eur(d.final)}${d.approx ? " aprox." : ""} con IVA y envío${d.discount ? ` (-${d.discount}%)` : ""} en ${store}. Chollo de belleza publicado el ${fecha(d.date)} en el canal de Telegram de Glowox.`;
  const jsonld = [{
    "@context": "https://schema.org", "@type": "Product", name, image: [d.image], description: d.title, category: catName(cat),
    offers: {
      "@type": "Offer", url: SITE + dealPath(d), priceCurrency: "EUR", price: Number(d.final).toFixed(2),
      availability: on ? "https://schema.org/InStock" : "https://schema.org/Discontinued",
      ...(on ? { priceValidUntil: addDays(d.date, ACTIVE_DAYS) } : {}),
      seller: { "@type": "Organization", name: store },
    },
  }, {
    "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Inicio", item: SITE + "/" },
      { "@type": "ListItem", position: 2, name: catTitle(cat), item: `${SITE}/categoria/${cat}/` },
      { "@type": "ListItem", position: 3, name },
    ],
  }];
  const body = `<div class="wrap"><p class="crumbs"><a href="${BASE}/">Inicio</a> › <a href="${BASE}/categoria/${cat}/">${esc(catTitle(cat))}</a></p>
<article class="deal${on ? "" : " ended-deal"}">
<div class="ph"><img src="${esc(d.image)}" alt="${esc(name)}" referrerpolicy="no-referrer" width="800" height="800"></div>
<div><h1>${esc(name)} por ${eur(d.final)}</h1>
${on ? "" : `<p class="ended-msg"><span class="tag-ended">Puede haber caducado</span> Este chollo se publicó hace más de ${ACTIVE_DAYS} días: es posible que el precio haya cambiado o que la oferta ya no esté activa.</p>`}
${ticket(d, { big: true, ended: !on })}
<p class="note">${d.store === "aliexpress" ? `Precio final${d.approx ? " aproximado" : ""} a España con IVA, envío y aranceles incluidos. ` : ""}Precio en la tienda al publicar: ${eur(d.price)}. Tienda: ${store}. Publicado el ${fecha(d.date)}.</p>
<a class="buy${on ? "" : " ended-buy"}" href="${esc(d.link)}" rel="sponsored nofollow noopener" target="_blank"><span>${on ? "Ver oferta" : "Ver oferta (puede haber caducado)"}</span>${ICON_OUT}</a>
<p class="aff">Enlace de afiliado: si compras, Glowox puede recibir una comisión sin coste extra para ti.</p>
<p class="desc">${esc(describe(d))}</p>
<p class="full-title">${esc(d.title)}</p>
${joinBox}
</div></article></div>`;
  return page({ path: dealPath(d), title, description, image: d.image, body, jsonld, type: "product" });
}

function listPage({ path, title, h1, intro, list, today, empty }) {
  const jsonld = { "@context": "https://schema.org", "@type": "ItemList", itemListElement: list.slice(0, 30).map((d, i) => ({ "@type": "ListItem", position: i + 1, url: SITE + dealPath(d), name: productName(d.title) })) };
  const body = `${hero(h1, intro)}
<div class="wrap sec">${list.length ? grid(list, today, "h2") : `<p class="empty">${esc(empty)} <a href="${TG}" rel="noopener">Síguenos en Telegram</a> para no perderte ninguno.</p>`}</div>`;
  return page({ path, title, description: intro, image: list[0]?.image, body, jsonld });
}

const catNav = (all) => `<nav class="cats" aria-label="Chollos por categoría">${catKeys().map((k) => `<a href="${BASE}/categoria/${k}/">${esc(catTitle(k))}</a>`).join("")}${all.some((d) => categoryFor(d) === "otros") ? `<a href="${BASE}/categoria/otros/">${esc(catTitle("otros"))}</a>` : ""}</nav>`;

function homePage(all, today) {
  const hoy = all.filter((d) => d.date === today);
  const semana = all.filter((d) => d.date < today && d.date >= addDays(today, -6));
  const antes = all.filter((d) => d.date < addDays(today, -6)).slice(0, 24);
  const latest = hoy.length ? [] : all.slice(0, 12).filter((d) => !semana.includes(d));
  const body = `${hero("Chollos de belleza de hoy en AliExpress y Amazon", "Maquillaje, skincare, cabello, uñas y perfumes con descuento real. Revisamos cada chollo uno a uno y te damos el precio final a España con IVA, envío y aranceles. Lo primero sale en Telegram.")}
<section class="wrap sec"><h2>Chollos de hoy</h2>${hoy.length ? grid(hoy, today) : `<p class="empty">Los chollos de hoy salen a las 7:30, 10:30, 19:30 y 20:30. <a href="${TG}" rel="noopener">Síguelos en Telegram</a> para verlos al momento.</p>${latest.length ? grid(latest, today) : ""}`}</section>
${semana.length ? `<section class="wrap sec"><h2>Chollos de esta semana</h2>${grid(semana, today)}</section>` : ""}
${antes.length ? `<section class="wrap sec"><h2>Anteriores</h2>${grid(antes, today)}<p class="more"><a href="${BASE}/chollos/">Ver todos los chollos</a></p></section>` : ""}
<section class="wrap sec"><h2>Chollos por categoría</h2>${catNav(all)}</section>
<section class="wrap sec">${joinBox}</section>`;
  const jsonld = { "@context": "https://schema.org", "@type": "WebSite", name: "Glowox", url: SITE + "/", inLanguage: "es-ES", description: "Chollos diarios de belleza y cosmética en AliExpress y Amazon con precio final a España." };
  return page({ path: "/", title: "Glowox – Chollos de belleza y cosmética de hoy (AliExpress y Amazon)", description: "Chollos diarios de maquillaje, skincare, cabello, uñas y perfumes en AliExpress y Amazon, revisados uno a uno, con precio final a España. Únete al canal de Telegram @chollo_cosmetics.", image: all[0]?.image, body, jsonld });
}

// ---------------------------------------------------------------- generar
function write(root, rel, content) {
  const f = join(root, rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, content);
}

export function build(botData, out, today = madridToday()) {
  const archFile = join(out, "data", "chollos.json");
  const archive = readJson(archFile, []);
  const all = merge(archive, fromBot(botData));
  for (const dir of ["chollo", "categoria", "chollos", "assets"]) rmSync(join(out, dir), { recursive: true, force: true });
  write(out, "data/chollos.json", JSON.stringify(all, null, 1) + "\n");
  const assets = join(HERE, "assets");
  for (const f of readdirSync(assets, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const src = join(f.parentPath ?? f.path, f.name);
    const rel = src.slice(assets.length + 1);
    mkdirSync(dirname(join(out, "assets", rel)), { recursive: true });
    copyFileSync(src, join(out, "assets", rel));
  }
  write(out, ".nojekyll", "");
  write(out, `${INDEXNOW_KEY}.txt`, INDEXNOW_KEY);
  write(out, "index.html", homePage(all, today));
  for (const d of all) write(out, dealPath(d).slice(1) + "index.html", dealPage(d, today));
  const cats = [...catKeys(), "otros"];
  const used = cats.filter((k) => k !== "otros" || all.some((d) => categoryFor(d) === k));
  for (const k of used) {
    const list = all.filter((d) => categoryFor(d) === k);
    write(out, `categoria/${k}/index.html`, listPage({ path: `/categoria/${k}/`, title: `${catTitle(k)} hoy – AliExpress y Amazon | Glowox`, h1: catTitle(k), intro: `Los mejores chollos de ${CAT_INTRO[k]} en AliExpress y Amazon, con precio final a España. Nuevos cada día en Telegram.`, list, today, empty: "Pronto habrá chollos en esta categoría." }));
  }
  write(out, "chollos/index.html", listPage({ path: "/chollos/", title: "Todos los chollos de belleza de Glowox – AliExpress y Amazon", h1: "Todos los chollos de belleza", intro: "Archivo de todos los chollos de belleza y cosmética publicados en el canal de Telegram de Glowox.", list: all, today, empty: "Aún no hay chollos." }));
  write(out, "404.html", page({ path: "/404.html", noindex: true, title: "Página no encontrada | Glowox", description: "Esta página no existe.", body: `<section class="hero"><div class="wrap hero-in"><h1>Esta página no existe</h1><div class="hero-act"><p><a href="${BASE}/">Ver los chollos de belleza de hoy</a></p>${tgButton("Únete a Glowox en Telegram", "tg big")}</div></div></section>` }));
  const urls = [["/", today], ["/chollos/", all[0]?.date ?? today], ...used.map((k) => [`/categoria/${k}/`, all.find((d) => categoryFor(d) === k)?.date ?? today]), ...all.map((d) => [dealPath(d), d.date])];
  write(out, "sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([p, d]) => `<url><loc>${SITE}${p}</loc><lastmod>${d}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  write(out, "robots.txt", `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
  // URLs nuevas o cambiadas, para avisar a IndexNow (solo se envia si la web ha cambiado)
  const changed = all.filter((d) => d.date >= addDays(today, -ACTIVE_DAYS)).map((d) => SITE + dealPath(d));
  write(out, "data/indexnow.json", JSON.stringify({ host: new URL(SITE).host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: [SITE + "/", ...used.map((k) => `${SITE}/categoria/${k}/`), ...changed] }) + "\n");
  console.log(`Web: ${all.length} chollos, ${all.filter((d) => isActive(d, today)).length} activos.`);
  return all;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [botData, out = join(HERE, "..")] = process.argv.slice(2);
  if (!botData || !existsSync(botData)) { console.error("Uso: node tools/build.mjs <carpeta data de glowox-cosmetica> [salida]"); process.exit(1); }
  build(botData, out);
}
