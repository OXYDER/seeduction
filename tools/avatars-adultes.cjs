// Les avatars « adultes » : portraits, paysages, passions et emblèmes, sans bouille enfantine.
// Utilisé par tools/generer-avatars.cjs, qui fournit les petits outils de dessin.
module.exports = ({ c, e, p, r, line, rot, both }) => {
  const gradient = (a, b, vertical = false) => `<defs><linearGradient id="g" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>${r(0, 0, 200, 200, 0, 'url(#g)')}`;
  const TONE = {
    ardoise: ['#55627a', '#1d2433'], sapin: ['#35695a', '#10261f'], bordeaux: ['#8a3546', '#2f0f17'], marine: ['#2f5689', '#0d1b35'],
    taupe: ['#b6a594', '#6a5a4d'], brique: ['#c97a58', '#6f3524'], sauge: ['#b4c7ac', '#587253'], creme: ['#efe5d3', '#c5b08c'],
    prune: ['#73507a', '#2b1932'], charbon: ['#3b3e48', '#101115'], petrole: ['#2a7f86', '#0c2f36'], ocre: ['#dfae52', '#8a5a14'],
  };
  const on = (tone, inner) => gradient(...TONE[tone]) + inner;
  const ring = (col = '#e9c46a') => c(100, 100, 82, 'none', `stroke="${col}" stroke-width="3" opacity=".55"`);

  // ---------------------------------------------------------------- portraits sobres
  const SKIN = ['#f6d5bd', '#e9b891', '#cf9469', '#a86e46', '#7d4e30', '#553323'];
  const HAIR = { noir: '#1f1c1c', brun: '#55361f', chatain: '#8a5b32', blond: '#d9ad5e', roux: '#b4542a', gris: '#a9adb5', blanc: '#e6e7ea' };
  const back = {
    long: (h) => p('M58 92 a42 50 0 0 1 84 0 l6 72 q-48 18 -96 0z', h),
    milong: (h) => p('M60 92 a40 48 0 0 1 80 0 l8 46 q-16 12 -26 2 h-44 q-10 10 -26 -2z', h),
    carre: (h) => p('M60 90 a40 48 0 0 1 80 0 v40 q-14 8 -24 0 h-32 q-10 8 -24 0z', h),
    chignon: (h) => c(100, 40, 18, h),
    queue: (h) => rot(-24, 140, 88, e(143, 108, 13, 34, h)),
    afro: (h) => c(100, 76, 54, h),
  };
  const top = {
    court: (h) => p('M63 88 q-6 -44 37 -45 q43 1 37 45 q-5 -20 -16 -25 q-28 12 -58 25z', h),
    cote: (h) => p('M63 94 q-10 -52 39 -52 q44 0 35 48 q-3 -22 -17 -30 q-6 16 -52 20z', h),
    haut: (h) => p('M64 86 q-12 -36 12 -46 q8 -14 34 -8 q36 8 26 52 q-4 -20 -16 -26 q-24 8 -50 6z', h),
    raie: (h) => p('M63 98 q-8 -56 37 -56 q45 0 37 56 q-6 -34 -37 -42 q-31 8 -37 42z', h),
    frange: (h) => p('M63 94 q-6 -52 37 -52 q43 0 37 52 l-6 -22 q-32 6 -62 0z', h),
    boucles: (h) => [[70, 66, 13], [85, 54, 15], [103, 50, 16], [121, 56, 14], [132, 70, 12], [65, 82, 9], [137, 84, 9]].map(([x, y, s]) => c(x, y, s, h)).join(''),
    rase: (h) => p('M65 82 q2 -36 35 -37 q33 1 35 37 q-35 -17 -70 0z', h, 'opacity=".75"'),
    rien: () => '',
  };
  function portrait({ skin, hair = 'court', color = 'brun', shirt = '#2f3a52', beard, glasses, earrings, collar = 'v' }) {
    const s = SKIN[skin]; const h = HAIR[color];
    const behind = back[hair];
    const front = top[hair] || (hair === 'long' || hair === 'milong' || hair === 'carre' ? top.raie : hair === 'rien' ? top.rien : top.court);
    const shade = 'rgba(70,30,10,.38)';
    return (behind ? behind(h) : '')
      + p('M30 200 q4 -44 46 -50 h48 q42 6 46 50z', shirt)
      + p('M87 118 h26 v34 q-13 14 -26 0z', s) + p('M87 128 q13 12 26 0 v8 q-13 10 -26 0z', '#000', 'opacity=".12"')
      + (collar === 'v' ? line('M76 151 l24 24 l24 -24', 'rgba(255,255,255,.55)', 4) : collar === 'rond' ? line('M80 150 q20 20 40 0', 'rgba(255,255,255,.55)', 4) : p('M86 148 l14 22 l-20 -6z M114 148 l-14 22 l20 -6z', '#f4f4f6'))
      + both((k) => e(100 + k * 36, 94, 6, 10, s))
      + e(100, 90, 36, 44, s)
      + front(h)
      + (beard ? p('M65 96 q2 46 35 46 q33 0 35 -46 q-8 22 -18 18 q-17 -8 -34 0 q-10 4 -18 -18z', h) : '')
      + both((k) => line(`M${100 + k * 22} 82 q${k * -7} -4 ${k * -13} -1`, h === HAIR.blanc ? '#b9bcc4' : '#4a3326', 3) + e(100 + k * 15, 92, 3.2, 3.6, '#241a16'))
      + line('M101 94 q-2 12 -6 15 q3 3 8 1', shade, 2.4)
      + line('M90 121 q10 6 20 0', beard ? '#f0d2c4' : '#8e3f3a', 3.2)
      + (glasses ? both((k) => r(100 + k * 15 - 12, 84, 24, 17, 6, 'none', 'stroke="#20222b" stroke-width="2.6"')) + line('M97 90 q3 -3 6 0', '#20222b', 2.4) : '')
      + (earrings ? both((k) => c(100 + k * 36, 108, 3.6, '#e9c46a')) : '');
  }
  const portraits = [
    ['Cheveux courts bruns', 'ardoise', { skin: 0, hair: 'cote', color: 'brun', shirt: '#26324a' }],
    ['Longs cheveux bruns', 'sauge', { skin: 1, hair: 'long', color: 'brun', shirt: '#7b2d3b', earrings: true, collar: 'rond' }],
    ['Barbe et cheveux foncés', 'brique', { skin: 2, hair: 'haut', color: 'noir', shirt: '#1d2433', beard: true }],
    ['Carré blond', 'marine', { skin: 0, hair: 'carre', color: 'blond', shirt: '#2f6b5a', earrings: true, collar: 'rond' }],
    ['Lunettes et cheveux gris', 'petrole', { skin: 0, hair: 'court', color: 'gris', shirt: '#3b3e48', glasses: true, collar: 'col' }],
    ['Chignon gris', 'prune', { skin: 1, hair: 'chignon', color: 'gris', shirt: '#c9b28a', glasses: true, earrings: true }],
    ['Tête rasée et barbe', 'ocre', { skin: 4, hair: 'rase', color: 'noir', shirt: '#26324a', beard: true, collar: 'rond' }],
    ['Cheveux afro', 'creme', { skin: 5, hair: 'afro', color: 'noir', shirt: '#2a7f86', earrings: true, collar: 'rond' }],
    ['Rousse aux cheveux mi-longs', 'sapin', { skin: 0, hair: 'milong', color: 'roux', shirt: '#e7e2d6', earrings: true }],
    ['Barbe rousse', 'charbon', { skin: 0, hair: 'haut', color: 'roux', shirt: '#4a5d3a', beard: true, collar: 'col' }],
    ['Queue de cheval', 'bordeaux', { skin: 2, hair: 'queue', color: 'noir', shirt: '#d9d4ca', earrings: true }],
    ['Crâne chauve et lunettes', 'taupe', { skin: 3, hair: 'rien', color: 'noir', shirt: '#2f3a52', glasses: true, collar: 'col' }],
    ['Barbe blanche', 'marine', { skin: 1, hair: 'court', color: 'blanc', shirt: '#7b2d3b', beard: true, glasses: true }],
    ['Cheveux blancs courts', 'brique', { skin: 0, hair: 'carre', color: 'blanc', shirt: '#26324a', earrings: true, collar: 'col' }],
    ['Bouclettes châtaines', 'ardoise', { skin: 3, hair: 'boucles', color: 'chatain', shirt: '#dfae52', collar: 'rond' }],
    ['Frange noire et lunettes', 'creme', { skin: 1, hair: 'frange', color: 'noir', shirt: '#8a3546', glasses: true, collar: 'rond' }],
    ['Cheveux longs noirs', 'ocre', { skin: 4, hair: 'long', color: 'noir', shirt: '#f1ede4', earrings: true }],
    ['Cheveux châtains en hauteur', 'sauge', { skin: 2, hair: 'haut', color: 'chatain', shirt: '#33415c', collar: 'col' }],
  ];

  // ---------------------------------------------------------------- paysages
  const sky = (a, b) => gradient(a, b, true);
  const pine = (x, y, h, col) => p(`M${x} ${y - h} l${h * 0.22} ${h * 0.36} h-${h * 0.09} l${h * 0.24} ${h * 0.34} h-${h * 0.1} l${h * 0.25} ${h * 0.3} h-${h} l${h * 0.25} -${h * 0.3} h-${h * 0.1} l${h * 0.24} -${h * 0.34} h-${h * 0.09}z`, col);
  const stars = (list) => list.map(([x, y, s]) => c(x, y, s, '#fff', 'opacity=".85"')).join('');
  const landscapes = {
    paysmontagne: ['Montagnes au couchant', () => sky('#5b3a7a', '#f7a35c') + c(132, 76, 24, '#ffe3a3') + p('M0 138 L52 70 L104 138 L146 92 L200 148 V200 H0z', '#7a4a6e') + p('M0 160 L70 108 L122 162 L164 130 L200 158 V200 H0z', '#4a2d52') + p('M0 178 q60 -22 110 0 q50 -16 90 -6 V200 H0z', '#24172f')],
    payslac: ['Lac et sapins', () => sky('#8fd0f0', '#d9f0f8') + p('M0 112 L56 56 L96 100 L140 48 L200 112z', '#6f8fa8') + p('M56 56 l14 15 l-12 -3 l-8 6 l-7 -3z M140 48 l16 17 l-14 -4 l-9 7 l-8 -2z', '#fff') + r(0, 112, 200, 88, 0, '#2f7f9e') + line('M24 138 h46 M96 152 h62 M40 170 h30', '#bfe6f2', 3) + [14, 34, 166, 188].map((x, i) => pine(x, 122 + (i % 2) * 6, 46 + (i % 2) * 12, '#173d34')).join('') + p('M0 190 q100 -18 200 0 v10 h-200z', '#14302a')],
    paysaurore: ['Aurore boréale', () => sky('#060a24', '#13305a') + stars([[24, 30, 2], [70, 18, 1.4], [120, 34, 1.8], [168, 22, 2.2], [186, 70, 1.3], [44, 74, 1.2]]) + p('M0 86 q48 -52 96 -18 q50 32 104 -22 v34 q-52 50 -104 20 q-48 -30 -96 22z', '#4cf0a8', 'opacity=".6"') + p('M0 116 q52 -34 104 -6 q46 22 96 -14 v20 q-50 36 -98 16 q-50 -22 -102 12z', '#a678f0', 'opacity=".5"') + [10, 30, 52, 78, 128, 150, 172, 192].map((x, i) => pine(x, 186, 34 + (i % 3) * 14, '#030813')).join('') + r(0, 182, 200, 18, 0, '#030813')],
    paysocean: ['Soleil sur la mer', () => sky('#f58a6a', '#ffd9a0') + c(100, 112, 40, '#fff0c2') + r(0, 112, 200, 88, 0, '#2a6f95') + line('M68 124 h64 M78 138 h44 M60 152 h50 M92 166 h34 M76 182 h28', '#ffd9a0', 5) + line('M14 130 h30 M158 146 h30 M20 168 h28 M150 176 h32', '#7fc0dc', 3)],
    paysville: ['Ville la nuit', () => { let s = sky('#0b1030', '#4a2d6e') + stars([[30, 28, 1.6], [90, 20, 1.2], [126, 40, 1.5]]) + c(160, 40, 18, '#f4eecf'); [[6, 108, 30], [36, 76, 28], [64, 122, 24], [88, 56, 34], [122, 96, 26], [148, 82, 24], [172, 118, 24]].forEach(([x, y, w], i) => { s += r(x, y, w, 200 - y, 2, i % 2 ? '#14172e' : '#1d2140'); for (let yy = y + 8; yy < 188; yy += 14) for (let xx = x + 5; xx < x + w - 6; xx += 10) if ((xx * 7 + yy * 3 + i) % 5 < 2) s += r(xx, yy, 5, 6, 1, '#ffd76a'); }); return s; }],
    paysdesert: ['Dunes du désert', () => sky('#ffcf86', '#ffe9c4') + c(58, 62, 22, '#fff6dc') + p('M0 126 q58 -46 118 -4 q40 -28 82 -8 V200 H0z', '#e5a154') + p('M0 156 q70 -42 140 4 q30 -14 60 -12 V200 H0z', '#c97b3a') + p('M0 182 q88 -30 200 4 V200 H0z', '#9c5626')],
    paysphare: ['Phare au bord de l\'eau', () => sky('#2f4a7a', '#f0a889') + p('M104 58 L0 34 V82z', '#fff3c0', 'opacity=".45"') + r(0, 142, 200, 58, 0, '#1f4c6e') + p('M72 168 q24 -34 62 -26 q34 4 44 34 q-52 14 -106 -8z', '#2c2b33') + p('M100 148 l7 -80 h22 l7 80z', '#f4f1ea') + p('M104 104 h28 l2 18 h-32z M107 72 h22 l1 13 h-24z', '#c8403a') + r(104, 52, 28, 18, 3, '#ffdc6a') + p('M100 52 l18 -18 l18 18z', '#9c2f2c') + line('M16 160 h30 M30 180 h40', '#8fc3dd', 3)],
    payschalet: ['Chalet sous la neige', () => sky('#142346', '#4c6a9a') + stars([[20, 30, 2], [52, 54, 1.5], [80, 24, 2.2], [150, 30, 1.8], [178, 62, 2], [118, 48, 1.4], [30, 92, 1.8], [186, 108, 1.5]]) + p('M0 150 q60 -26 120 -8 q40 10 80 -4 V200 H0z', '#eef3fb') + r(70, 108, 72, 50, 3, '#6b3f28') + p('M60 112 l46 -38 l46 38z', '#46281a') + p('M60 112 l46 -38 l46 38 l-10 0 l-36 -29 l-36 29z', '#fff') + r(80, 122, 20, 18, 2, '#ffc85a') + r(112, 124, 18, 34, 2, '#3a2114') + line('M90 122 v18 M80 131 h20', '#6b3f28', 2) + pine(30, 164, 70, '#16352f') + pine(170, 160, 58, '#16352f')],
    paysautomne: ['Érable d\'automne', () => sky('#a8d4ee', '#f6e8cf') + p('M0 158 q70 -22 120 -4 q50 -14 80 -6 V200 H0z', '#b98a3a') + p('M94 168 l3 -62 l-22 -22 l5 -4 l18 16 l2 -26 h6 l2 30 l20 -18 l5 5 l-24 24 l3 57z', '#5a3a24') + [[66, 76, 24, '#e2612c'], [96, 52, 28, '#f08a2a'], [130, 68, 26, '#c9402a'], [82, 96, 18, '#f0b030'], [126, 96, 20, '#e2612c'], [108, 76, 20, '#d9511f']].map(([x, y, s, col]) => c(x, y, s, col)).join('') + [[40, 176], [66, 186], [140, 178], [164, 188], [112, 188]].map(([x, y], i) => e(x, y, 6, 3.5, i % 2 ? '#c9402a' : '#f08a2a')).join('')],
    paysplage: ['Plage et palmier', () => sky('#5cc4ee', '#c8eef8') + c(152, 48, 20, '#fff2a8') + r(0, 112, 200, 50, 0, '#1f93b5') + line('M20 126 h40 M104 138 h52', '#bdf0f6', 3) + p('M0 154 q80 -18 200 8 V200 H0z', '#f2d49a') + line('M58 178 q-6 -52 14 -98', '#7a5230', 10) + [-150, -105, -55, -10, 30].map((a) => rot(a, 72, 80, p('M72 80 q28 -18 52 2 q-26 -4 -52 -2z', '#2f8a46', 'stroke="#2f8a46" stroke-width="5" stroke-linejoin="round"'))).join('') + c(70, 86, 6, '#6b4428') + c(81, 84, 6, '#6b4428')],
    paysforet: ['Forêt brumeuse', () => sky('#cfe0dc', '#8fb0a8') + [8, 36, 66, 98, 130, 162, 194].map((x, i) => pine(x, 128, 52 + (i % 3) * 12, '#6f948a')).join('') + r(0, 108, 200, 30, 0, '#cfe0dc', 'opacity=".45"') + [22, 58, 112, 148, 184].map((x, i) => pine(x, 168, 74 + (i % 2) * 16, '#3d665b')).join('') + r(0, 150, 200, 24, 0, '#cfe0dc', 'opacity=".35"') + [4, 44, 92, 136, 188].map((x, i) => pine(x, 208, 82 + (i % 2) * 18, '#183b32')).join('')],
    payslune: ['Clair de lune', () => sky('#0a1230', '#243a66') + stars([[28, 34, 1.8], [60, 70, 1.2], [160, 28, 1.6], [182, 80, 1.3], [44, 22, 1]]) + c(112, 70, 34, '#f4eecf') + c(100, 60, 7, '#ddd5ae') + c(124, 82, 9, '#ddd5ae') + r(0, 128, 200, 72, 0, '#101c3c') + line('M86 140 h54 M96 154 h34 M80 168 h46 M104 182 h22', '#d8d2ac', 4) + p('M0 128 q30 -18 64 0z M150 128 q24 -24 50 -4 v4z', '#070c1f')],
  };

  // ---------------------------------------------------------------- passions
  const W = '#f4f1ea'; const G = '#e9c46a'; const D = '#15161c';
  const hobbies = {
    pasphoto: ['Photographie', 'charbon', () => r(68, 52, 40, 22, 6, '#c9ccd4') + r(36, 68, 128, 84, 14, '#d9dce3') + r(36, 88, 128, 44, 0, '#26272f') + c(100, 110, 34, '#c9ccd4') + c(100, 110, 27, D) + c(100, 110, 17, '#2d5a86') + c(91, 101, 6, '#fff', 'opacity=".7"') + r(136, 74, 18, 9, 3, '#e5484d')],
    pasclap: ['Cinéma', 'bordeaux', () => r(42, 86, 116, 76, 8, D) + line('M52 112 h96 M52 134 h60', W, 4) + r(42, 70, 116, 18, 3, W) + p('M58 70 l-14 18 h16 l14 -18z M94 70 l-14 18 h16 l14 -18z M130 70 l-14 18 h16 l14 -18z', D) + rot(-16, 42, 68, r(42, 48, 116, 18, 3, W) + p('M58 48 l14 18 h-16 l-14 -18z M94 48 l14 18 h-16 l-14 -18z M130 48 l14 18 h-16 l-14 -18z', D))],
    pasbobine: ['Bobine de film', 'marine', () => c(94, 96, 58, '#c9ccd4') + c(94, 96, 50, '#8d93a3') + [0, 72, 144, 216, 288].map((a) => rot(a, 94, 96, c(94, 66, 15, D))).join('') + c(94, 96, 9, D) + p('M94 154 q36 4 74 -16 v20 q-38 22 -74 16z', D) + [112, 126, 140, 154].map((x, i) => r(x, 160 - i * 4, 6, 6, 1, W)).join('')],
    pasvinyle: ['Disque vinyle', 'brique', () => c(100, 100, 70, D) + [60, 50, 40].map((rr) => c(100, 100, rr, 'none', 'stroke="#3a3c46" stroke-width="2"')).join('') + c(100, 100, 24, G) + c(100, 100, 4, D) + line('M56 66 q14 -18 34 -22', '#6a6d7a', 5)],
    pascafe: ['Café', 'taupe', () => e(98, 158, 60, 10, W) + p('M58 90 h80 v36 q0 28 -40 28 q-40 0 -40 -28z', W) + line('M138 100 q28 0 22 22 q-5 14 -26 10', W, 9) + e(98, 90, 40, 9, '#5a3422') + line('M80 74 q-10 -14 0 -26 q8 -10 0 -20 M100 76 q-10 -14 0 -26 q8 -10 0 -20 M120 74 q-10 -14 0 -26 q8 -10 0 -20', 'rgba(255,255,255,.7)', 4)],
    pasvin: ['Vin', 'prune', () => p('M66 44 h68 q6 64 -34 68 q-40 -4 -34 -68z', 'rgba(255,255,255,.22)', `stroke="${W}" stroke-width="4"`) + p('M66 72 h68 q-4 36 -34 38 q-30 -2 -34 -38z', '#a3203f') + line('M100 112 v46 M74 162 h52', W, 6)],
    pasechecs: ['Échecs', 'sapin', () => p('M70 148 q0 -30 24 -44 l-22 4 q-14 -6 -8 -18 l30 -30 l4 -20 l14 16 q34 12 32 56 q-2 22 -14 36z', W) + c(98, 70, 4, D) + r(62, 146, 76, 14, 5, W) + r(52, 160, 96, 14, 5, G)],
    paslivre: ['Lecture', 'ocre', () => p('M100 62 q-28 -20 -62 -8 v86 q34 -12 62 8z', W) + p('M100 62 q28 -20 62 -8 v86 q-34 -12 -62 8z', '#e6e0d2') + line('M52 76 q18 -4 34 4 M52 94 q18 -4 34 4 M52 112 q18 -4 34 4 M114 80 q16 -8 34 -4 M114 98 q16 -8 34 -4 M114 116 q16 -8 34 -4', '#9a8f7c', 3.5) + line('M38 140 v8 q34 -12 62 8 q28 -20 62 -8 v-8', '#6a2f22', 7)],
    pasvelo: ['Vélo', 'petrole', () => both((k) => c(100 + k * 46, 124, 32, 'none', `stroke="${W}" stroke-width="7"`) + c(100 + k * 46, 124, 4, W)) + line('M54 124 L82 80 L128 80 L100 124 L54 124 M82 80 L100 124 M128 80 L146 124 M128 80 L122 62 h18 M74 68 h20 M82 80 l-3 -12', G, 6)],
    pasauto: ['Voiture ancienne', 'sauge', () => p('M28 130 q0 -22 26 -26 l18 -28 q4 -8 16 -8 h32 q14 0 24 12 l18 24 q16 4 16 22 v8 q0 6 -8 6 h-134 q-8 0 -8 -10z', '#a3282f') + p('M78 82 h22 v24 h-37z M106 82 h16 q8 0 14 8 l12 16 h-42z', '#cfe8f2') + both((k) => c(100 + k * 46, 142, 18, D) + c(100 + k * 46, 142, 8, '#c9ccd4')) + c(172, 120, 5, '#ffe08a') + line('M30 124 h14', W, 4)],
    pastente: ['Camping', 'marine', () => c(150, 48, 16, '#f4eecf') + c(52, 44, 2, '#fff') + c(100, 32, 1.6, '#fff') + p('M34 154 L98 62 L162 154z', '#e0862f') + p('M98 62 L128 154 L68 154z', '#7a3f12') + p('M98 90 L116 154 L80 154z', '#2a1a10') + line('M22 156 h156', '#6b8f5a', 8) + line('M98 62 l-6 -12 M98 62 l6 -12', W, 4)],
    paspeche: ['Pêche', 'petrole', () => line('M44 168 L150 36', '#c99a55', 6) + line('M150 36 q16 40 4 74 q-4 14 -16 10 q-8 -4 -4 -14', W, 2.5) + p('M58 98 q28 -28 60 0 q-32 28 -60 0z', '#8fb8c9') + p('M60 98 l-22 -18 v36z', '#6a95a8') + c(104, 93, 4, D) + line('M90 86 q-8 12 0 24', '#5a8598', 3)],
    pashockey: ['Hockey', 'charbon', () => line('M50 36 L124 150 h34', '#c99a55', 11) + line('M150 36 L76 150 H42', '#e2bd80', 11) + line('M56 46 l8 12 M144 46 l-8 12', '#a3282f', 12) + e(100, 170, 24, 9, D) + r(76, 162, 48, 8, 0, D) + e(100, 162, 24, 9, '#4a4c58')],
    pasgolf: ['Golf', 'sauge', () => e(100, 158, 70, 16, '#3f7a3a') + e(116, 156, 12, 4, D) + line('M116 156 V44', W, 5) + p('M118 44 l42 14 l-42 16z', '#c8102e') + c(64, 144, 15, '#fff') + [[60, 140], [68, 140], [64, 148], [72, 146], [58, 148]].map(([x, y]) => c(x, y, 1.6, '#b9bcc4')).join('')],
    paspeinture: ['Peinture', 'creme', () => p('M100 40 c-44 0 -70 28 -68 60 c2 36 36 62 72 56 c18 -4 4 -22 20 -28 c16 -6 46 4 44 -30 c-2 -34 -32 -58 -68 -58z', '#8a5a34') + c(66, 82, 11, '#c8102e') + c(94, 64, 11, '#f0b030') + c(126, 72, 11, '#2f7fe0') + c(64, 114, 11, '#2f8a46') + c(86, 134, 11, '#7b52c4') + c(136, 106, 10, D, 'opacity=".5"') + rot(40, 150, 140, r(146, 96, 8, 70, 3, W) + p('M146 96 q4 -22 8 0z', '#c8102e'))],
    pasmusique: ['Musique', 'prune', () => e(70, 142, 22, 16, G, 'transform="rotate(-20 70 142)"') + e(136, 128, 22, 16, G, 'transform="rotate(-20 136 128)"') + line('M89 138 V62 M155 124 V48', G, 7) + p('M86 58 l72 -16 v22 l-72 16z', G)],
    pascuisine: ['Cuisine', 'brique', () => line('M76 68 q-8 -12 0 -22 q7 -8 0 -18 M100 68 q-8 -12 0 -22 q7 -8 0 -18 M124 68 q-8 -12 0 -22 q7 -8 0 -18', 'rgba(255,255,255,.7)', 4) + r(52, 92, 96, 66, 12, '#d9dce3') + r(46, 82, 108, 14, 7, '#c9ccd4') + c(100, 78, 7, D) + line('M52 110 h-18 M148 110 h18', D, 10) + line('M66 106 v34', '#fff', 6)],
    pasjeu: ['Jeux vidéo', 'ardoise', () => p('M62 70 h76 c28 0 40 40 40 68 c0 30 -28 30 -42 6 c-8 -12 -14 -14 -24 -14 h-24 c-10 0 -16 2 -24 14 c-14 24 -42 24 -42 -6 c0 -28 12 -68 40 -68z', W) + line('M62 92 v24 M50 104 h24', D, 8) + c(140, 94, 6, D) + c(140, 116, 6, D) + c(128, 105, 6, D) + c(152, 105, 6, D) + c(88, 116, 8, '#8d93a3') + c(112, 116, 8, '#8d93a3')],
  };

  // ---------------------------------------------------------------- emblèmes
  const lys = (col) => p('M100 30 q26 30 14 62 q-6 16 -8 32 h-12 q-2 -16 -8 -32 q-12 -32 14 -62z', col) + both((k) => p(`M${100 + k * 8} 122 q${k * 2} -46 ${k * 36} -48 q${k * 30} 2 ${k * 22} 30 q${k * -6} 14 ${k * -22} 8 q${k * 12} -6 ${k * 4} -16 q${k * -18} -8 ${k * -26} 26z`, col)) + r(72, 122, 56, 13, 3, col) + p('M92 135 h16 q0 18 14 30 q-16 4 -22 -12 q-6 16 -22 12 q14 -12 14 -30z', col);
  const emblems = {
    emblys: ['Fleur de lys', 'marine', () => ring(W) + lys(W)],
    embboussole: ['Rose des vents', 'ardoise', () => ring() + [45, 135, 225, 315].map((a) => rot(a, 100, 100, p('M100 50 l8 42 h-16z', '#a9adb5'))).join('') + [0, 90, 180, 270].map((a) => rot(a, 100, 100, p('M100 24 l13 76 h-13z', G) + p('M100 24 l-13 76 h13z', '#b8922f'))).join('') + c(100, 100, 10, D) + c(100, 100, 4, G)],
    embeclair: ['Éclair', 'charbon', () => ring() + p('M116 28 L58 112 h34 L80 172 L144 82 h-36z', '#ffd23f', 'stroke="#ffd23f" stroke-width="6" stroke-linejoin="round"')],
    embflamme: ['Flamme', 'bordeaux', () => p('M104 26 q6 36 30 54 q30 26 20 58 q-12 36 -54 36 q-46 0 -54 -40 q-6 -34 24 -56 q-2 20 10 26 q-8 -44 24 -78z', '#f0732a') + p('M102 88 q2 20 18 32 q14 16 4 34 q-8 14 -24 14 q-26 -2 -26 -26 q0 -16 16 -28 q-2 10 4 14 q-4 -22 8 -40z', '#ffd23f')],
    embdiamant: ['Diamant', 'petrole', () => p('M64 52 h72 l32 36 l-68 78 l-68 -78z', '#8fe3f2') + p('M32 88 h136 L100 166z', '#4fc3e0') + p('M72 88 h56 l-28 78z', '#8fe3f2') + p('M64 52 l8 36 l28 -36z M136 52 l-8 36 l-28 -36z', '#c8f4fb') + line('M32 88 h136', '#fff', 2.5)],
    embancre: ['Ancre', 'marine', () => ring() + c(100, 48, 13, 'none', `stroke="${W}" stroke-width="8"`) + line('M100 62 V164 M76 80 h48', W, 10) + line('M48 116 q4 46 52 48 q48 -2 52 -48', W, 10) + p('M34 128 l16 -30 l14 28z M166 128 l-16 -30 l-14 28z', W)],
    embarbre: ['Arbre de vie', 'sapin', () => ring() + line('M100 146 V86 M100 104 q-24 -6 -34 -30 M100 96 q22 -8 30 -32 M100 124 q-30 0 -48 -18 M100 118 q28 -2 46 -20 M100 86 V56', G, 6) + [[100, 48], [66, 66], [130, 56], [48, 100], [150, 92], [80, 50], [122, 40], [56, 80], [146, 70], [84, 76], [118, 80]].map(([x, y]) => c(x, y, 9, '#a6d49a')).join('') + line('M100 142 q-18 4 -30 22 M100 142 q18 4 30 22 M100 142 v28', G, 5)],
    embvague: ['Grande vague', 'creme', () => c(100, 100, 76, '#1f4c7a') + p('M28 122 q20 -76 88 -70 q40 6 44 40 q-14 -18 -34 -8 q-18 12 -4 28 q16 14 52 4 q-12 56 -74 60 q-54 2 -72 -54z', '#4f93c4') + p('M52 98 q16 -40 62 -40 q30 2 40 24 q-18 -14 -40 -6 q-12 6 -14 16 q-22 -14 -48 6z', '#fff') + line('M44 140 q24 18 50 4 q24 -12 52 6', '#fff', 5)],
    embyinyang: ['Yin et yang', 'charbon', () => c(100, 100, 70, W) + p('M100 30 a70 70 0 0 1 0 140 a35 35 0 0 1 0 -70 a35 35 0 0 0 0 -70z', D) + c(100, 65, 10, D) + c(100, 135, 10, W) + c(100, 100, 70, 'none', `stroke="${G}" stroke-width="4"`)],
    embinfini: ['Infini', 'prune', () => ring() + line('M100 100 C80 66 36 66 36 100 C36 134 80 134 100 100 C120 66 164 66 164 100 C164 134 120 134 100 100z', G, 14)],
    embloup: ['Loup géométrique', 'ardoise', () => p('M52 38 L84 70 L100 64 L116 70 L148 38 L152 96 L170 118 L126 140 L100 172 L74 140 L30 118 L48 96z', '#c9ccd4') + p('M52 38 L84 70 L48 96z M148 38 L116 70 L152 96z', '#8d93a3') + p('M100 64 L116 70 L108 118z M100 64 L84 70 L92 118z', '#eef0f5') + p('M48 96 L92 118 L74 140 L30 118z M152 96 L108 118 L126 140 L170 118z', '#a6abb8') + p('M92 118 h16 l18 22 l-26 32 l-26 -32z', '#f4f4f6') + p('M62 100 l22 6 l-6 8z M138 100 l-22 6 l6 8z', '#e9c46a') + p('M90 150 h20 l-10 14z', D)],
    embcerf: ['Bois de cerf', 'sapin', () => ring() + both((k) => line(`M${100 + k * 10} 112 q${k * 30} -8 ${k * 36} -40 l${k * 4} -34 M${100 + k * 36} 90 q${k * 20} -4 ${k * 28} -26 M${100 + k * 46} 70 q${k * -10} -10 ${k * -12} -28`, W, 7)) + p('M80 108 q20 -12 40 0 l-8 40 q-4 18 -12 18 q-8 0 -12 -18z', W) + both((k) => rot(k * 40, 100 + k * 30, 112, e(100 + k * 30, 112, 16, 7, W))) + c(100, 158, 5, D) + c(89, 124, 3, D) + c(111, 124, 3, D)],
    emberable: ['Feuille d\'érable', 'creme', () => p('M100 24 l15 30 l16 -8 l-6 38 l22 -20 l5 13 l24 -4 l-9 28 l11 6 l-36 30 l5 14 l-40 -8 l-2 33 h-10 l-2 -33 l-40 8 l5 -14 l-36 -30 l11 -6 l-9 -28 l24 4 l5 -13 l22 20 l-6 -38 l16 8z', '#c22c2c')],
    embcroissant: ['Lune et étoiles', 'charbon', () => ring() + p('M108 38 a64 64 0 1 0 46 102 a52 52 0 0 1 -46 -102z', G) + [[138, 66, 11], [160, 100, 7], [120, 90, 5]].map(([x, y, s]) => p(`M${x} ${y - s} l${s * 0.3} ${s * 0.7} l${s * 0.7} ${s * 0.3} l-${s * 0.7} ${s * 0.3} l-${s * 0.3} ${s * 0.7} l-${s * 0.3} -${s * 0.7} l-${s * 0.7} -${s * 0.3} l${s * 0.7} -${s * 0.3}z`, W)).join('')],
    embmandala: ['Mandala', 'brique', () => [0, 45, 90, 135, 180, 225, 270, 315].map((a) => rot(a, 100, 100, p('M100 100 q-22 -34 0 -74 q22 40 0 74z', G))).join('') + [22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((a) => rot(a, 100, 100, p('M100 100 q-14 -24 0 -52 q14 28 0 52z', W) + c(100, 32, 4, W))).join('') + c(100, 100, 17, '#6f3524') + c(100, 100, 8, G)],
    embsommet: ['Sommet', 'petrole', () => c(100, 100, 74, 'none', `stroke="${W}" stroke-width="7"`) + c(126, 70, 13, G) + p('M38 140 L82 70 L106 108 L122 88 L162 140z', W) + p('M82 70 l16 26 l-12 -6 l-8 9 l-10 -4z', '#2a7f86') + line('M48 156 h104', W, 6)],
  };

  const named = (list) => Object.entries(list).map(([id, [name, tone, draw]]) => ({ id, name, svg: () => on(tone, draw()) }));
  return [
    { key: 'portraits', label: 'Portraits', items: portraits.map(([name, tone, o], i) => ({ id: `portrait${String(i + 1).padStart(2, '0')}`, name, svg: () => on(tone, portrait(o)) })) },
    { key: 'paysages', label: 'Paysages', items: Object.entries(landscapes).map(([id, [name, draw]]) => ({ id, name, svg: draw })) },
    { key: 'passions', label: 'Passions', items: named(hobbies) },
    { key: 'emblemes', label: 'Emblèmes', items: named(emblems) },
  ];
};
