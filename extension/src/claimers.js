// Resgate usando a sessão que o usuário já tem logada no navegador.
// Nada de senha passa pela extensão: as requisições rodam dentro de uma aba
// da própria loja, com os cookies dela.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function waitForTabComplete(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('Tempo esgotado carregando a página'));
    }, timeoutMs);
    function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((t) => {
      if (t.status === 'complete') listener(tabId, { status: 'complete' });
    });
  });
}

async function runInBackgroundTab(url, func, args = []) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitForTabComplete(tab.id);
    await sleep(1500);
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func,
      args,
    });
    return res?.result;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// ---------- Steam ----------
// Roda dentro de store.steampowered.com (mesma origem, cookies da sessão).
async function steamClaimInPage(appid, packageid) {
  const userdata = async () => {
    const r = await fetch(`/dynamicstore/userdata/?t=${Date.now()}`, { credentials: 'include' });
    return r.ok ? r.json() : null;
  };
  const owns = (ud, sub) =>
    (ud?.rgOwnedApps ?? []).map(String).includes(String(appid)) ||
    (sub != null && (ud?.rgOwnedPackages ?? []).map(String).includes(String(sub)));

  const accountId = window.g_AccountID;
  const sessionid = window.g_sessionID || (document.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/) ?? [])[1];
  if (!accountId || !sessionid) return { state: 'login', msg: 'Não está logado na Steam' };

  const before = await userdata();
  if (owns(before, packageid) || document.querySelector('.game_area_already_owned')) {
    return { state: 'owned', msg: 'Já está na sua biblioteca' };
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const tried = [];
  const dlcBubble = document.querySelector('.game_area_dlc_bubble, .game_area_bubble');
  const isDlc = !!dlcBubble && /conteúdo adicional|downloadable content|requer|requires/i.test(dlcBubble.textContent ?? '');
  const baseName = (dlcBubble?.querySelector('a')?.textContent ?? '').trim();
  const needBase = () => ({
    state: 'needbase',
    msg: `Você não deve ter o jogo base${baseName ? ` (${baseName})` : ''}. DLC só pode ser resgatada por quem tem o jogo.`,
  });

  // A Steam usa um <form action="/freelicense/addfreelicense/"> por pacote grátis
  // (campos: snr, originating_snr, action=add_to_cart, sessionid, subid).
  // Reenviamos esse mesmo formulário via fetch, para a página não navegar.
  const requests = [];
  for (const form of document.querySelectorAll('form[action*="addfreelicense"]')) {
    const body = new URLSearchParams(new FormData(form));
    body.set('sessionid', sessionid);
    requests.push({ url: form.action, body, sub: body.get('subid') });
  }
  if (!requests.length && packageid) {
    requests.push({
      url: '/freelicense/addfreelicense/',
      body: new URLSearchParams({ action: 'add_to_cart', sessionid, subid: String(packageid) }),
      sub: String(packageid),
    });
  }
  if (!requests.length) {
    if (location.pathname.includes('agecheck')) {
      return { state: 'failed', msg: 'A Steam pediu confirmação de idade. Abra a página uma vez e confirme.' };
    }
    return { state: 'failed', msg: 'Nenhum formulário de licença grátis na página (a promoção pode ter acabado).' };
  }

  // Confirma pela própria página do app: a Steam mostra "game_area_already_owned" quando o item é seu.
  // (a dynamicstore/userdata tem cache e pode demorar para refletir a licença nova)
  const ownedOnPage = async () => {
    const t = await fetch(`/app/${appid}/?t=${Date.now()}`, { credentials: 'include' }).then((r) => r.text()).catch(() => '');
    return /game_area_already_owned/.test(t);
  };
  // Tira o texto principal da resposta da Steam para mostrar no popup.
  const steamMessage = (html) => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const el =
      doc.querySelector('#error_box, .error, .checkout_error, .freelicense_result, .page_content h2, h2.pageheader, .newmodal_content') ||
      doc.querySelector('.page_content') ||
      doc.body;
    return (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  };

  // Mesmo pedido que a função AddFreeLicense da Steam faz (main.js da loja):
  // POST /freelicense/addfreelicense/{subid} com ajax=true. Em erro, a resposta é JSON
  // com purchaseresultdetail (9 = já possui, 24 = precisa do jogo base).
  for (const req of requests) {
    const r = await fetch(`/freelicense/addfreelicense/${req.sub}`, {
      method: 'POST',
      body: new URLSearchParams({ ajax: 'true', sessionid }),
      credentials: 'include',
    }).catch(() => null);
    if (!r) {
      tried.push(`pacote ${req.sub}: erro de rede`);
      continue;
    }
    let data = null;
    try { data = JSON.parse(await r.text()); } catch (_) {}
    const detail = data?.purchaseresultdetail;
    if (detail === 9) return { state: 'owned', msg: 'Já está na sua biblioteca da Steam' };
    if (detail === 24) return needBase();
    if (r.ok) {
      for (let i = 0; i < 3; i++) {
        await wait(1500);
        if (owns(await userdata(), req.sub) || (await ownedOnPage())) {
          return { state: 'claimed', msg: 'Adicionado à biblioteca da Steam' };
        }
      }
      // Resposta OK da Steam mas o cache ainda não mostra: considera resgatado.
      return { state: 'claimed', msg: 'A Steam aceitou o pedido (a biblioteca pode levar alguns minutos para mostrar).' };
    }
    tried.push(`pacote ${req.sub}: HTTP ${r.status}${detail != null ? `, código ${detail}` : ''}`);
  }
  if (isDlc) return needBase();
  return { state: 'failed', msg: `A Steam não confirmou a licença (${tried.join('; ')}).` };
}

