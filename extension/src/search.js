// Tela de busca de preços do popup.
import { searchGames, getGogPrice, getLows, normalize, SEARCH_LINKS, gogSearchUrl, formatMoney } from './prices.js';

const $ = (id) => document.getElementById(id);

let run = 0; // descarta respostas de uma busca antiga
let results = [];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function show(...nodes) {
  $('home').hidden = true;
  $('prices').hidden = false;
  $('pricesBody').replaceChildren(...nodes);
}

function close() {
  run++;
  results = [];
  $('q').value = '';
  $('prices').hidden = true;
  $('home').hidden = false;
}

async function search(title) {
  const mine = ++run;
  show(el('div', 'empty', 'Buscando...'));
  try {
    const found = await searchGames(title);
    if (mine !== run) return;
    results = found;
    const exact = found.filter((g) => normalize(g.title) === normalize(title));
    if (exact.length === 1) return openGame(exact[0]);
    showResults();
  } catch (e) {
    if (mine === run) show(el('div', 'empty', e.message));
  }
}

function showResults() {
  if (!results.length) return show(el('div', 'empty', 'Nenhum jogo encontrado com esse nome.'));
  show(
    ...results.map((g) => {
      const row = el('button', 'result');
      const img = el('img');
      img.alt = '';
      if (g.image) img.src = g.image;
      row.append(img, el('span', 'title', g.title));
      if (g.price) row.append(el('span', 'none', formatMoney(g.price)));
      row.onclick = () => openGame(g);
      return row;
    })
  );
}

function link(text, url, title) {
  const a = el('a', 'price', text);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noreferrer';
  if (title) a.title = title;
  return a;
}

function shopRow(name, ...cell) {
  const tr = el('tr');
  const td = el('td');
  td.append(...cell);
  tr.append(el('td', 'shop', name), td);
  return tr;
}

function priceCell(price, url) {
  const nodes = [link(formatMoney(price), url, 'Abrir na loja')];
  if (price.cut > 0) nodes.push(el('span', 'cut', `-${price.cut}%`));
  return nodes;
}

function openGame(game) {
  const mine = ++run;
  const steamUrl = `https://store.steampowered.com/app/${game.appid}/`;

  const lows = el('div', 'lows', 'Buscando mínima histórica...');
  const shops = el('table', 'prices');
  const gogRow = shopRow('GOG', el('span', 'none', 'Buscando...'));
  const query = encodeURIComponent(game.title.replace(/[™®©]/g, '').trim());
  const linkRows = (keyshop) =>
    SEARCH_LINKS.filter((s) => !!s.keyshop === keyshop).map((s) => shopRow(s.name, link('Ver preço na loja ↗', s.url(query))));

  shops.append(
    shopRow('Steam', ...(game.price ? priceCell(game.price, steamUrl) : [link('Sem preço: ver na loja ↗', steamUrl)])),
    gogRow,
    ...linkRows(false)
  );
  const keyshops = el('table', 'prices');
  keyshops.append(...linkRows(true));

  const nodes = [
    el('h2', 'game', game.title),
    lows,
    el('h3', '', 'Lojas oficiais'),
    shops,
    el('h3', '', 'Revendedores de chaves'),
    keyshops,
    el('p', 'warn', 'Antes de comprar chave, confira se ela ativa no Brasil: muitas são só para Europa ou EUA.'),
  ];
  if (results.length > 1) {
    const other = el('button', 'block', 'Ver outros resultados');
    other.onclick = () => { run++; showResults(); };
    nodes.push(other);
  }
  show(...nodes);

  // Cada fonte responde no seu tempo; se uma falha, as outras continuam na tela.
  getGogPrice(game.title)
    .then((p) => (p ? priceCell(p, p.url) : [link('Não achei: buscar na GOG ↗', gogSearchUrl(game.title))]))
    .catch((e) => [el('span', 'none', e.message)])
    .then((cell) => mine === run && gogRow.lastChild.replaceChildren(...cell));
  getLows(game.appid)
    .then(lowsTable)
    .catch(lowsError)
    .then((content) => mine === run && lows.replaceChildren(...content));
}

function lowsTable(data) {
  if (!data) return [el('span', 'none', 'O GG.deals não tem este jogo.')];
  const table = el('table', 'prices');
  const head = el('tr');
  head.append(el('th'), el('th', '', 'Menor agora'), el('th', '', 'Mínima histórica'));
  table.append(head);
  for (const [name, group] of [['Lojas oficiais', data.official], ['Revendedores', data.keyshops]]) {
    const tr = el('tr');
    tr.append(
      el('td', 'shop', name),
      el('td', 'price', group.now ? formatMoney(group.now) : '–'),
      el('td', 'price best', group.low ? formatMoney(group.low) : '–')
    );
    table.append(tr);
  }
  const source = el('p', 'source', 'Em qual loja e quando: ');
  source.append(link('ver no GG.deals ↗', data.url));
  return [table, source];
}

function lowsError(e) {
  if (e.code !== 'nokey') return [el('span', 'none', e.message)];
  const btn = el('button', 'block', 'Cadastrar chave');
  btn.onclick = () => chrome.runtime.openOptionsPage();
  return [el('span', 'none', 'Para ver a mínima histórica, cadastre sua chave gratuita do GG.deals.'), btn];
}

$('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $('q').value.trim();
  if (title) search(title);
});
$('back').onclick = close;
