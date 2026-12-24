import { getLows } from './prices.js';

const HOW = {
  steam: 'Automático em aba de fundo',
  gog: 'Automático em aba de fundo (giveaway da home)',
  epic: 'Abre a página numa aba e clica por você; se vier captcha, você termina',
  amazon: 'Só abre a página de resgate do Prime',
};
const NAMES = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', amazon: 'Amazon Prime (Luna)' };

async function load() {
  const { settings } = await chrome.storage.local.get('settings');
  const s = settings;
  renderTimes(s.checkTimes ?? ['09:00', '21:00']);
  document.getElementById('notify').checked = s.notify;
  document.getElementById('steamIncludeDlc').checked = s.steamIncludeDlc;
  const tbody = document.getElementById('platforms');
  tbody.innerHTML = '';
  for (const p of Object.keys(NAMES)) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${NAMES[p]}</td>
      <td><input type="checkbox" data-p="${p}" data-k="enabled"></td>
      <td><input type="checkbox" data-p="${p}" data-k="autoClaim"></td>
      <td>${HOW[p]}</td>`;
    tbody.appendChild(tr);
  }
  for (const el of tbody.querySelectorAll('input')) el.checked = !!s.platforms[el.dataset.p]?.[el.dataset.k];
  document.querySelector('[data-p="amazon"][data-k="autoClaim"]').title = 'Se ligado, abre a página do Prime quando houver jogo novo';
}

async function save() {
  const { settings } = await chrome.storage.local.get('settings');
  const times = [...document.querySelectorAll('#checkTimes input[type=time]')].map((i) => i.value).filter(Boolean);
  settings.checkTimes = [...new Set(times)].sort();
  if (!settings.checkTimes.length) settings.checkTimes = ['09:00', '21:00'];
  settings.notify = document.getElementById('notify').checked;
  settings.steamIncludeDlc = document.getElementById('steamIncludeDlc').checked;
  for (const el of document.querySelectorAll('#platforms input')) {
    settings.platforms[el.dataset.p] = { ...settings.platforms[el.dataset.p], [el.dataset.k]: el.checked };
  }
  await chrome.storage.local.set({ settings });
  await chrome.runtime.sendMessage({ type: 'settingsChanged' });
  document.getElementById('saved').textContent = 'Salvo.';
  setTimeout(() => (document.getElementById('saved').textContent = ''), 1500);
}

async function renderAccounts() {
  const { logins } = await chrome.runtime.sendMessage({ type: 'logins' });
  const tbody = document.getElementById('accounts');
  tbody.innerHTML = '';
  for (const p of Object.keys(NAMES)) {
    const tr = document.createElement('tr');
    const on = !!logins[p];
    tr.innerHTML = `<td>${NAMES[p]}</td>
      <td><span class="dot ${on ? 'on' : ''}"></span>${on ? 'Conectado' : 'Não conectado'}</td>
      <td><button data-login="${p}">${on ? 'Abrir / trocar conta' : 'Entrar'}</button></td>`;
    tbody.appendChild(tr);
  }
  for (const b of tbody.querySelectorAll('button[data-login]')) {
    b.onclick = () => chrome.runtime.sendMessage({ type: 'openLogin', platform: b.dataset.login });
  }
}

document.getElementById('platforms').addEventListener('change', save);
function renderTimes(times) {
  const box = document.getElementById('checkTimes');
  box.innerHTML = '';
  for (const t of times) {
    const wrap = document.createElement('span');
    wrap.className = 't';
    const input = document.createElement('input');
    input.type = 'time';
    input.value = t;
    input.addEventListener('change', save);
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '×';
    del.title = 'Remover horário';
    del.onclick = () => {
      if (box.querySelectorAll('.t').length <= 1) return;
      wrap.remove();
      save();
    };
    wrap.append(input, del);
    box.appendChild(wrap);
  }
}
document.getElementById('addTime').onclick = () => {
  const current = [...document.querySelectorAll('#checkTimes input[type=time]')].map((i) => i.value);
  renderTimes([...current, '12:00']);
  save();
};

for (const id of ['notify', 'steamIncludeDlc']) document.getElementById(id).addEventListener('change', save);
document.getElementById('recheckLogins').onclick = renderAccounts;
// Quando o usuário volta para esta aba depois de logar, atualiza o status.
window.addEventListener('focus', renderAccounts);
document.addEventListener('visibilitychange', () => { if (!document.hidden) renderAccounts(); });
const ggdealsKey = document.getElementById('ggdealsKey');
chrome.storage.local.get('ggdealsKey').then((s) => (ggdealsKey.value = s.ggdealsKey ?? ''));
ggdealsKey.addEventListener('change', async () => {
  await chrome.storage.local.set({ ggdealsKey: ggdealsKey.value.trim() });
  const status = document.getElementById('keyStatus');
  if (!ggdealsKey.value.trim()) return (status.textContent = 'Chave removida.');
  status.textContent = 'Chave salva. Testando...';
  try {
    await getLows(1245620); // Elden Ring, só para validar a chave
    status.textContent = 'Chave salva e funcionando.';
  } catch (e) {
    status.textContent = `Chave salva, mas não funcionou. ${e.message}`;
  }
});
load();
renderAccounts();