export async function claimSteam(game) {
  const { appid, packageid } = game.claim;
  return runInBackgroundTab(`https://store.steampowered.com/app/${appid}/`, steamClaimInPage, [appid, packageid]);
}

// ---------- GOG ----------
// O giveaway da GOG aparece na home. Tentamos o endpoint usado pelo banner;
// se não der, clicamos no botão do banner.
async function gogClaimInPage() {
  let logged = false;
  try {
    const ud = await fetch('/userData.json', { credentials: 'include' }).then((r) => r.json());
    logged = !!ud?.isLoggedIn;
  } catch (_) {}
  if (!logged) return { state: 'login', msg: 'Não está logado na GOG' };

  for (const method of ['GET', 'POST']) {
    try {
      const r = await fetch('/giveaway/claim', { method, credentials: 'include' });
      if (r.ok) return { state: 'claimed', msg: 'Giveaway da GOG resgatado' };
      if (r.status === 409) return { state: 'owned', msg: 'Já resgatado na GOG' };
    } catch (_) {}
  }

  const btn = [...document.querySelectorAll('[selenium-id="giveawayCta"], .giveaway button, .giveaway a, button')].find((b) =>
    /add to library|adicionar à biblioteca|claim|resgatar/i.test(b.textContent ?? '')
  );
  if (btn) {
    btn.click();
    await new Promise((r) => setTimeout(r, 3000));
    return { state: 'claimed', msg: 'Cliquei no botão do giveaway. Confira sua biblioteca na GOG.' };
  }
  return { state: 'failed', msg: 'Nenhum giveaway resgatável na home da GOG agora (pode ser key de outro site).' };
}

export async function claimGog(_game) {
  return runInBackgroundTab('https://www.gog.com/pt/', gogClaimInPage);
}

// ---------- Epic ----------
// A Epic usa um checkout com possível captcha. A extensão abre a página do jogo
// visível e o content script clica "Obter" e "Fazer pedido". Se aparecer captcha,
// para e pede para o usuário terminar: a extensão não tenta resolver captcha.
export async function claimEpic(game) {
  await chrome.storage.local.set({ epicPending: { slug: game.claim.slug, id: game.id, ts: Date.now() } });
  await chrome.tabs.create({ url: game.url, active: true });
  return { state: 'pending', msg: 'Página aberta. Resgate em andamento na aba da Epic.' };
}

// ---------- Amazon (Prime / Luna) ----------
// Sem automação: a página de resgate muda com frequência e muitos jogos viram
// códigos para Epic/GOG. Abrimos a página certa para o usuário.
export async function claimAmazon(_game) {
  await chrome.tabs.create({ url: 'https://luna.amazon.com/claims/home', active: true });
  return { state: 'opened', msg: 'Página de resgate do Prime (Luna) aberta' };
}

export const CLAIMERS = {
  steam: claimSteam,
  gog: claimGog,
  epic: claimEpic,
  amazon: claimAmazon,
};

// ---------- Detecção de login (pelos cookies, aproximada) ----------
const LOGIN_COOKIES = {
  steam: { url: 'https://store.steampowered.com', names: ['steamLoginSecure'] },
  epic: { url: 'https://store.epicgames.com', names: ['EPIC_SSO', 'EPIC_SSO_RM', 'EPIC_EG1', 'EPIC_BEARER_TOKEN'] },
  gog: { url: 'https://www.gog.com', names: ['gog-al'] },
  amazon: { url: 'https://www.amazon.com', names: ['at-main', 'x-main'] },
};

export async function detectLogins() {
  const out = {};
  for (const [platform, { url, names }] of Object.entries(LOGIN_COOKIES)) {
    try {
      const cookies = await chrome.cookies.getAll({ url });
      out[platform] = cookies.some((c) => names.includes(c.name));
    } catch (_) {
      out[platform] = false;
    }
  }
  return out;
}

export const LOGIN_URLS = {
  steam: 'https://store.steampowered.com/login/',
  epic: 'https://store.epicgames.com/login',
  gog: 'https://www.gog.com/pt/#openlogin',
  amazon: 'https://luna.amazon.com/claims/home',
};
