const NAMES = { steam: 'Steam', epic: 'Epic', gog: 'GOG', amazon: 'Amazon' };
const STATE_LABEL = {
  claimed: 'Resgatado', owned: 'Já na biblioteca', failed: 'Falhou', login: 'Precisa logar',
  pending: 'Em andamento', opened: 'Página aberta', captcha: 'Captcha: termine na aba',
  needbase: 'Falha: você não deve ter o jogo base',
};
const ACTION_LABEL = { steam: 'Resgatar', gog: 'Resgatar', epic: 'Resgatar', amazon: 'Abrir' };

const FULL_NAMES = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', amazon: 'Amazon Prime (Luna)' };
const ORDER = ['steam', 'epic', 'gog', 'amazon'];

function shortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function shareLine(g, st) {
  const until = shortDate(g.endDate);
  let line = `• ${g.title}${until ? ` (até ${until})` : ''}`;
  if (st?.state === 'needbase') line += ' [DLC: precisa do jogo base]';
  return `${line}\n${g.url}`;
}

function shareOne(g, st) {
  const until = shortDate(g.endDate);
  return `🎮 ${g.title} está de graça na ${FULL_NAMES[g.platform]}${until ? ` até ${until}` : ''}!` +
    (st?.state === 'needbase' ? ' (DLC: precisa do jogo base)' : '') +
    `\n${g.url}`;
}

function shareAll(games, status) {
  const today = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const parts = [`🎮 Jogos grátis para resgatar (${today})`];
  for (const p of ORDER) {
    const list = games.filter((g) => g.platform === p).sort((a, b) => a.title.localeCompare(b.title));
    if (!list.length) continue;
    parts.push(`\n*${FULL_NAMES[p]}*\n` + list.map((g) => shareLine(g, status[g.id])).join('\n'));
  }
  return parts.join('\n');
}

async function copy(text, btn) {
  await navigator.clipboard.writeText(text);
  const old = btn.textContent;
  btn.textContent = 'Copiado!';
  setTimeout(() => (btn.textContent = old), 1200);
}

const send = (msg) => chrome.runtime.sendMessage(msg);
const $ = (id) => document.getElementById(id);

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : `até ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
}

async function renderAccounts() {
  const { logins } = await send({ type: 'logins' });
  const box = $('accounts');
  box.innerHTML = '';
  for (const p of Object.keys(NAMES)) {
    const el = document.createElement('div');
    el.className = `acc ${logins[p] ? 'on' : ''}`;
    el.title = logins[p] ? 'Sessão encontrada no navegador' : 'Clique para entrar';
    el.innerHTML = `<span class="dot"></span>${NAMES[p]}`;
    el.onclick = () => send({ type: 'openLogin', platform: p });
    box.appendChild(el);
  }
}

async function renderList() {
  const { games = {}, status = {}, lastCheck, lastErrors = {} } = await chrome.storage.local.get(['games', 'status', 'lastCheck', 'lastErrors']);
  const errs = Object.keys(lastErrors);
  $('meta').textContent =
    (lastCheck ? `Última verificação: ${new Date(lastCheck).toLocaleString('pt-BR')}` : 'Ainda não verificado') +
    (errs.length ? ` · erro em: ${errs.join(', ')}` : '');

  const list = $('list');
  list.innerHTML = '';
  const items = Object.values(games).sort((a, b) => a.platform.localeCompare(b.platform) || a.title.localeCompare(b.title));
  if (!items.length) {
    list.innerHTML = '<li class="empty">Nenhum jogo grátis encontrado agora.</li>';
    return;
  }
  for (const g of items) {
    const st = status[g.id];
    const li = document.createElement('li');
    li.className = 'item';

    const img = document.createElement('img');
    if (g.image) img.src = g.image;
    img.alt = '';
    img.className = 'link';
    img.title = 'Abrir a página do jogo';
    img.onclick = () => chrome.tabs.create({ url: g.url });

    const info = document.createElement('div');
    info.className = 'info';
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = g.title;
    title.title = `${g.title} (clique para abrir a página)`;
    title.classList.add('link');
    title.onclick = () => chrome.tabs.create({ url: g.url });
    const sub = document.createElement('div');
    sub.className = 'sub';
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = NAMES[g.platform];
    sub.appendChild(badge);
    sub.append(fmtDate(g.endDate));
    if (st) {
      const s = document.createElement('div');
      s.className = `st-${st.state}`;
      s.textContent = STATE_LABEL[st.state] ?? st.state;
      s.title = st.msg ?? '';
      if (['failed', 'login', 'captcha', 'needbase'].includes(st.state) && st.msg) {
        const why = document.createElement('div');
        why.className = 'why';
        why.textContent = st.msg;
        s.appendChild(why);
      }
      sub.appendChild(s);
    }
    info.append(title, sub);

    const btn = document.createElement('button');
    const done = st && ['claimed', 'owned'].includes(st.state);
    btn.textContent = done ? 'Ver' : ACTION_LABEL[g.platform];
    btn.onclick = async () => {
      if (done) return chrome.tabs.create({ url: g.url });
      btn.disabled = true;
      btn.textContent = '...';
      await send({ type: 'claim', id: g.id });
      await renderList();
    };

    const copyBtn = document.createElement('button');
    copyBtn.className = 'copy';
    copyBtn.textContent = 'Copiar';
    copyBtn.title = 'Copiar nome, plataforma e link para compartilhar';
    copyBtn.onclick = () => copy(shareOne(g, st), copyBtn);

    const btns = document.createElement('div');
    btns.className = 'btns';
    btns.append(btn, copyBtn);

    li.append(img, info, btns);
    list.appendChild(li);
  }
}

$('refresh').onclick = async () => {
  $('refresh').disabled = true;
  $('refresh').textContent = 'Verificando...';
  await send({ type: 'refresh' });
  $('refresh').disabled = false;
  $('refresh').textContent = '↻ Verificar';
  await Promise.all([renderList(), renderAccounts()]);
};
$('claimAll').onclick = async () => {
  $('claimAll').disabled = true;
  await send({ type: 'claimAll' });
  $('claimAll').disabled = false;
  await renderList();
};
$('copyAll').onclick = async () => {
  const { games = {}, status = {} } = await chrome.storage.local.get(['games', 'status']);
  const list = Object.values(games);
  if (!list.length) return;
  await copy(shareAll(list, status), $('copyAll'));
};
$('copyPix').onclick = () => copy($('pixKey').textContent.trim(), $('copyPix'));
$('options').onclick = (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); };

chrome.storage.onChanged.addListener((changes) => {
  if (changes.games || changes.status) renderList();
});

document.getElementById('ver').textContent = chrome.runtime.getManifest().version;
renderAccounts();
renderList().then(async () => {
  const { lastCheck } = await chrome.storage.local.get('lastCheck');
  if (!lastCheck) $('refresh').click();
});
