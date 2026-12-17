// Resgate assistido na Epic Games Store.
// Só age quando a própria extensão abriu o resgate (epicPending recente).
// Nunca tenta resolver captcha: se aparecer, avisa e deixa para o usuário.
(async () => {
  const MAX_AGE_MS = 10 * 60 * 1000;
  const { epicPending } = await chrome.storage.local.get('epicPending');
  if (!epicPending || Date.now() - epicPending.ts > MAX_AGE_MS) return;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const report = (state, msg) => chrome.runtime.sendMessage({ type: 'epicResult', state, msg });
  const textOf = (el) => (el?.textContent ?? '').trim();

  async function waitFor(fn, timeoutMs = 30000, stepMs = 500) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(stepMs);
    }
    return null;
  }

  const findButton = (re) => [...document.querySelectorAll('button')].find((b) => re.test(textOf(b)) && !b.disabled);
  const hasCaptcha = () =>
    !!document.querySelector('iframe[src*="hcaptcha"], iframe[src*="talon"], iframe[src*="captcha"], #h_captcha_challenge_checkout_free_prod');

  const isPurchaseFrame = location.pathname.startsWith('/purchase');
  const isTop = window.top === window;

  if (isPurchaseFrame) {
    // Checkout dentro do iframe.
    const eula = document.querySelector('input[type="checkbox"]#agree, input[type="checkbox"][name*="agree" i]');
    if (eula && !eula.checked) eula.click();

    const placeOrder = await waitFor(
      () => document.querySelector('button.payment-order-confirm__btn:not([disabled])') || findButton(/fazer pedido|place order|finalizar pedido/i),
      30000
    );
    if (!placeOrder) return;
    placeOrder.click();

    const outcome = await waitFor(() => {
      if (hasCaptcha()) return 'captcha';
      if (/obrigado|thank you|thanks for your order/i.test(document.body.innerText)) return 'claimed';
      return null;
    }, 60000);
    if (outcome === 'captcha') report('captcha', 'A Epic pediu captcha. Termine na aba aberta.');
    else if (outcome === 'claimed') report('claimed', 'Adicionado à biblioteca da Epic');
    return;
  }

  if (!isTop) return;
  if (!location.pathname.includes(`/p/${epicPending.slug}`)) return;

  // Página do produto.
  const CTA_RE = /na biblioteca|in library|^obter$|^get$|^adquirir$|entrar|sign in/i;
  const findCta = () =>
    document.querySelector('[data-testid="purchase-cta-button"]') ||
    [...document.querySelectorAll('button, a[role="button"]')].find((b) => CTA_RE.test(textOf(b)));
  const cta = await waitFor(findCta, 30000);
  if (!cta) {
    report('failed', 'Não achei o botão de obter na página da Epic');
    return;
  }
  const ctaText = textOf(cta);
  if (/na biblioteca|in library|possui|owned/i.test(ctaText)) {
    report('owned', 'Já está na sua biblioteca da Epic');
    return;
  }
  if (/entrar|sign in|log in/i.test(ctaText)) {
    report('login', 'Não está logado na Epic');
    return;
  }
  if (!/obter|get|grátis|free/i.test(ctaText) || cta.disabled) {
    report('failed', `Botão inesperado na Epic: "${ctaText}"`);
    return;
  }
  cta.click();

  // Alguns jogos mostram um aviso antes do checkout (ex.: "Continuar").
  await sleep(2000);
  const cont = findButton(/^continuar$|^continue$/i);
  if (cont) cont.click();

  // Confirma pelo botão mudando para "Na biblioteca".
  const done = await waitFor(() => {
    const b = findCta();
    return b && /na biblioteca|in library/i.test(textOf(b));
  }, 180000, 1500);
  if (done) report('claimed', 'Adicionado à biblioteca da Epic');
})();
