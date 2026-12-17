// Busca de jogos grátis em cada plataforma.
// Cada fonte devolve uma lista de objetos:
// { id, platform, title, url, image, endDate, claim: {...dados para o resgate} }

const EPIC_URL =
  'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=pt-BR&country=BR&allowCountries=BR';

export async function fetchEpic() {
  const res = await fetch(EPIC_URL, { credentials: 'omit' });
  if (!res.ok) throw new Error(`Epic HTTP ${res.status}`);
  const json = await res.json();
  const elements = json?.data?.Catalog?.searchStore?.elements ?? [];
  const now = Date.now();
  const out = [];

  for (const e of elements) {
    // promotionalOffers é aninhado: [{ promotionalOffers: [ {startDate, endDate, discountSetting} ] }]
    const offers = (e.promotions?.promotionalOffers ?? []).flatMap((g) => g.promotionalOffers ?? []);
    const active = offers.find(
      (o) =>
        o.discountSetting?.discountPercentage === 0 &&
        Date.parse(o.startDate) <= now &&
        Date.parse(o.endDate) > now
    );
    if (!active) continue;
    if ((e.price?.totalPrice?.discountPrice ?? 1) !== 0) continue;

    const slug = pickEpicSlug(e);
    if (!slug) continue; // "jogos misteriosos" vêm sem slug até serem revelados

    const img =
      (e.keyImages ?? []).find((k) => k.type === 'OfferImageWide') ??
      (e.keyImages ?? []).find((k) => k.type === 'Thumbnail') ??
      (e.keyImages ?? [])[0];

    out.push({
      id: `epic:${e.id}`,
      platform: 'epic',
      title: e.title,
      url: `https://store.epicgames.com/pt-BR/p/${slug}`,
      image: img?.url ?? null,
      endDate: active.endDate,
      claim: { slug },
    });
  }
  return out;
}

function pickEpicSlug(e) {
  const mappings = [...(e.offerMappings ?? []), ...(e.catalogNs?.mappings ?? [])];
  const home = mappings.find((m) => m.pageType === 'productHome' && m.pageSlug);
  if (home) return home.pageSlug;
  if (e.productSlug && e.productSlug !== '[]') return e.productSlug.replace(/\/home$/, '');
  if (e.urlSlug && !/^[0-9a-f]{32}$/i.test(e.urlSlug)) return e.urlSlug;
  return null;
}

// Steam: busca da loja com preço máximo "grátis" + "em promoção" = 100% de desconto (free to keep).
export async function fetchSteam({ includeDlc = false } = {}) {
  const params = new URLSearchParams({
    query: '',
    start: '0',
    count: '100',
    maxprice: 'free',
    specials: '1',
    infinite: '1',
    cc: 'br',
    l: 'brazilian',
  });
  if (!includeDlc) params.set('category1', '998'); // só jogos
  const res = await fetch(`https://store.steampowered.com/search/results/?${params}`, { credentials: 'omit' });
  if (!res.ok) throw new Error(`Steam HTTP ${res.status}`);
  const json = await res.json();
  const items = parseSteamSearchHtml(json.results_html ?? '');
  if (includeDlc) return items;
  // O filtro category1=998 da busca deixa passar DLCs; confirmamos o tipo pela appdetails.
  const kept = [];
  for (const it of items) {
    try {
      const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${it.claim.appid}&filters=basic`, { credentials: 'omit' });
      const d = (await r.json())?.[it.claim.appid];
      if (d?.success && d.data?.type && d.data.type !== 'game') continue;
    } catch (_) {}
    kept.push(it);
  }
  return kept;
}

export function parseSteamSearchHtml(html) {
  const out = [];
  const rows = html.split(/<a\s+href="/).slice(1);
  for (const row of rows) {
    const url = row.slice(0, row.indexOf('"'));
    const appid = attr(row, 'data-ds-appid');
    const packageid = attr(row, 'data-ds-packageid');
    const bundleid = attr(row, 'data-ds-bundleid');
    if (bundleid && !appid) continue; // bundles não dá para resgatar direto
    const title = decodeEntities((row.match(/<span class="title">([\s\S]*?)<\/span>/) ?? [])[1] ?? '').trim();
    const image = (row.match(/<img[^>]+src="([^"]+)"/) ?? [])[1] ?? null;
    if (!appid || !title) continue;
    const firstAppid = appid.split(',')[0];
    out.push({
      id: `steam:${firstAppid}`,
      platform: 'steam',
      title,
      url: url.split('?')[0],
      image,
      endDate: null,
      claim: { appid: firstAppid, packageid: packageid ? packageid.split(',')[0] : null },
    });
  }
  return out;
}

function attr(s, name) {
  const m = s.match(new RegExp(`${name}="([^"]*)"`));
  return m ? m[1] : null;
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

// GamerPower (dados agregados, exige atribuição): usado para GOG e Amazon (Prime / Luna).
export async function fetchGamerPower() {
  const res = await fetch('https://www.gamerpower.com/api/giveaways?type=game&sort-by=date', { credentials: 'omit' });
  if (!res.ok) throw new Error(`GamerPower HTTP ${res.status}`);
  const json = await res.json();
  if (!Array.isArray(json)) return []; // sem giveaways ativos a API devolve um objeto de status
  const out = [];
  for (const g of json) {
    if (g.status && g.status.toLowerCase() !== 'active') continue;
    const platforms = String(g.platforms ?? '');
    const endDate = g.end_date && g.end_date !== 'N/A' ? new Date(g.end_date.replace(' ', 'T')).toISOString() : null;
    if (/\bGOG\b/i.test(platforms)) {
      out.push({
        id: `gog:gp${g.id}`,
        platform: 'gog',
        title: cleanTitle(g.title),
        url: g.open_giveaway_url || g.gamerpower_url,
        image: g.thumbnail ?? null,
        endDate,
        claim: {},
      });
    } else if (/amazon|prime|luna/i.test(platforms)) {
      out.push({
        id: `amazon:gp${g.id}`,
        platform: 'amazon',
        title: cleanTitle(g.title),
        url: 'https://luna.amazon.com/claims/home',
        image: g.thumbnail ?? null,
        endDate,
        claim: {},
      });
    }
  }
  return out;
}

function cleanTitle(t) {
  return String(t ?? '')
    .replace(/\s*\((Steam|GOG|Epic Games|Prime Gaming|Amazon[^)]*)\)\s*Giveaway$/i, '')
    .replace(/\s*Giveaway$/i, '')
    .trim();
}
