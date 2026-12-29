/* 🌏 每日主題（App／快速記帳 money.html／Scriptable 共用同一份 → 三邊一定同步）
   每天輪一個地方（依日期算，不用排程），再依時間換 早晨／白天／傍晚／晚上。
   THEME.now(date) → {id, place, intro, quote, phase, phaseName, sky:[上,下], land:[遠,中,近,樹], night, accent}
   THEME.svg(info) → 背景 SVG 字串（App、快速記帳用；Scriptable 用 sky／land 顏色畫漸層） */
(function (G) {
  var S = [
    { id: 'tw', place: '台灣・合歡山', kind: 'pine', land: ['#9FC7B2', '#6FA88A', '#3F8664', '#2C6A4C'],
      intro: '海拔三千公尺的合歡山，清晨的雲海在腳下翻湧，玉山圓柏撐過一整個冬天的風。',
      quotes: ['山不會因為你走得慢就不等你，一步一步也會到頂。', '今天的雲海只出現一次，好好看一眼再出發。', '累了就停一下，山一直都在。'] },
    { id: 'jp', place: '日本・京都櫻花', kind: 'sakura', land: ['#F2BCCD', '#E295B1', '#B86E8F', '#8C4E6E'],
      intro: '京都哲學之道，兩旁的櫻花一年只盛開一週，落下的花瓣鋪滿整條小河。',
      quotes: ['花開一週，也開得理直氣壯。', '慢慢來，比較快。', '把今天做好，就是最好的風景。'] },
    { id: 'is', place: '冰島・極光', kind: 'aurora', land: ['#7FA2B8', '#5A7F99', '#3E6178', '#2A4658'],
      intro: '冰島北邊的冬夜，綠色極光在天上流動，太陽風跑了一億五千萬公里才來到這裡。',
      quotes: ['再遠的光，也會找到抵達的路。', '黑夜越深，越看得見光。', '你走過的每一步，都算數。'] },
    { id: 'ch', place: '瑞士・少女峰', kind: 'snow', land: ['#C9D8E6', '#8FB0C9', '#5F8C6E', '#3F6B4E'],
      intro: '阿爾卑斯的少女峰終年積雪，山下的草原上牛鈴叮噹，火車慢慢爬上歐洲屋脊。',
      quotes: ['穩穩地爬，風景會越來越好。', '高處的空氣很冷，但看得很遠。', '把複雜的事，一件一件拆開就好。'] },
    { id: 'gr', place: '希臘・聖托里尼', kind: 'sea', land: ['#E9DCCB', '#F4F1EA', '#2E6FB0', '#1F5590'],
      intro: '愛琴海上的聖托里尼，白牆藍頂的小屋沿著懸崖排開，夕陽把整片海染成金色。',
      quotes: ['海很大，總有一道浪會帶你往前。', '今天辛苦了，晚一點去看夕陽吧。', '簡單的藍跟白，就很好看。'] },
    { id: 'fr', place: '法國・普羅旺斯', kind: 'lavender', land: ['#C8B8E0', '#9C86C9', '#7A5FB0', '#5B4390'],
      intro: '七月的普羅旺斯，薰衣草田一路排到天邊，空氣裡都是淡淡的香氣。',
      quotes: ['用心做的事，會留下香味。', '一排一排種下去，總有開花的一天。', '把心放鬆，事情反而順。'] },
    { id: 'nz', place: '紐西蘭・草原湖泊', kind: 'lake', land: ['#A9CFC0', '#7DBA8E', '#58A06E', '#3C7F52'],
      intro: '紐西蘭南島的蒂卡波湖，湖水是冰河磨出來的牛奶藍，羊群在草原上慢慢走。',
      quotes: ['平靜的湖面，映得出整片天空。', '不急，羊也是一口一口吃草。', '今天也辛苦了，喝口水再繼續。'] },
    { id: 'ma', place: '摩洛哥・撒哈拉', kind: 'dune', land: ['#F0C48F', '#E2A060', '#C98040', '#A86430'],
      intro: '撒哈拉的沙丘被風一點一點推著走，駱駝商隊靠星星找方向，走了一千年。',
      quotes: ['風再大，沙丘還是一粒一粒堆起來的。', '找不到路的時候，抬頭看星星。', '能走到這裡，你已經很厲害了。'] },
    { id: 'ca', place: '加拿大・楓葉之路', kind: 'maple', land: ['#E9B38C', '#D9784A', '#B3502F', '#8A3A22'],
      intro: '魁北克的秋天，整座山的楓葉轉紅，湖邊的小木屋飄出楓糖的甜味。',
      quotes: ['每個季節都有它的顏色。', '改變不可怕，楓葉也是變紅才最美。', '把今天的事放下，明天再繼續。'] },
    { id: 'id', place: '峇里島・梯田', kind: 'terrace', land: ['#B9D98E', '#8CC260', '#5FA040', '#3F7F2C'],
      intro: '峇里島烏布的德格拉朗梯田，一層一層沿著山坡往下，是農夫用了上千年慢慢開出來的。',
      quotes: ['一層一層做，山也能變成良田。', '每天前進一點點，就很好。', '專心眼前這一件，就夠了。'] }
  ];
  var PH = {
    morning: { name: '早晨', sky: ['#FFD9B8', '#CFE9FF'], sun: '#FFE9A8', dim: 0 },
    day: { name: '白天', sky: ['#8ECDFF', '#E4F5FF'], sun: '#FFF4C2', dim: 0 },
    dusk: { name: '傍晚', sky: ['#FF9C7A', '#FFD9A8'], sun: '#FFC36B', dim: .18 },
    night: { name: '晚上', sky: ['#0C1A33', '#24406A'], sun: '#F4F1DE', dim: .55 }
  };
  function phaseOf(h) { return h >= 5 && h < 9 ? 'morning' : h >= 9 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'dusk' : 'night'; }
  function mix(a, b, t) { var p = function (c) { return [1, 3, 5].map(function (i) { return parseInt(c.substr(i, 2), 16); }); }, x = p(a), y = p(b);
    return '#' + x.map(function (v, i) { return ('0' + Math.round(v + (y[i] - v) * t).toString(16)).slice(-2); }).join(''); }
  function dayIdx(d) { var s = new Date(d.getFullYear(), 0, 0); return Math.floor((d - s) / 86400000) + d.getFullYear() * 7; }
  function now(d, over) {
    d = d || new Date(); var i = dayIdx(d), sc = S[(over != null ? over : i) % S.length], pk = phaseOf(d.getHours()), ph = PH[pk];
    var land = sc.land.map(function (c) { return ph.dim ? mix(c, '#0C1A33', ph.dim) : c; });
    return { id: sc.id, place: sc.place, kind: sc.kind, intro: sc.intro, quote: sc.quotes[i % sc.quotes.length], phase: pk, phaseName: ph.name,
      sky: ph.sky, sun: ph.sun, land: land, night: pk === 'night', accent: sc.land[2] };
  }
  function svg(T) {
    var W = 1400, H = 900, L = T.land, o = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid slice"><defs>' +
      '<linearGradient id="tsk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + T.sky[0] + '"/><stop offset="1" stop-color="' + T.sky[1] + '"/></linearGradient>' +
      '<radialGradient id="tsn"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".35" stop-color="' + T.sun + '" stop-opacity=".8"/><stop offset="1" stop-color="' + T.sun + '" stop-opacity="0"/></radialGradient>' +
      '<linearGradient id="tau" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5CFFC8" stop-opacity="0"/><stop offset=".5" stop-color="#5CFFC8" stop-opacity=".5"/><stop offset="1" stop-color="#8B7BFF" stop-opacity="0"/></linearGradient></defs>' +
      '<rect width="100%" height="100%" fill="url(#tsk)"/>', i, x, y, s;
    if (T.night) { for (i = 0; i < 110; i++) o += '<circle class="ttw" style="animation-delay:' + (i % 9 * .35) + 's" cx="' + ((i * 137) % W) + '" cy="' + ((i * 89) % 470) + '" r="' + (i % 4 ? 1 : 1.8) + '" fill="#fff" opacity=".85"/>';
      o += '<path d="M1120 92 A44 44 0 1 0 1156 166 A36 36 0 1 1 1120 92Z" fill="#F4F1DE"/>'; }
    else { var sx = T.phase === 'morning' ? 260 : T.phase === 'dusk' ? 1120 : 1040, sy = T.phase === 'day' ? 140 : 300;
      o += '<circle cx="' + sx + '" cy="' + sy + '" r="190" fill="url(#tsn)"/><circle cx="' + sx + '" cy="' + sy + '" r="54" fill="' + T.sun + '"/>';
      o += '<g class="tcl"><ellipse cx="200" cy="150" rx="95" ry="26" fill="#fff" opacity=".85"/><ellipse cx="255" cy="134" rx="60" ry="30" fill="#fff" opacity=".85"/></g>' +
        '<g class="tcl b"><ellipse cx="0" cy="235" rx="115" ry="24" fill="#fff" opacity=".7"/><ellipse cx="55" cy="219" rx="62" ry="26" fill="#fff" opacity=".7"/></g>'; }
    if (T.kind === 'aurora' && T.night || T.kind === 'aurora' && T.phase === 'dusk')
      o += '<g class="tau"><path d="M-50 270 C 250 130, 450 330, 700 190 S 1150 130, 1450 240 L1450 340 C1150 230, 950 340, 700 290 S 250 240,-50 370Z" fill="url(#tau)"/><path d="M-50 190 C 300 90, 600 250, 900 130 S 1300 90,1450 150 L1450 210 C1250 160, 1000 240, 800 210 S 300 160,-50 260Z" fill="url(#tau)" opacity=".6"/></g>';
    var K = T.kind;
    if (K === 'snow' || K === 'tw' || K === 'pine' || K === 'aurora') {
      o += '<path d="M0 540 L170 360 L300 450 L480 290 L650 440 L830 330 L1010 450 L1190 350 L1400 460 V900H0Z" fill="' + L[0] + '"/>';
      if (K === 'snow' || K === 'aurora') o += '<path d="M480 290 L430 335 L462 330 L480 345 L500 328 L530 336Z M830 330 L790 366 L818 362 L835 374 L852 360 L872 366Z M170 360 L132 400 L160 396 L176 408 L192 395 L212 402Z" fill="#fff" opacity=".9"/>';
    } else if (K === 'dune') {
      o += '<path d="M0 560 C 200 470, 380 520, 560 470 S 960 520, 1150 460 S 1330 500,1400 480 V900H0Z" fill="' + L[0] + '"/>';
    } else {
      o += '<path d="M0 540 C 180 460, 360 520, 560 450 S 940 500, 1140 440 S 1320 480,1400 470 V900H0Z" fill="' + L[0] + '" opacity=".9"/>';
    }
    if (K === 'sea') {
      o += '<path d="M0 560 C 200 540, 400 560, 700 545 S 1200 560,1400 548 V900H0Z" fill="' + L[2] + '"/>';
      for (i = 0; i < 9; i++) o += '<path class="twv" style="animation-delay:' + (i % 3) + 's" d="M' + (i * 170 - 40) + ' ' + (610 + i % 3 * 50) + ' q30 -8 60 0 t60 0" stroke="#fff" stroke-width="2" fill="none" opacity=".55"/>';
      o += '<g transform="translate(980 470)"><rect x="0" y="40" width="70" height="60" fill="' + L[1] + '"/><path d="M0 40 Q35 0 70 40Z" fill="#2E6FB0"/><rect x="90" y="55" width="60" height="45" fill="' + L[1] + '"/><rect x="160" y="62" width="50" height="38" fill="' + L[1] + '"/><rect x="28" y="70" width="14" height="30" fill="#2E6FB0"/></g>';
      return o + '</svg>';
    }
    if (K === 'lake') {
      o += '<path d="M0 600 C 300 560, 600 620, 900 580 S 1300 600,1400 590 V900H0Z" fill="' + L[1] + '"/>';
      o += '<ellipse cx="700" cy="720" rx="520" ry="70" fill="#7FD3E0" opacity=".85"/><path class="twv" d="M420 715 q30 -6 60 0 M760 735 q30 -6 60 0 M600 700 q30 -6 60 0" stroke="#fff" stroke-width="2" fill="none" opacity=".6"/>';
      o += '<path d="M0 790 C 300 760, 600 800, 900 770 S 1300 790,1400 780 V900H0Z" fill="' + L[2] + '"/>';
      return o + '</svg>';
    }
    o += '<path d="M0 620 C 200 540, 380 620, 560 560 S 920 620, 1100 550 S 1300 580,1400 560 V900H0Z" fill="' + L[1] + '"/>';
    o += '<path d="M0 710 C 250 650, 450 720, 700 680 S 1150 720,1400 670 V900H0Z" fill="' + L[2] + '"/>';
    if (K === 'lavender') for (i = 0; i < 12; i++) o += '<path d="M' + (i * 130 - 60) + ' 900 L' + (560 + i * 25) + ' 690" stroke="' + L[3] + '" stroke-width="18" opacity=".55"/>';
    if (K === 'terrace') for (i = 0; i < 6; i++) o += '<path d="M0 ' + (730 + i * 30) + ' C 300 ' + (700 + i * 30) + ', 700 ' + (760 + i * 30) + ', 1400 ' + (715 + i * 30) + '" stroke="' + L[3] + '" stroke-width="3" fill="none" opacity=".5"/>';
    if (K === 'dune') o += '<g transform="translate(860 610)" fill="' + L[3] + '"><ellipse cx="0" cy="0" rx="22" ry="11"/><rect x="-16" y="6" width="4" height="22"/><rect x="12" y="6" width="4" height="22"/><path d="M18 -4 L30 -22 L36 -20 L26 -2Z"/></g>';
    if (K === 'pine' || K === 'snow' || K === 'aurora' || K === 'tw')
      for (i = 0; i < 20; i++) { x = (i * 83 + 30) % 1400; y = 720 + (i % 4) * 22; s = 26 + (i % 3) * 11; o += '<path d="M' + x + ' ' + (y - s * 2.1) + ' L' + (x - s * .62) + ' ' + y + ' L' + (x + s * .62) + ' ' + y + 'Z" fill="' + L[3] + '"/>'; }
    if (K === 'sakura' || K === 'maple') {
      for (i = 0; i < 7; i++) { x = (i * 211 + 60) % 1400; y = 690 + (i % 3) * 25; o += '<rect x="' + (x - 5) + '" y="' + (y - 40) + '" width="10" height="44" fill="' + L[3] + '"/><circle cx="' + x + '" cy="' + (y - 62) + '" r="' + (44 + i % 3 * 10) + '" fill="' + (K === 'sakura' ? '#F7B6CB' : '#E0663A') + '" opacity=".95"/><circle cx="' + (x + 30) + '" cy="' + (y - 50) + '" r="30" fill="' + (K === 'sakura' ? '#FBCFDD' : '#F0954E') + '"/>'; }
      for (i = 0; i < 26; i++) o += '<ellipse class="tpt" style="animation-delay:-' + (i * .7) + 's;animation-duration:' + (9 + i % 5) + 's" cx="' + ((i * 173) % 1400) + '" cy="-20" rx="5" ry="3" fill="' + (K === 'sakura' ? '#FF9EBB' : '#E8703A') + '"/>';
    }
    return o + '</svg>';
  }
  G.THEME = { scenes: S, now: now, svg: svg, phaseOf: phaseOf };
})(typeof window !== 'undefined' ? window : this);
