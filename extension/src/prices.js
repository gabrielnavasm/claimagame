// Preços atuais e mínimas históricas por loja, com dados do IsThereAnyDeal (ITAD).
// A chave da API é de cada usuário (gratuita): o repositório é público, então nenhuma chave vai no código.

const API = 'https://api.isthereanydeal.com';
const COUNTRY = 'BR';
const SHOPS_TTL = 7 * 24 * 3600 * 1000;

// Como cada loja da extensão aparece na lista de lojas do ITAD.
const SHOP_MATCH = {
  steam: /^steam$/i,
  epic: /^epic\b/i,
  gog: /^gog\b/i,
  amazon: /^amazon\b/i,
};
export const PRICE_PLATFORMS = Object.keys(SHOP_MATCH);

export class PriceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export async function getKey() {
  const { itadKey } = await chrome.storage.local.get('itadKey');
  return itadKey ?? '';
}

async function request(path, { params = {}, body } = {}) {
  const key = await getKey();
  if (!key) throw new PriceError('nokey', 'Falta a chave do IsThereAnyDeal.');
  let res;
  try {
    res = await fetch(`${API}${path}?${new URLSearchParams(params)}`, {
      method: body ? 'POST' : 'GET',
      credentials: 'omit',
      headers: { 'ITAD-API-Key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (_) {
    throw new PriceError('network', 'Não consegui falar com o IsThereAnyDeal. Confira sua internet.');
  }
  if (res.status === 401 || res.status === 403) {
    throw new PriceError('badkey', 'O IsThereAnyDeal recusou a chave. Confira nas Configurações.');
  }
  if (res.status === 429) throw new PriceError('limit', 'Muitas buscas seguidas. Tente de novo em alguns minutos.');
  if (!res.ok) throw new PriceError('http', `IsThereAnyDeal respondeu HTTP ${res.status}.`);
  return res.json();
}

export async function searchGames(title) {
  const json = await request('/games/search/v1', { params: { title, results: '12' } });
  return (Array.isArray(json) ? json : []).map((g) => ({
    id: g.id,
    title: g.title,
    type: g.type ?? null,
    image: g.assets?.banner145 ?? g.assets?.boxart ?? null,
  }));
}

// { steam: 61, epic: 16, ... }; null quando o ITAD não acompanha a loja no Brasil.
async function getShopIds() {
  const { itadShops } = await chrome.storage.local.get('itadShops');
  if (itadShops && Date.now() - itadShops.ts < SHOPS_TTL) return itadShops.ids;
  const list = await request('/service/shops/v1', { params: { country: COUNTRY } });
  const ids = {};
  for (const p of PRICE_PLATFORMS) ids[p] = list.find((s) => SHOP_MATCH[p].test(s.title))?.id ?? null;
  if (!Object.values(ids).some((id) => id != null)) {
    throw new PriceError('shops', 'O IsThereAnyDeal não listou nenhuma das lojas para o Brasil.');
  }
  await chrome.storage.local.set({ itadShops: { ts: Date.now(), ids } });
  return ids;
}

// Uma linha por loja: { platform, covered, current, low, since }
export async function getPrices(gameId) {
  const ids = await getShopIds();
  const shops = Object.values(ids).filter((id) => id != null).join(',');
  const [prices, lows, history] = await Promise.all([
    request('/games/prices/v3', { params: { country: COUNTRY, shops, vouchers: 'false' }, body: [gameId] }),
    request('/games/storelow/v2', { params: { country: COUNTRY, shops }, body: [gameId] }),
    // Só informa desde quando há registro; sem ele os preços continuam valendo.
    request('/games/history/v2', {
      params: { id: gameId, country: COUNTRY, shops, since: '2010-01-01T00:00:00Z' },
    }).catch(() => []),
  ]);
  return mergePrices(ids, prices, lows, history);
}

export function mergePrices(ids, prices, lows, history) {
  const deals = prices?.[0]?.deals ?? [];
  const shopLows = lows?.[0]?.lows ?? [];
  return PRICE_PLATFORMS.map((platform) => {
    const id = ids[platform];
    if (id == null) return { platform, covered: false, current: null, low: null, since: null };
    const deal = deals.find((d) => d.shop?.id === id);
    const low = shopLows.find((l) => l.shop?.id === id);
    const dates = (history ?? [])
      .filter((h) => h.shop?.id === id)
      .map((h) => Date.parse(h.timestamp))
      .filter((t) => !isNaN(t));
    return {
      platform,
      covered: true,
      current: deal ? { ...money(deal.price), cut: deal.cut ?? 0, url: safeUrl(deal.url) } : null,
      low: low ? { ...money(low.price), date: low.timestamp ?? null } : null,
      since: dates.length ? new Date(Math.min(...dates)).toISOString() : null,
    };
  });
}

const money = (p) => ({ amount: p.amount, currency: p.currency });
const safeUrl = (u) => (/^https:\/\//.test(u ?? '') ? u : null);

export function formatMoney({ amount, currency }) {
  return amount === 0 ? 'Grátis' : amount.toLocaleString('pt-BR', { style: 'currency', currency });
}
