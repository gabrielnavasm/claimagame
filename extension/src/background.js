import { fetchEpic, fetchSteam, fetchGamerPower } from './sources.js';
import { CLAIMERS, detectLogins, LOGIN_URLS } from './claimers.js';

export const DEFAULT_SETTINGS = {
  checkTimes: ['09:00', '21:00'], // horários das verificações diárias (o usuário escolhe)
  notify: true,
  steamIncludeDlc: false,
  platforms: {
    steam: { enabled: true, autoClaim: true },
    epic: { enabled: true, autoClaim: true }, // abre a página da Epic numa aba e clica por você
    gog: { enabled: true, autoClaim: true },
    amazon: { enabled: true, autoClaim: false }, // só abre a página
  },
};

const PLATFORM_NAMES = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', amazon: 'Amazon Prime' };

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return {
    ...DEFAULT_SETTINGS,
    ...settings,
    platforms: { ...DEFAULT_SETTINGS.platforms, ...(settings?.platforms ?? {}) },
  };
}

// Um alarme diário por horário escolhido (padrão: 2x ao dia).
async function scheduleAlarm() {
  const s = await getSettings();
  const all = await chrome.alarms.getAll();
  for (const a of all) if (a.name === 'check' || a.name.startsWith('check@')) await chrome.alarms.clear(a.name);
  const times = (s.checkTimes ?? []).filter((t) => /^\d{2}:\d{2}$/.test(t));
  for (const t of times.length ? times : DEFAULT_SETTINGS.checkTimes) {
    const [h, m] = t.split(':').map(Number);
    const next = new Date();
    next.setHours(h, m, 0, 0);
    if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
    chrome.alarms.create(`check@${t}`, { when: next.getTime(), periodInMinutes: 24 * 60 });
  }
}

// Se o computador estava desligado num horário, verifica ao abrir o Chrome.
async function catchUp() {
  const s = await getSettings();
  const { lastCheck = 0 } = await chrome.storage.local.get('lastCheck');
  const gapHours = 24 / Math.max(1, (s.checkTimes ?? []).length || 2);
  if (Date.now() - lastCheck > gapHours * 3600 * 1000) runCheck({ autoClaim: true });
}

chrome.runtime.onInstalled.addListener(async (details) => {
  const { settings, status = {} } = await chrome.storage.local.get(['settings', 'status']);
  if (!settings) await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  if (details.reason === 'update' && settings) {
    // 0.5.0: verificação por horários e resgate automático ligado para Steam, GOG e Epic.
    if (!settings.checkTimes) {
      settings.checkTimes = DEFAULT_SETTINGS.checkTimes;
      delete settings.intervalHours;
      for (const p of ['steam', 'gog', 'epic']) settings.platforms[p] = { ...settings.platforms[p], autoClaim: true };
      await chrome.storage.local.set({ settings });
    }
  }
  if (details.reason === 'update') {
    // Nova versão: limpa falhas antigas para tentar de novo com o código corrigido.
    for (const id of Object.keys(status)) if (status[id].state !== 'claimed' && status[id].state !== 'owned') delete status[id];
    await chrome.storage.local.set({ status });
  }
  await scheduleAlarm();
});
chrome.runtime.onStartup.addListener(async () => {
  await scheduleAlarm();
  await catchUp();
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'check' || a.name.startsWith('check@')) runCheck({ autoClaim: true });
});

