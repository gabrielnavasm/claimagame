// Preços no Brasil: Steam e GOG vêm das próprias lojas; as mínimas históricas vêm do GG.deals.
// A chave do GG.deals é de cada usuário (gratuita): o repositório é público, então nenhuma chave vai no código.

export class PriceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function getJson(url, source) {
  let res;
  try {
    res = await fetch(url, { credentials: 'omit' });
  } catch (_) {
    throw new PriceError('network', `Não consegui falar com ${source}.`);
  }
  if (res.status === 429) throw new PriceError('limit', `Muitas buscas seguidas em ${source}. Tente de novo em alguns minutos.`);
  if (!res.ok) throw new PriceError('http', `${source} respondeu HTTP ${res.status}.`);
  return res.json();
}

export async function searchGames(title) {
  const params = new URLSearchParams({ term: title, cc: 'br', l: 'brazilian' });
  const json = await getJson(`https://store.steampowered.com/api/storesearch/?${params}`, 'Steam');
  return (json.items ?? [])
    .filter((i) => i.type === 'app')
    .map((i) => ({
      appid: i.id,
      title: i.name,
      image: i.tiny_image ?? null,
      // A Steam manda centavos; sem "price" o item é gratuito ou não está à venda.
      price: i.price
        ? {
            amount: i.price.final / 100,
            currency: i.price.currency,
            cut: i.price.initial > i.price.final ? Math.round((1 - i.price.final / i.price.initial) * 100) : 0,
          }
        : null,
    }));
}

export const normalize = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

// Só aceita título idêntico: a busca da GOG devolve jogos parecidos, e preço do jogo errado é pior que nenhum.
export async function getGogPrice(title) {
  // Marcas como ™ e ® atrapalham a busca da GOG.
  const term = title.replace(/[™®©]/g, '').trim();
  const params = new URLSearchParams({ limit: '20', query: `like:${term}`, countryCode: 'BR', currencyCode: 'BRL' });
  const json = await getJson(`https://catalog.gog.com/v1/catalog?${params}`, 'GOG');
  const p = (json.products ?? []).find((x) => normalize(x.title) === normalize(term));
  const money = p?.price?.finalMoney;
  if (!money) return null;
  return {
    amount: Number(money.amount),
    currency: money.currency,
    cut: Math.abs(parseInt(p.price.discount, 10)) || 0,
    url: p.storeLink,
  };
}

export async function getGgDealsKey() {
  const { ggdealsKey } = await chrome.storage.local.get('ggdealsKey');
  return ggdealsKey ?? '';
}

// Menor preço atual e histórico, separados em lojas oficiais e revendedores de chaves.
// A API não informa em qual loja está cada preço; a página do jogo no GG.deals mostra.
export async function getLows(appid) {
  const key = await getGgDealsKey();
  if (!key) throw new PriceError('nokey', 'Falta a chave do GG.deals.');
  const params = new URLSearchParams({ key, ids: String(appid), region: 'br' });
  let res;
  try {
    res = await fetch(`https://api.gg.deals/v1/prices/by-steam-app-id/?${params}`, { credentials: 'omit' });
  } catch (_) {
    throw new PriceError('network', 'Não consegui falar com o GG.deals.');
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    // Repassa o motivo dado pelo GG.deals: chave errada, limite e bloqueio pedem soluções diferentes.
    const reason = json?.data?.message ?? 'sem explicação';
    throw new PriceError('refused', `O GG.deals recusou a consulta (HTTP ${res.status}): ${reason}`);
  }
  const game = json.data?.[appid];
  if (!game) return null;
  const { currency, ...p } = game.prices;
  const money = (v) => (v == null ? null : { amount: Number(v), currency });
  return {
    url: game.url,
    official: { now: money(p.currentRetail), low: money(p.historicalRetail) },
    keyshops: { now: money(p.currentKeyshops), low: money(p.historicalKeyshops) },
  };
}

// Lojas sem API pública de preço: a extensão abre a busca da loja com o nome do jogo.
export const SEARCH_LINKS = [
  { name: 'Epic', url: (q) => `https://store.epicgames.com/pt-BR/browse?q=${q}` },
  { name: 'Nuuvem', url: (q) => `https://www.nuuvem.com/br-pt/catalog/page/1/search/${q}` },
  { name: 'Instant Gaming', keyshop: true, url: (q) => `https://www.instant-gaming.com/en/search/?q=${q}` },
  { name: 'G2A', keyshop: true, url: (q) => `https://www.g2a.com/search?query=${q}` },
  { name: 'Eneba', keyshop: true, url: (q) => `https://www.eneba.com/br/store/all?text=${q}` },
];

export const gogSearchUrl = (title) => `https://www.gog.com/en/games?query=${encodeURIComponent(title)}`;

export function formatMoney({ amount, currency }) {
  return amount === 0 ? 'Grátis' : amount.toLocaleString('pt-BR', { style: 'currency', currency });
}
