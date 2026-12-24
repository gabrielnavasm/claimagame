# Claimagame 🎮

Extensão para Google Chrome que encontra jogos grátis (100% de desconto, para manter) na **Steam**, **Epic Games**, **GOG** e **Amazon Prime (Luna)** e tenta resgatar sozinha usando a conta que você já tem logada no navegador.

## Recursos
- Verificação automática 2x por dia (horários configuráveis) e ao abrir o Chrome se algum horário foi perdido.
- Resgate automático de cada jogo novo encontrado (Steam, GOG e Epic).
- Notificações de jogos novos e de resgates.
- Botão **Copiar** em cada jogo e **Copiar todos** para mandar uma mensagem organizada aos amigos (nome, loja, prazo e link).
- Aviso claro quando uma DLC não pode ser resgatada porque você não tem o jogo base.
- **Busca de preços**: pesquise um jogo pelo nome e veja o preço atual no Brasil e a mínima histórica.
- Clique na foto ou no nome do jogo para abrir a página dele.

## Instalação
1. Baixe este repositório (**Code → Download ZIP**) e descompacte.
2. Abra `chrome://extensions` e ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta `extension`.
4. Nas **Configurações** da extensão, use os botões **Entrar** para fazer login em cada loja.

## Busca de preços e mínima histórica
| O que aparece | De onde vem |
|---|---|
| Preço atual na Steam e na GOG, em reais | APIs das próprias lojas |
| Menor preço atual e mínima histórica no Brasil, separados em lojas oficiais e revendedores de chaves | [GG.deals](https://gg.deals), com uma chave gratuita por pessoa |
| Epic, Nuuvem, Instant Gaming, G2A e Eneba | Botão que abre a busca da loja, porque elas não têm API pública de preço |

Para ligar a mínima histórica, gere uma chave em [gg.deals/api](https://gg.deals/api/) e cole em **Configurações → Busca de preços**. A API não diz em qual loja foi a mínima; o link para o GG.deals mostra.

Chaves de revendedores podem ter trava de região. Confira se a chave ativa no Brasil antes de comprar.

## Como cada loja funciona
| Loja | Onde busca | Como resgata |
|---|---|---|
| Steam | Busca oficial da loja (grátis + em promoção) | Automático numa aba em segundo plano, pelo mesmo pedido que o botão "Adicionar à conta" faz |
| Epic Games | API pública de jogos grátis da Epic | Abre a página do jogo e clica em "Obter" e "Fazer pedido". Se a Epic pedir captcha, você termina na aba |
| GOG | [GamerPower](https://www.gamerpower.com) | Tenta o giveaway da página inicial da GOG |
| Amazon Prime (Luna) | [GamerPower](https://www.gamerpower.com) | Abre a página de resgate do Prime |

## Privacidade e segurança
- A extensão **não pede e não guarda senha**. "Conectar a conta" significa estar logado na loja neste Chrome; o resgate usa essa sessão.
- Nenhum dado sai do seu navegador além das requisições às próprias lojas, à API do GamerPower e, quando você busca um preço, às buscas da Steam e da GOG (nome do jogo) e à API do GG.deals (código do jogo e sua chave).
- A extensão **não resolve captchas**.

## Limitações
- Resgate de DLC exige o jogo base na conta (regra da Steam).
- Os fluxos da Epic e da GOG dependem do HTML atual dos sites e podem quebrar quando as lojas mudarem. Issues e PRs são bem-vindos!
- Automatizar resgates pode ir contra os termos de uso de algumas lojas. Use por sua conta e risco.

## Contribuindo
Abra uma [issue](https://github.com/gabrielnavasm/claimagame/issues) com o problema (um print do popup ajuda muito) ou mande um pull request.

## Autor
Criado por **Gabriel Navas Marques** · gabrielnavasm@gmail.com

Me ajude a comprar mais jogos! 😁 Pix (chave aleatória): `b65a66f1-7983-47f9-98c1-80fd6504a0e6`

Dados de GOG/Amazon fornecidos por [GamerPower.com](https://www.gamerpower.com).

## Licença
[MIT](LICENSE)
