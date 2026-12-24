// Tela de busca de preços do popup.
import { searchGames, getPrices, getKey, formatMoney } from './prices.js';

const NAMES = { steam: 'Steam', epic: 'Epic', gog: 'GOG', amazon: 'Amazon' };
const TYPE_LABEL = { dlc: 'DLC', package: 'Pacote' };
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

function showError(e) {
  const box = el('div', 'empty', e.message);
  if (e.code === 'nokey' || e.code === 'badkey') {
    if (e.code === 'nokey') box.textContent = 'Para buscar preços, cadastre sua chave gratuita do IsThereAnyDeal.';
    const btn = el('button', 'block', 'Abrir Configurações');
    btn.onclick = () => chrome.runtime.openOptionsPage();
    box.append(btn);
  }
  show(box);
}

const normalize = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

async function search(title) {
  const mine = ++run;
  show(el('div', 'empty', 'Buscando...'));
  try {
    const found = await searchGames(title);
    if (mine !== run) return;
    results = found;
    const exact = found.filter((g) => normalize(g.title) === normalize(title));
    if (exact.length === 1) return await openGame(exact[0]);
    showResults();
  } catch (e) {
    if (mine === run) showError(e);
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
      if (TYPE_LABEL[g.type]) row.append(el('span', 'badge', TYPE_LABEL[g.type]));
      row.onclick = () => openGame(g);
      return row;
    })
  );
}

async function openGame(game) {
  const mine = ++run;
  show(el('div', 'empty', `Buscando preços de ${game.title}...`));
  try {
    const rows = await getPrices(game.id);
    if (mine === run) showPrices(game, rows);
  } catch (e) {
    if (mine === run) showError(e);
  }
}

const fmtDay = (iso) => new Date(iso).toLocaleDateString('pt-BR');
const fmtMonth = (iso) => new Date(iso).toLocaleDateString('pt-BR', { month: '2-digit', year: 'numeric' });

function showPrices(game, rows) {
  const nodes = [el('h2', 'game', game.title)];
  // Só compara valores em reais: moedas diferentes não são comparáveis.
  const lowsBRL = rows.filter((r) => r.low?.currency === 'BRL').map((r) => r.low.amount);
  const best = lowsBRL.length ? Math.min(...lowsBRL) : null;

  const table = el('table', 'prices');
  const head = el('tr');
  head.append(el('th', '', 'Loja'), el('th', '', 'Agora'), el('th', '', 'Menor preço registrado'));
  table.append(head);

  for (const r of rows) {
    const tr = el('tr');
    tr.dataset.platform = r.platform;
    tr.append(el('td', 'shop', NAMES[r.platform]));
    if (!r.current && !r.low) {
      const td = el('td', 'none', r.covered ? 'Sem preço para este jogo' : 'Loja sem preços do Brasil na fonte');
      td.colSpan = 2;
      tr.append(td);
      table.append(tr);
      continue;
    }

    const now = el('td');
    if (r.current) {
      const price = el(r.current.url ? 'a' : 'span', 'price', formatMoney(r.current));
      if (r.current.url) {
        price.href = r.current.url;
        price.target = '_blank';
        price.rel = 'noreferrer';
        price.title = 'Abrir na loja';
      }
      now.append(price);
      if (r.current.cut > 0) now.append(el('span', 'cut', `-${r.current.cut}%`));
    } else now.append(el('span', 'none', 'Sem preço agora'));

    const low = el('td');
    if (r.low) {
      const isBest = r.low.currency === 'BRL' && r.low.amount === best;
      low.append(el('span', isBest ? 'price best' : 'price', formatMoney(r.low)));
      if (r.low.date) low.append(el('div', 'when', `em ${fmtDay(r.low.date)}`));
      if (r.since) low.append(el('div', 'when', `registros desde ${fmtMonth(r.since)}`));
    } else low.append(el('span', 'none', 'Sem registro'));

    tr.append(now, low);
    table.append(tr);
  }
  nodes.push(table);

  if (rows.some((r) => [r.current, r.low].some((p) => p && p.currency !== 'BRL'))) {
    nodes.push(el('p', 'warn', 'Atenção: a fonte devolveu preços em outra moeda; eles podem não valer para o Brasil.'));
  }
  if (results.length > 1) {
    const other = el('button', 'block', 'Ver outras edições e resultados');
    other.onclick = () => { run++; showResults(); };
    nodes.push(other);
  }
  show(...nodes);
}

$('searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('q').value.trim();
  if (!title) return;
  if (!(await getKey())) return showError({ code: 'nokey' });
  search(title);
});
$('back').onclick = close;
