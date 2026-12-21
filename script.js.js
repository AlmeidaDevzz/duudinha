(() => {
  'use strict';

  // =========================================================
  //  CONFIGURAÇÕES  (pode mexer à vontade)
  // =========================================================
  const CONFIG = {
    lirios: 7,                         // quantos lírios aparecem ao mesmo tempo
    densidade: 1,                      // 1 = normal | 0.6 = mais leve | 1.5 = mais detalhe (pesa mais)
    subida: [0.06, 0.12],              // velocidade de subida (fração da altura da tela por segundo)
    giro: [0.3, 0.8],                  // velocidade de giro (radianos por segundo)
    tamanhoFonte: 12,                  // tamanho dos caracteres em px
    fonte: "Consolas, 'Courier New', monospace",
    caracteres: ['0', '1', '+', '*', ':', '·', 'x', '/', '=', '|'],
    estrelas: 170,
    corFundoTopo: '#02030a',
    corFundoBase: '#071029',
    mensagem: ''                       // texto que aparece suavemente sobre as flores (vazio = não mostra). Use \n para quebrar linha
  };

  // =========================================================
  //  UTILITÁRIOS
  // =========================================================
  // Detecta celular/tablet (tela de toque ou tela pequena) para ajustar o desempenho
  const ehCelular = window.matchMedia('(pointer: coarse)').matches ||
                    Math.min(window.innerWidth, window.innerHeight) < 600;
  const DENSIDADE = ehCelular ? CONFIG.densidade * 0.6 : CONFIG.densidade;  // celular: menos pontos
  const NUM_LIRIOS = ehCelular ? 5 : CONFIG.lirios;                         // celular: menos lírios
  const FATOR_TAMANHO = ehCelular ? 0.26 : 0.2;                             // celular: flores um pouco maiores

  const TAU = Math.PI * 2;
  const DISTANCIA = 4.5;               // "distância da câmera": maior = menos perspectiva
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const mistura = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

  // Paleta: azul (0-11) · verde das folhas (12-17) · brilho do miolo (18-20)
  const PALETA = [];
  for (let i = 0; i < 12; i++) PALETA.push(mistura([8, 22, 80], [72, 118, 230], i / 11));
  for (let i = 0; i < 6; i++)  PALETA.push(mistura([10, 44, 34], [62, 150, 104], i / 5));
  PALETA.push([120, 165, 255], [165, 200, 255], [205, 225, 255]);

  const GRUPOS = {
    azul:  { ini: 0,  nv: 12 },
    verde: { ini: 12, nv: 6 },
    miolo: { ini: 18, nv: 3 }
  };

  // =========================================================
  //  TELA
  // =========================================================
  const canvas = document.getElementById('tela');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let atlas = [];                       // caracteres já pintados em cada cor (desenho rápido)
  let spriteW = 0, spriteH = 0;         // tamanho real do sprite (pixels da tela)
  let spriteCssW = 0, spriteCssH = 0;   // tamanho do sprite em pixels CSS
  let estrelas = [];
  let lirios = [];
  const halo = document.createElement('canvas');   // halo azul pré-desenhado
  halo.width = halo.height = 256;
  {
    const hg = halo.getContext('2d');
    const grad = hg.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(60, 110, 255, 0.2)');
    grad.addColorStop(1, 'rgba(60, 110, 255, 0)');
    hg.fillStyle = grad;
    hg.fillRect(0, 0, 256, 256);
  }
  let proximoLirio = 0;
  let ultimo = performance.now();
  let tempo = 0;

  // =========================================================
  //  MODELO 3D DO LÍRIO (gerado uma vez; depois só gira e é projetado)
  // =========================================================
  function gerarModelo() {
    const P = { x: [], y: [], z: [], b: [], ch: [], shim: [], ini: [], nv: [] };

    const add = (x, y, z, b, grupo) => {
      P.x.push(x); P.y.push(y); P.z.push(z); P.b.push(b);
      P.ch.push((Math.random() * CONFIG.caracteres.length) | 0);
      P.shim.push(Math.random() < 0.05 ? Math.random() : 0);
      P.ini.push(grupo.ini);
      P.nv.push(grupo.nv);
    };

    // Espalha pontos numa faixa curva (pétala ou folha) que sai de (ox, oy, oz)
    function faixa({ ox, oy, oz, ang, comp, larg, elevIni, elevFim, qtd, grupo }) {
      const N = 40;
      const curva = [[0, 0]];                       // linha central: [distância do centro, altura]
      let r = 0, h = 0;
      for (let j = 1; j <= N; j++) {
        const el = elevIni + (elevFim - elevIni) * (j / N);   // o ângulo muda ao longo da pétala
        r += Math.cos(el) * comp / N;
        h += Math.sin(el) * comp / N;
        curva.push([r, h]);
      }
      const dx = Math.cos(ang), dz = Math.sin(ang);          // direção "para fora"
      const lx = -dz, lz = dx;                               // direção lateral
      // largura: 0 na base, máxima no meio, 0 na ponta
      const forma = t => Math.sin(Math.PI * Math.pow(t, 0.65));

      for (let k = 0; k < qtd; k++) {
        let u;
        do { u = Math.random(); } while (Math.random() > forma(u));   // mais pontos onde é mais larga
        // posição across (-1 a 1); parte dos pontos vai para as bordas, desenhando o contorno da pétala
        const v = Math.random() < 0.35 ? (Math.random() < 0.5 ? -1 : 1) * rand(0.86, 1) : rand(-1, 1);
        const [r0, h0] = curva[Math.round(u * N)];
        const f = forma(u);
        const lat = larg * f * v;
        const curl = 0.12 * larg * f * v * v;                           // bordas levantam (forma de cálice)
        const borda = Math.abs(v) > 0.82;
        const veia = Math.abs(v) < 0.05;
        const b = borda ? rand(0.85, 1) : veia ? rand(0.8, 0.95) : rand(0.3, 0.8);
        add(ox + dx * r0 + lx * lat, oy + h0 + curl, oz + dz * r0 + lz * lat, b, grupo);
      }
    }

    // 6 pétalas: sobem em cálice na base e se curvam para fora na ponta
    for (let k = 0; k < 6; k++) {
      faixa({
        ox: 0, oy: 0, oz: 0,
        ang: (k / 6) * TAU,
        comp: 1.0, larg: 0.36,
        elevIni: 1.25, elevFim: -0.25,
        qtd: Math.round(230 * DENSIDADE),
        grupo: GRUPOS.azul
      });
    }

    // 6 estames: fios curtos com "anterinhas" brilhantes
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * TAU + Math.PI / 6;
      const dx = Math.cos(ang), dz = Math.sin(ang);
      for (let j = 0; j < 12; j++) {
        const t = j / 12;
        add(dx * t * 0.45, 0.1 + t * 0.45, dz * t * 0.45, rand(0.4, 0.6), GRUPOS.miolo);
      }
      for (let j = 0; j < 8; j++) {
        add(dx * 0.45 + rand(-0.04, 0.04), 0.55 + rand(-0.04, 0.04), dz * 0.45 + rand(-0.04, 0.04), 1, GRUPOS.miolo);
      }
    }

    // pistilo central, alto, com a ponta em 3 "lóbulos"
    for (let j = 0; j < 20; j++) {
      add(rand(-0.02, 0.02), 0.05 + (j / 20) * 0.7, rand(-0.02, 0.02), rand(0.5, 0.75), GRUPOS.miolo);
    }
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU;
      for (let j = 0; j < 6; j++) {
        const t = (j / 6) * 0.1;
        add(Math.cos(a) * t, 0.75 + t * 0.4, Math.sin(a) * t, 1, GRUPOS.miolo);
      }
    }

    // caule (desce a partir da flor) e duas folhas verdes
    const CAULE = 3.8;
    const nCaule = Math.round(70 * DENSIDADE);
    for (let j = 0; j < nCaule; j++) {
      const h = -(j / nCaule) * CAULE;
      const lado = j % 2 ? 0.025 : -0.025;       // dois fios bem juntinhos
      add(lado, h, 0, rand(0.35, 0.75), GRUPOS.verde);
    }
    faixa({
      ox: 0, oy: -1.0, oz: 0, ang: 0.6,
      comp: 1.4, larg: 0.22, elevIni: 0.5, elevFim: -0.3,
      qtd: Math.round(200 * DENSIDADE), grupo: GRUPOS.verde
    });
    faixa({
      ox: 0, oy: -2.2, oz: 0, ang: 3.5,
      comp: 1.5, larg: 0.22, elevIni: 0.45, elevFim: -0.35,
      qtd: Math.round(200 * DENSIDADE), grupo: GRUPOS.verde
    });

    return {
      n: P.x.length,
      x: Float32Array.from(P.x),
      y: Float32Array.from(P.y),
      z: Float32Array.from(P.z),
      b: Float32Array.from(P.b),
      ch: Uint8Array.from(P.ch),
      shim: Float32Array.from(P.shim),
      ini: Uint8Array.from(P.ini),
      nv: Uint8Array.from(P.nv)
    };
  }
  const MODELO = gerarModelo();

  // =========================================================
  //  ATLAS DE CARACTERES: cada caractere pintado em cada cor (bem mais rápido)
  // =========================================================
  function criarAtlas() {
    const fs = CONFIG.tamanhoFonte * dpr;
    spriteW = Math.ceil(fs * 0.9) + 2;
    spriteH = Math.ceil(fs * 1.2) + 2;
    spriteCssW = spriteW / dpr;
    spriteCssH = spriteH / dpr;
    atlas = [];
    for (const ch of CONFIG.caracteres) {
      for (const cor of PALETA) {
        const c = document.createElement('canvas');
        c.width = spriteW;
        c.height = spriteH;
        const cg = c.getContext('2d');
        cg.font = `${fs}px ${CONFIG.fonte}`;
        cg.textAlign = 'center';
        cg.textBaseline = 'middle';
        cg.fillStyle = `rgb(${cor[0]}, ${cor[1]}, ${cor[2]})`;
        cg.fillText(ch, spriteW / 2, spriteH / 2);
        atlas.push(c);
      }
    }
  }

  // =========================================================
  //  ESTRELINHAS
  // =========================================================
  function criarEstrelas() {
    estrelas = Array.from({ length: CONFIG.estrelas }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: rand(0.4, 1.3),
      fase: rand(0, TAU),
      vel: rand(0.6, 2)
    }));
  }

  // =========================================================
  //  LÍRIOS
  // =========================================================
  function novoLirio(yInicial) {
    const perto = Math.random();                // 0 = longe, 1 = perto
    return {
      x: rand(0.08, 0.92),                      // posição horizontal (fração da largura)
      y: yInicial,                              // posição vertical (fração da altura)
      vel: rand(CONFIG.subida[0], CONFIG.subida[1]) * (0.7 + 0.6 * perto),
      giro: rand(0, TAU),
      velGiro: (Math.random() < 0.5 ? -1 : 1) * rand(CONFIG.giro[0], CONFIG.giro[1]),
      inclina: rand(0.85, 1.15),                // quanto a flor "olha" para o espectador
      fase: rand(0, TAU),
      escala: 0.55 + 0.6 * perto,               // tamanho (os próximos são maiores)
      balanco: rand(0.004, 0.015),
      velBalanco: rand(0.3, 0.7)
    };
  }

  function desenharLirio(l, t) {
    const cosG = Math.cos(l.giro), sinG = Math.sin(l.giro);       // giro em torno do eixo vertical
    const inc = l.inclina + 0.12 * Math.sin(t * 0.5 + l.fase);   // balanço suave da inclinação
    const cosA = Math.cos(inc), sinA = Math.sin(inc);
    const S = Math.min(W, H) * FATOR_TAMANHO * l.escala;                    // tamanho em px
    const fade = clamp((1.2 - l.y) / 0.25, 0, 1) * clamp((l.y + 0.25) / 0.25, 0, 1);
    if (fade <= 0) return;

    const cx = (l.x + Math.sin(t * l.velBalanco + l.fase) * l.balanco) * W;
    const cy = l.y * H;

    // halo azul por trás da flor (usa uma imagem pronta, bem mais leve que gradiente a cada quadro)
    const raio = S * 2;
    ctx.globalAlpha = 0.9 * fade;
    ctx.drawImage(halo, cx - raio, cy - raio, raio * 2, raio * 2);
    ctx.globalAlpha = 1;

    const M = MODELO;
    const nPal = PALETA.length;
    const nCh = CONFIG.caracteres.length;

    for (let i = 0; i < M.n; i++) {
      const x = M.x[i], y = M.y[i], z = M.z[i];

      // gira (eixo Y) e inclina (eixo X)
      const x1 = x * cosG + z * sinG;
      const z1 = -x * sinG + z * cosG;
      const y2 = y * cosA - z1 * sinA;
      const z2 = y * sinA + z1 * cosA;

      // perspectiva: o que está mais perto fica maior
      const f = DISTANCIA / (DISTANCIA - z2);

      // brilho: a frente é mais forte, o verso mais apagado
      const prof = clamp((0.6 + 0.4 * z2) * fade, 0, 1);
      if (prof < 0.04) continue;
      const nivel = (M.b[i] * prof * (M.nv[i] - 1) + 0.5) | 0;

      // alguns caracteres trocam de forma, dando um efeito de cintilação
      let ch = M.ch[i];
      if (M.shim[i] > 0) ch = (ch + ((t * 5 + M.shim[i] * 40) | 0)) % nCh;

      ctx.drawImage(
        atlas[ch * nPal + M.ini[i] + nivel],
        cx + x1 * f * S - spriteCssW / 2,
        cy - y2 * f * S - spriteCssH / 2,
        spriteCssW,
        spriteCssH
      );
    }
  }

  function atualizar(dt) {
    proximoLirio -= dt;
    if (lirios.length < NUM_LIRIOS && proximoLirio <= 0) {
      lirios.push(novoLirio(1.2));           // nasce logo abaixo da tela
      proximoLirio = rand(1.5, 3.5);
    }
    for (const l of lirios) {
      l.y -= l.vel * dt;                     // sobe
      l.giro += l.velGiro * dt;              // gira
    }
    lirios = lirios.filter(l => l.y > -0.3); // remove os que saíram pelo topo
  }

  // =========================================================
  //  LOOP PRINCIPAL
  // =========================================================
  function quadro(agora) {
    const dt = Math.min(0.05, (agora - ultimo) / 1000);
    ultimo = agora;
    tempo += dt;
    atualizar(dt);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';

    // fundo
    const fundo = ctx.createLinearGradient(0, 0, 0, H);
    fundo.addColorStop(0, CONFIG.corFundoTopo);
    fundo.addColorStop(1, CONFIG.corFundoBase);
    ctx.fillStyle = fundo;
    ctx.fillRect(0, 0, W, H);

    // estrelinhas piscando
    for (const s of estrelas) {
      const brilho = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(tempo * s.vel + s.fase));
      ctx.fillStyle = `rgba(170, 200, 255, ${0.8 * brilho})`;
      ctx.fillRect(s.x * W, s.y * H, s.r, s.r);
    }

    // lírios (os mais distantes primeiro, para os próximos ficarem por cima)
    lirios.sort((a, b) => a.escala - b.escala);
    for (const l of lirios) desenharLirio(l, tempo);

    requestAnimationFrame(quadro);
  }

  // =========================================================
  //  INÍCIO
  // =========================================================
  function ajustarTela() {
    const novoDpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.round(W * novoDpr);
    canvas.height = Math.round(H * novoDpr);
    if (novoDpr !== dpr || atlas.length === 0) {
      dpr = novoDpr;
      criarAtlas();
    }
  }

  ajustarTela();
  criarEstrelas();

  // começa com lírios já espalhados pela tela
  for (let i = 0; i < NUM_LIRIOS; i++) lirios.push(novoLirio(rand(0.1, 1.05)));

  window.addEventListener('resize', ajustarTela);

  // mensagem opcional (CONFIG.mensagem): aparece suavemente após 2,5 segundos
  const elMensagem = document.getElementById('mensagem');
  if (CONFIG.mensagem) {
    elMensagem.textContent = CONFIG.mensagem;
    setTimeout(() => elMensagem.classList.add('visivel'), 2500);
  }

  // clicar na tela faz nascer um lírio naquele ponto (até 12 ao mesmo tempo)
  canvas.addEventListener('pointerdown', e => {
    if (lirios.length >= 12) return;
    const novo = novoLirio(e.clientY / H);
    novo.x = e.clientX / W;
    lirios.push(novo);
  });

  requestAnimationFrame(quadro);
})();
