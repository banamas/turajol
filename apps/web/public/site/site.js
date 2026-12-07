/* TuraJol — сайт. Навигация, появление блоков, точечная карта Казахстана, подписи к фото. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* --- шапка: фон после прокрутки, мобильное меню --- */
  const nav = $('.nav');
  const onScroll = () => nav.classList.toggle('is-solid', scrollY > 40);
  onScroll();
  addEventListener('scroll', onScroll, { passive: true });

  const burger = $('.nav__burger');
  const mnav = $('#mnav');
  const setMenu = (open) => {
    burger.setAttribute('aria-expanded', String(open));
    mnav.classList.toggle('is-open', open);
    if (open) nav.classList.add('is-solid'); else onScroll();
  };
  burger.addEventListener('click', () => setMenu(burger.getAttribute('aria-expanded') !== 'true'));
  $$('a', mnav).forEach((a) => a.addEventListener('click', () => setMenu(false)));

  /* --- появление блоков при прокрутке --- */
  const revealTargets = [
    '.sec-head', '.pcard', '.value__head h2', '.pains li', '.steps li', '.ai__grid > div',
    '.shot', '.mods li', '.try', '.pros li', '.site', '.tbl-wrap', '.tam__row', '.map', '.gtm__stages li',
    '.channels li', '.bm__card', '.whys li', '.fin', '.ask', '.road li', '.targets', '.people li', '.cta__in',
  ];
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('is-in');
      io.unobserve(e.target);
    }
  }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
  revealTargets.forEach((sel) => $$(sel).forEach((el, i) => {
    el.classList.add('rv');
    el.style.transitionDelay = `${(i % 6) * 70}ms`;
    io.observe(el);
  }));
  const feed = $('.feed');
  if (feed) io.observe(feed);
  // Подстраховка: если наблюдатель не сработал (старый браузер, фоновая вкладка), блок всё равно покажется.
  const revealVisible = () => {
    for (const e of $$('.rv:not(.is-in), .feed:not(.is-in)')) {
      if (e.getBoundingClientRect().top < innerHeight * 0.95) e.classList.add('is-in');
    }
  };
  addEventListener('scroll', () => requestAnimationFrame(revealVisible), { passive: true });
  setTimeout(revealVisible, 600);

  /* --- карта Казахстана: точки по контуру, промышленные центры, маршруты --- */
  // Упрощённый контур страны (долгота, широта) — для точечной карты точности хватает.
  const KZ = [
    [46.6, 48.5], [47.1, 50.2], [48.6, 50.6], [50.7, 51.6], [52.4, 51.5], [54.6, 51.0], [55.7, 50.6],
    [57.4, 51.0], [58.9, 50.7], [60.1, 50.9], [61.4, 50.8], [61.6, 51.3], [60.1, 51.9], [61.0, 52.9],
    [60.8, 53.6], [62.0, 53.9], [65.2, 54.4], [67.0, 54.9], [69.2, 55.4], [70.8, 55.2], [71.2, 54.2],
    [73.4, 53.8], [73.7, 54.1], [76.0, 54.3], [76.8, 53.5], [78.0, 52.5], [80.1, 50.9], [81.5, 50.8],
    [83.4, 51.0], [85.0, 50.0], [86.8, 49.8], [87.3, 49.1], [86.0, 48.5], [85.6, 47.1], [83.0, 47.2],
    [82.3, 45.5], [80.0, 45.0], [80.2, 42.2], [79.0, 42.8], [76.0, 42.9], [74.2, 43.2], [73.5, 42.5],
    [71.8, 42.8], [70.9, 42.3], [69.0, 41.4], [68.4, 40.7], [66.6, 41.2], [66.5, 42.0], [65.8, 42.9],
    [62.0, 43.5], [61.0, 44.4], [58.5, 45.6], [56.0, 45.0], [56.0, 41.3], [55.0, 41.3], [53.0, 42.1],
    [52.7, 42.6], [51.3, 43.2], [50.3, 44.6], [51.0, 45.0], [53.1, 45.3], [53.0, 46.8], [51.5, 47.0],
    [49.2, 46.5], [48.6, 46.8], [48.0, 47.7],
  ];
  const C = { metal: '#f6b23c', cement: '#e9eef6', grain: '#b6e36a', oil: '#4cc9f0', pilot: '#ff6b4a' };
  const CITIES = [
    { n: 'Пилоты · СКО', p: [69.15, 54.87], c: 'pilot' },
    { n: 'Астана', p: [71.45, 51.15], c: 'hub' },
    { n: 'Алматы', p: [76.9, 43.25], c: 'hub' },
    { n: 'Темиртау', p: [72.95, 50.05], c: 'metal' },
    { n: 'Павлодар', p: [76.95, 52.3], c: 'metal' },
    { n: 'Экибастуз', p: [75.3, 51.7], c: 'metal', hide: true },
    { n: 'Усть-Каменогорск', p: [82.6, 49.95], c: 'metal', at: 'below' },
    { n: 'Жезказган', p: [67.7, 47.8], c: 'metal' },
    { n: 'Рудный', p: [63.1, 52.95], c: 'metal', hide: true },
    { n: 'Шымкент', p: [69.6, 42.3], c: 'cement' },
    { n: 'Семей', p: [80.25, 50.4], c: 'cement', hide: true },
    { n: 'Костанай', p: [63.6, 53.2], c: 'grain', at: 'left' },
    { n: 'Кокшетау', p: [69.4, 53.3], c: 'grain' },
    { n: 'Атырау', p: [51.9, 47.1], c: 'oil' },
    { n: 'Актау', p: [51.2, 43.65], c: 'oil' },
    { n: 'Актобе', p: [57.2, 50.3], c: 'metal' },
    { n: 'Нур жолы', p: [80.25, 44.2], c: 'oil' },
  ];
  const ROUTES = [
    ['Пилоты · СКО', 'Кокшетау', 'pilot'], ['Пилоты · СКО', 'Костанай', 'pilot'],
    ['Темиртау', 'Астана', 'metal'], ['Павлодар', 'Астана', 'metal'], ['Экибастуз', 'Павлодар', 'metal'],
    ['Жезказган', 'Темиртау', 'metal'], ['Усть-Каменогорск', 'Семей', 'metal'], ['Семей', 'Павлодар', 'cement'],
    ['Шымкент', 'Алматы', 'cement'], ['Шымкент', 'Жезказган', 'cement'],
    ['Костанай', 'Астана', 'grain'], ['Кокшетау', 'Астана', 'grain'], ['Рудный', 'Костанай', 'grain'],
    ['Атырау', 'Актобе', 'oil'], ['Актау', 'Атырау', 'oil'], ['Алматы', 'Нур жолы', 'oil'], ['Актобе', 'Костанай', 'metal'],
  ];

  const map = $('#map');
  if (map) {
    const W = 700, H = 400, lon0 = 45.8, lon1 = 88.2, lat0 = 40.3, lat1 = 55.8;
    const k = Math.cos((48 * Math.PI) / 180);
    const sx = W / ((lon1 - lon0) * k), sy = H / (lat1 - lat0);
    const s = Math.min(sx, sy);
    const ox = (W - (lon1 - lon0) * k * s) / 2, oy = (H - (lat1 - lat0) * s) / 2;
    const proj = ([lo, la]) => [ox + (lo - lon0) * k * s, oy + (lat1 - la) * s];
    const poly = KZ.map(proj);
    const inside = (x, y) => {
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs, parent) => {
      const e = document.createElementNS(NS, tag);
      for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v);
      parent?.appendChild(e);
      return e;
    };
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' }, map);
    const dots = el('g', {}, svg);
    const step = 7.2;
    for (let y = step / 2; y < H; y += step) {
      for (let x = step / 2; x < W; x += step) {
        if (inside(x, y)) el('circle', { class: 'dot', cx: x.toFixed(1), cy: y.toFixed(1), r: 1.7 }, dots);
      }
    }
    const byName = Object.fromEntries(CITIES.map((c) => [c.n, c]));
    const routes = el('g', {}, svg);
    for (const [a, b, kind] of ROUTES) {
      const [x1, y1] = proj(byName[a].p), [x2, y2] = proj(byName[b].p);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, dx = x2 - x1, dy = y2 - y1;
      const bend = 0.18;
      const cx = mx - dy * bend, cy = my + dx * bend;
      el('path', { class: 'route', d: `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`, stroke: C[kind], color: C[kind],
        style: `animation-delay:-${(Math.random() * 1.6).toFixed(2)}s` }, routes);
    }
    const cities = el('g', {}, svg);
    for (const c of CITIES) {
      const [x, y] = proj(c.p);
      const color = c.c === 'hub' ? '#ffffff' : C[c.c];
      const big = c.c === 'pilot' ? 1.6 : c.c === 'hub' ? 1.35 : 1;
      const g = el('g', { class: 'city' }, cities);
      el('circle', { class: 'pulse', cx: x, cy: y, r: 4.5 * big, stroke: color,
        style: `animation-delay:-${(Math.random() * 2.6).toFixed(2)}s` }, g);
      el('circle', { class: 'core', cx: x, cy: y, r: 4 * big, fill: color }, g);
      if (!c.hide) {
        const right = x < W - 110 && c.at !== 'left';
        const t = c.at === 'below'
          ? el('text', { x, y: y + 6, dy: '1em', 'text-anchor': 'middle' }, g)
          : el('text', { x: right ? x + 9 : x - 9, y: y + 4, 'text-anchor': right ? 'start' : 'end' }, g);
        t.textContent = c.n;
        if (c.c === 'hub') t.style.fontWeight = '700';
        if (c.c === 'pilot') { t.style.fontWeight = '700'; t.style.fill = C.pilot; }
      }
    }
  }

  /* --- график выручки: подсказка при наведении и касании --- */
  const chart = $('.chart');
  if (chart) {
    const tip = $('.chart__tip', chart);
    const show = (col) => {
      tip.textContent = col.dataset.tip;
      tip.hidden = false;
      const cr = chart.getBoundingClientRect(), r = col.getBoundingClientRect();
      const left = Math.min(Math.max(r.left - cr.left + r.width / 2 - tip.offsetWidth / 2, 0), cr.width - tip.offsetWidth);
      tip.style.left = `${left}px`;
      tip.style.top = `${Math.max(r.top - cr.top - tip.offsetHeight - 40, -10)}px`;
    };
    $$('.chart__col', chart).forEach((col) => {
      col.addEventListener('mouseenter', () => show(col));
      col.addEventListener('click', () => show(col));
      col.addEventListener('mouseleave', () => { tip.hidden = true; });
    });
  }

  /* --- подписи к фото (лицензии CC требуют автора и ссылку) --- */
  const CREDITS = [
    ['Главное фото — цементный завод Obourg', 'Jean-Pol GRANDMONT', 'CC BY 2.5', 'https://commons.wikimedia.org/wiki/File:Obourg_JPG01.jpg'],
    ['Цементный завод Mannersdorf (финальный блок)', 'C.Stadler/Bwag', 'CC BY-SA 4.0', 'https://commons.wikimedia.org/wiki/File:Mannersdorf_am_Leithagebirge_-_Zementwerk.JPG'],
    ['Конвертерный цех Qarmet', 'DDEKK', 'CC0', 'https://commons.wikimedia.org/wiki/File:%D0%9A%D0%BE%D0%BD%D0%B2%D0%B5%D1%80%D1%82%D0%B5%D1%80%D0%BD%D1%8B%D0%B9_%D1%86%D0%B5%D1%85_Qarmet.jpg'],
    ['Карьер Кызыл, Абайская область', 'Djlik1', 'CC BY-SA 4.0', "https://commons.wikimedia.org/wiki/File:Solidcore%27s_Kyzyl_open_pit_mine_in_Abai_Region,_Kazakhstan.jpg"],
    ['Зерновой терминал в Казахстане', 'SunSeekerSpb', 'CC BY-SA 4.0', 'https://commons.wikimedia.org/wiki/File:%D0%97%D0%B5%D1%80%D0%BD%D0%BE%D0%B2%D0%BE%D0%B9_%D1%82%D0%B5%D1%80%D0%BC%D0%B8%D0%BD%D0%B0%D0%BB_SCAFCO_%D0%B2_%D0%9A%D0%B0%D0%B7%D0%B0%D1%85%D1%81%D1%82%D0%B0%D0%BD%D0%B5_120000%D1%82%D0%BD.jpg'],
    ['Контейнерный терминал ночью (карточка «Нефтебазы и порты»)', 'eFilm', 'CC BY-SA 3.0', 'https://commons.wikimedia.org/wiki/File:Kwai_Tsing_Container_Terminals_at_night.JPG'],
  ];
  const list = $('#credits');
  if (list) {
    for (const [what, who, lic, url] of CREDITS) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = what;
      li.append(a, ` — ${who}, ${lic}. Фото обрезаны и сжаты.`);
      list.appendChild(li);
    }
    const s = document.createElement('li');
    s.textContent = 'Скриншоты — рабочая система TuraJol.';
    list.appendChild(s);
  }
})();