// ---------- Verificação ----------
let checking = null;
async function runCheck({ autoClaim }) {
  if (checking) return checking;
  checking = (async () => {
    const s = await getSettings();
    const jobs = [];
    const errors = {};
    if (s.platforms.epic.enabled) jobs.push(['epic', fetchEpic()]);
    if (s.platforms.steam.enabled) jobs.push(['steam', fetchSteam({ includeDlc: s.steamIncludeDlc })]);
    if (s.platforms.gog.enabled || s.platforms.amazon.enabled) jobs.push(['gamerpower', fetchGamerPower()]);

    const results = await Promise.allSettled(jobs.map(([, p]) => p));
    let found = [];
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') found = found.concat(r.value);
      else errors[jobs[i][0]] = String(r.reason?.message ?? r.reason);
    });
    found = found.filter((g) => s.platforms[g.platform]?.enabled);

    const { games: oldGames = {}, status = {} } = await chrome.storage.local.get(['games', 'status']);
    const games = {};
    for (const g of found) games[g.id] = { ...g, firstSeen: oldGames[g.id]?.firstSeen ?? Date.now() };
    const newOnes = found.filter((g) => !oldGames[g.id]);

    await chrome.storage.local.set({ games, lastCheck: Date.now(), lastErrors: errors });

    if (s.notify && newOnes.length) {
      chrome.notifications.create(`new:${Date.now()}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: `${newOnes.length} jogo(s) grátis novo(s)`,
        message: newOnes
          .slice(0, 4)
          .map((g) => `${g.title} (${PLATFORM_NAMES[g.platform]})`)
          .join('\n'),
      });
    }

    if (autoClaim) {
      const logins = await detectLogins();
      for (const g of found) {
        const st = status[g.id]?.state;
        if (st === 'claimed' || st === 'owned' || st === 'needbase') continue;
        if (st === 'failed' && status[g.id]?.attempts >= 2) continue;
        const p = s.platforms[g.platform];
        if (!p?.autoClaim || !logins[g.platform]) continue;
        // Epic e Amazon abrem abas visíveis: no automático, só uma por verificação.
        if ((g.platform === 'epic' || g.platform === 'amazon') && st) continue;
        await claim(g.id);
      }
    }
    await updateBadge();
  })().finally(() => (checking = null));
  return checking;
}

// ---------- Resgate (fila serial para não abrir várias abas ao mesmo tempo) ----------
let queue = Promise.resolve();
function claim(id) {
  queue = queue.then(() => doClaim(id)).catch((e) => console.error(e));
  return queue;
}

async function doClaim(id) {
  const { games = {}, status = {} } = await chrome.storage.local.get(['games', 'status']);
  const game = games[id];
  if (!game) return;
  const fn = CLAIMERS[game.platform];
  let result;
  try {
    result = await fn(game);
  } catch (e) {
    result = { state: 'failed', msg: String(e?.message ?? e) };
  }
  await setStatus(id, result, status[id]);
  if (result.state === 'claimed') {
    notify(`Resgatado: ${game.title}`, `${PLATFORM_NAMES[game.platform]}: ${result.msg}`);
  } else if (result.state === 'login') {
    notify(`Entre na ${PLATFORM_NAMES[game.platform]}`, `Faça login para resgatar ${game.title}.`);
  }
  return result;
}

async function setStatus(id, result, prev) {
  const { status = {} } = await chrome.storage.local.get('status');
  status[id] = {
    state: result?.state ?? 'failed',
    msg: result?.msg ?? '',
    ts: Date.now(),
    attempts: (prev?.attempts ?? 0) + (result?.state === 'failed' ? 1 : 0),
  };
  await chrome.storage.local.set({ status });
  await updateBadge();
}

async function notify(title, message) {
  const s = await getSettings();
  if (!s.notify) return;
  chrome.notifications.create(`n:${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title,
    message,
  });
}

async function updateBadge() {
  const { games = {}, status = {} } = await chrome.storage.local.get(['games', 'status']);
  const pending = Object.keys(games).filter((id) => !['claimed', 'owned'].includes(status[id]?.state)).length;
  chrome.action.setBadgeText({ text: pending ? String(pending) : '' });
  chrome.action.setBadgeBackgroundColor({ color: '#2b7a4b' });
}

// ---------- Mensagens do popup / content script ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg?.type) {
      case 'refresh':
        await runCheck({ autoClaim: true });
        return { ok: true };
      case 'claim':
        return claim(msg.id);
      case 'claimAll': {
        const { games = {}, status = {} } = await chrome.storage.local.get(['games', 'status']);
        const logins = await detectLogins();
        for (const g of Object.values(games)) {
          if (['claimed', 'owned'].includes(status[g.id]?.state)) continue;
          if (!['steam', 'gog'].includes(g.platform) || !logins[g.platform]) continue;
          await claim(g.id);
        }
        return { ok: true };
      }
      case 'logins':
        return { logins: await detectLogins(), urls: LOGIN_URLS };
      case 'openLogin':
        await chrome.tabs.create({ url: LOGIN_URLS[msg.platform] });
        return { ok: true };
      case 'settingsChanged':
        await scheduleAlarm();
        return { ok: true };
      case 'epicResult': {
        const { epicPending } = await chrome.storage.local.get('epicPending');
        if (!epicPending) return { ok: false };
        const { status = {}, games = {} } = await chrome.storage.local.get(['status', 'games']);
        await setStatus(epicPending.id, { state: msg.state, msg: msg.msg }, status[epicPending.id]);
        if (msg.state === 'claimed') notify(`Resgatado: ${games[epicPending.id]?.title ?? 'jogo da Epic'}`, 'Epic Games: adicionado à biblioteca');
        if (msg.state === 'captcha') notify('A Epic pediu um captcha', 'Termine o resgate na aba da Epic que ficou aberta.');
        if (msg.state !== 'captcha') await chrome.storage.local.remove('epicPending');
        return { ok: true };
      }
      default:
        return { ok: false };
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
  return true;
});
