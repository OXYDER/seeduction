// Dessine les avatars proposés aux profils famille : SVG maison, rendus en PNG 256 px dans frontend/public/avatars,
// et la liste dans frontend/src/lib/avatars.json. Lancer depuis la racine du dépôt : node tools/generer-avatars.cjs
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const sharp = require(path.join(root, 'backend', 'node_modules', 'sharp'));
const OUT = path.join(root, 'frontend', 'public', 'avatars');
const LIST = path.join(root, 'frontend', 'src', 'lib', 'avatars.json');

const INK = '#23212b';
const c = (x, y, r, f, extra = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${extra}/>`;
const e = (x, y, rx, ry, f, extra = '') => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${f}" ${extra}/>`;
const p = (d, f, extra = '') => `<path d="${d}" fill="${f}" ${extra}/>`;
const r = (x, y, w, h, rx, f, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${f}" ${extra}/>`;
const line = (d, col, w = 4) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const rot = (deg, x, y, inner) => `<g transform="rotate(${deg} ${x} ${y})">${inner}</g>`;
const both = (fn) => fn(-1) + fn(1);

const eye = (x, y, s = 1) => e(x, y, 7.5 * s, 9 * s, INK) + c(x + 2.6 * s, y - 3.4 * s, 2.8 * s, '#fff');
const eyes = (y = 102, dx = 26, s = 1) => eye(100 - dx, y, s) + eye(100 + dx, y, s);
const happyEyes = (y = 102, dx = 26) => both((k) => line(`M${100 + k * dx - 9} ${y + 3} q9 -12 18 0`, INK, 5));
const cheeks = (y = 122, dx = 44, col = '#ff7d8f') => both((k) => e(100 + k * dx, y, 10, 6, col, 'opacity=".55"'));
const smile = (y = 130, w = 12) => line(`M${100 - w} ${y} q${w} ${w * 0.8} ${w * 2} 0`, INK, 4);
const catMouth = (y = 128) => line(`M88 ${y} q6 8 12 0 q6 8 12 0`, INK, 3.5);
const openMouth = (y = 126) => p(`M84 ${y} q16 26 32 0 z`, '#7a2436') + p(`M91 ${y + 9} q9 -6 18 0 q-9 9 -18 0z`, '#ff8a9c');
const nose = (y = 118, col = INK) => p(`M92 ${y} q8 -6 16 0 q-2 8 -8 9 q-6 -1 -8 -9z`, col);

const bg = (a, b) => `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>${r(0, 0, 200, 200, 0, 'url(#g)')}${c(162, 36, 22, '#fff', 'opacity=".12"')}${c(30, 164, 34, '#fff', 'opacity=".09"')}`;
const BG = {
  sky: ['#7fd4ff', '#2f7fe0'], mint: ['#9df0cf', '#1fa57a'], sun: ['#ffe08a', '#f59b23'], rose: ['#ffb3c7', '#e4497d'], grape: ['#cdb4ff', '#6d46d6'],
  coral: ['#ffb199', '#e4553f'], night: ['#5566a8', '#151b3d'], lime: ['#d7f58a', '#6fae1f'], sand: ['#f6e2bd', '#c99a55'], ocean: ['#6fe3e1', '#12738f'],
  steel: ['#c9d3e3', '#66758f'], berry: ['#f59ee0', '#8d2f9c'],
};

// ------------------------------------------------------------------ animaux
const head = (col, rx = 62, ry = 56, y = 112) => e(100, y, rx, ry, col);
const roundEars = (col, inner, y = 60, dx = 44, s = 22) => both((k) => c(100 + k * dx, y, s, col) + c(100 + k * dx, y + 2, s * 0.55, inner));
const pointEars = (col, inner, dx = 40, top = 30) => both((k) => p(`M${100 + k * 62} 100 L${100 + k * (dx + 14)} ${top} L${100 + k * 8} 66 z`, col, `stroke="${col}" stroke-width="10" stroke-linejoin="round"`) + p(`M${100 + k * 50} 82 L${100 + k * (dx + 11)} ${top + 18} L${100 + k * 24} 66 z`, inner));
const muzzle = (col, y = 130, rx = 30, ry = 22) => e(100, y, rx, ry, col);
const whiskers = (col = INK) => both((k) => line(`M${100 + k * 40} 124 l${k * 30} -5 M${100 + k * 40} 132 l${k * 30} 5`, col, 2.5));

const animals = {
  chat: ['Chat', 'sun', () => pointEars('#f39a3d', '#ffc7b0') + head('#f39a3d') + line('M100 60 v20 M82 63 l4 15 M118 63 l-4 15', '#d6761f', 6) + eyes() + cheeks() + nose(115, '#e2647a') + catMouth() + whiskers()],
  chaton: ['Chat noir', 'grape', () => pointEars('#2c2a36', '#6a5f7c') + head('#2c2a36') + both((k) => e(100 + k * 26, 102, 12, 13, '#ffd84a') + e(100 + k * 26, 102, 4, 11, INK) + c(100 + k * 26 + 3, 97, 3, '#fff')) + nose(118, '#ff8fa3') + line('M88 131 q6 8 12 0 q6 8 12 0', '#d9d3e6', 3.5) + whiskers('#d9d3e6')],
  chien: ['Chien', 'sky', () => head('#e5b77c') + both((k) => rot(k * 20, 100 + k * 55, 96, e(100 + k * 56, 100, 21, 44, '#8a5a34'))) + e(126, 100, 22, 25, '#c48a52') + eyes() + muzzle('#fbe8cd') + nose(118) + smile(133) + p('M92 139 h16 v8 a8 8 0 0 1 -16 0z', '#ff7d8f')],
  renard: ['Renard', 'mint', () => pointEars('#ee7628', '#3a2418', 44, 24) + head('#ee7628') + p('M40 116 q34 4 60 34 q26 -30 60 -34 q-8 52 -60 52 q-52 0 -60 -52z', '#fff6ec') + eyes(100) + cheeks(122) + nose(132) + smile(148, 9)],
  ours: ['Ours', 'ocean', () => roundEars('#9a6238', '#d9a26f') + head('#9a6238') + eyes() + muzzle('#e8c39a') + nose(118) + smile(134) + cheeks()],
  panda: ['Panda', 'lime', () => roundEars('#2b2a33', '#45434f') + head('#fff') + both((k) => rot(k * 28, 100 + k * 27, 104, e(100 + k * 27, 104, 17, 21, '#2b2a33'))) + both((k) => c(100 + k * 25, 103, 7, '#fff') + c(100 + k * 25, 104, 4.5, INK)) + nose(124) + smile(138, 10) + cheeks(132, 40)],
  koala: ['Koala', 'rose', () => both((k) => c(100 + k * 56, 76, 30, '#9aa4b5') + c(100 + k * 56, 78, 18, '#f1dfe6')) + head('#aab3c2') + eyes(102, 30) + e(100, 122, 17, 23, '#3b3945') + c(94, 112, 4, '#6d6a7a') + smile(152, 9) + cheeks(128, 40)],
  lapin: ['Lapin', 'grape', () => both((k) => rot(k * 11, 100 + k * 25, 52, e(100 + k * 25, 46, 16, 44, '#f4f0f4') + e(100 + k * 25, 48, 8, 31, '#ffb3c7'))) + head('#f4f0f4', 58, 52, 118) + eyes(108) + nose(122, '#f2718f') + catMouth(132) + r(93, 139, 14, 13, 3, '#fff', `stroke="${INK}" stroke-width="2"`) + line('M100 139 v12', INK, 2) + cheeks(130)],
  souris: ['Souris', 'sun', () => roundEars('#9d9aab', '#ffc2d0', 66, 48, 30) + head('#b6b3c2', 54, 52, 116) + eyes(106, 24) + nose(124, '#f2718f') + catMouth(134) + whiskers()],
  tigre: ['Tigre', 'sky', () => roundEars('#f59b23', '#fff3e0', 62, 46, 20) + head('#f59b23') + line('M100 58 v22 M80 62 l6 17 M120 62 l-6 17 M42 100 h18 M43 116 h15 M158 100 h-18 M157 116 h-15', '#4a2a10', 7) + eyes() + muzzle('#fff3e0') + nose(118, '#e2647a') + catMouth(132) + whiskers()],
  lion: ['Lion', 'ocean', () => { let m = ''; for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; m += c(100 + Math.cos(a) * 62, 108 + Math.sin(a) * 58, 22, i % 2 ? '#c8691c' : '#df8127'); } return m + c(100, 108, 62, '#df8127') + roundEars('#f7c04a', '#e79a55', 72, 36, 15) + head('#f7c04a', 50, 48, 112) + eyes(104, 21) + muzzle('#fde8bb', 130, 25, 19) + nose(119) + smile(134, 10); }],
  cochon: ['Cochon', 'lime', () => pointEars('#f59db5', '#e8708f', 36, 42) + head('#f9b3c6') + eyes(98, 30) + e(100, 124, 27, 19, '#f08aa5') + e(91, 124, 4.5, 7, '#a4405c') + e(109, 124, 4.5, 7, '#a4405c') + smile(150, 12) + cheeks(126, 44)],
  grenouille: ['Grenouille', 'sand', () => both((k) => c(100 + k * 34, 70, 27, '#4fb85a') + c(100 + k * 34, 70, 18, '#fff') + c(100 + k * 32, 72, 9, INK) + c(100 + k * 32 + 3, 68, 3, '#fff')) + head('#4fb85a', 66, 48, 120) + line('M62 126 q38 30 76 0', INK, 5) + cheeks(122, 46) + c(91, 104, 2.5, '#24612c') + c(109, 104, 2.5, '#24612c')],
  singe: ['Singe', 'mint', () => both((k) => c(100 + k * 62, 108, 22, '#8b5a33') + c(100 + k * 62, 108, 12, '#f0c9a0')) + head('#8b5a33', 58, 58, 108) + p('M100 82 c-14 -18 -48 -6 -42 24 c-10 40 20 52 42 52 c22 0 52 -12 42 -52 c6 -30 -28 -42 -42 -24z', '#f0c9a0') + eyes(102, 22) + c(93, 122, 3, INK) + c(107, 122, 3, INK) + openMouth(132)],
  pingouin: ['Manchot', 'sky', () => e(100, 112, 66, 68, '#25304a') + p('M100 78 c-16 -20 -50 -4 -40 30 c-8 40 14 60 40 60 c26 0 48 -20 40 -60 c10 -34 -24 -50 -40 -30z', '#fff') + eyes(100, 23) + p('M84 116 q16 -10 32 0 q-8 18 -16 18 q-8 0 -16 -18z', '#f59b23') + cheeks(126, 38)],
  hibou: ['Hibou', 'night', () => pointEars('#8a5a34', '#b98254', 44, 36) + head('#8a5a34', 64, 62, 112) + both((k) => c(100 + k * 28, 100, 27, '#f4e3c2') + c(100 + k * 28, 100, 16, '#f5b82e') + c(100 + k * 28, 100, 9, INK) + c(100 + k * 28 + 4, 95, 3.5, '#fff')) + p('M90 118 h20 l-10 18z', '#f59b23') + line('M80 148 q8 8 16 0 q8 8 16 0 q4 5 8 2', '#c99a66', 4)],
  poussin: ['Poussin', 'ocean', () => line('M96 52 q2 -22 16 -22 M104 54 q10 -12 22 -8', '#f2b616', 7) + head('#ffd93b', 62, 60, 110) + eyes(100, 28) + p('M84 118 h32 l-16 12z', '#f59b23') + p('M88 126 h24 l-12 12z', '#e07d12') + cheeks(122, 44)],
  vache: ['Vache', 'lime', () => both((k) => line(`M${100 + k * 30} 66 q${k * 4} -24 ${k * 22} -26`, '#e8d3a6', 11) + rot(k * 24, 100 + k * 66, 90, e(100 + k * 66, 90, 25, 14, '#fff'))) + head('#fff', 56, 58, 108) + p('M52 84 q26 -34 46 -16 q-4 26 -24 30 q-18 2 -22 -14z', '#39333f') + eyes(100, 24) + e(100, 142, 40, 26, '#f7b7bd') + e(86, 140, 5, 7, '#9c5560') + e(114, 140, 5, 7, '#9c5560') + line('M90 156 q10 6 20 0', '#9c5560', 4)],
  raton: ['Raton laveur', 'sun', () => pointEars('#7d7f8c', '#3b3c48', 42, 36) + head('#9a9ca9') + p('M40 104 q22 -30 60 -2 q38 -28 60 2 q-10 30 -34 24 q-14 -4 -26 -16 q-12 12 -26 16 q-24 6 -34 -24z', '#3b3c48') + both((k) => c(100 + k * 27, 103, 8, '#fff') + c(100 + k * 27, 104, 5, INK)) + muzzle('#f2f2f5', 136, 28, 22) + nose(126) + smile(142, 9)],
  cerf: ['Cerf', 'mint', () => both((k) => line(`M${100 + k * 22} 66 l${k * 14} -34 m${k * -7} 17 l${k * 20} -6 m${k * -14} -8 l${k * -2} -16`, '#f4e3c2', 8) + rot(k * 30, 100 + k * 60, 92, e(100 + k * 60, 92, 24, 13, '#b5763f'))) + head('#b5763f', 50, 58, 112) + eyes(104, 22) + muzzle('#f4dcb8', 138, 28, 24) + nose(128) + smile(148, 9) + c(84, 74, 4, '#f4dcb8') + c(116, 74, 4, '#f4dcb8') + c(100, 82, 3.5, '#f4dcb8')],
  elephant: ['Éléphant', 'rose', () => both((k) => e(100 + k * 62, 104, 32, 46, '#8e9bb3') + e(100 + k * 62, 104, 20, 32, '#f0b9c8')) + head('#a3afc6', 50, 56, 102) + eyes(94, 23) + p('M84 112 q16 -10 32 0 q-4 20 0 34 q4 12 18 8 q6 14 -10 18 q-26 4 -28 -22 q0 -22 -12 -38z', '#a3afc6') + line('M90 132 q10 4 20 0 M92 146 q9 4 18 0', '#7f8ba3', 3) + cheeks(114, 36)],
  loup: ['Loup', 'night', () => pointEars('#6f7688', '#c9ced9', 42, 24) + head('#838b9e') + p('M42 112 q36 -6 58 30 q22 -36 58 -30 q-10 56 -58 56 q-48 0 -58 -56z', '#eef0f5') + both((k) => e(100 + k * 26, 100, 11, 9, '#ffd84a') + c(100 + k * 26, 100, 4.5, INK)) + both((k) => line(`M${100 + k * 40} 84 l${k * -24} 8`, '#4d5365', 5)) + nose(128) + smile(146, 10)],
  herisson: ['Hérisson', 'lime', () => { let s = ''; for (let i = 0; i <= 14; i++) { const a = Math.PI * (0.92 + (i / 14) * 1.16); s += line(`M100 112 L${100 + Math.cos(a) * 84} ${112 + Math.sin(a) * 80}`, i % 2 ? '#6b4428' : '#8a5a34', 15); } return s + c(100, 108, 58, '#7a4e2d') + head('#f2d2a6', 48, 46, 124) + eyes(116, 20) + nose(130) + smile(145, 9) + cheeks(134, 33); }],
  mouton: ['Mouton', 'sky', () => { let w = ''; [[58, 78], [82, 60], [112, 58], [140, 76], [150, 106], [142, 138], [58, 140], [48, 108], [100, 152]].forEach(([x, y]) => { w += c(x, y, 27, '#fbfaf7'); }); return w + c(100, 106, 52, '#fbfaf7') + both((k) => rot(k * 28, 100 + k * 50, 108, e(100 + k * 50, 108, 20, 11, '#d9b08c'))) + e(100, 116, 38, 42, '#e9c6a2') + c(88, 78, 15, '#fbfaf7') + c(108, 76, 17, '#fbfaf7') + eyes(108, 17, 0.9) + nose(124, '#8c5a4a') + smile(140, 9) + cheeks(130, 26); }],
  girafe: ['Girafe', 'ocean', () => both((k) => line(`M${100 + k * 18} 64 l${k * 6} -30`, '#d99a2b', 9) + c(100 + k * 25, 32, 9, '#8a5a1e') + rot(k * 26, 100 + k * 56, 78, e(100 + k * 56, 78, 24, 12, '#f5c04a'))) + head('#f7c85a', 46, 60, 108) + c(72, 82, 8, '#c8871f') + c(126, 74, 9, '#c8871f') + c(134, 112, 7, '#c8871f') + c(66, 116, 6, '#c8871f') + eyes(100, 21) + muzzle('#fbe3ac', 142, 34, 26) + c(89, 138, 4, '#8a5a1e') + c(111, 138, 4, '#8a5a1e') + smile(152, 11)],
  zebre: ['Zèbre', 'coral', () => pointEars('#fff', '#ffc2d0', 34, 30) + line('M100 40 v26 M90 46 l8 20 M110 46 l-8 20', INK, 8) + head('#fff', 48, 62, 112) + line('M60 82 l22 8 M54 102 l18 3 M140 82 l-22 8 M146 102 l-18 3 M92 54 l8 28 l8 -28', INK, 7) + eyes(104, 21) + muzzle('#5a5866', 144, 34, 24) + c(88, 142, 4, INK) + c(112, 142, 4, INK) + line('M90 156 q10 6 20 0', INK, 3.5)],
  pieuvre: ['Pieuvre', 'sun', () => [46, 68, 90, 110, 132, 154].map((x, i) => line(`M${100 + (x - 100) * 0.55} 128 q${(x - 100) * 0.5} 20 ${x - 100 - (x - 100) * 0.55} 30 q${i < 3 ? -12 : 12} 10 ${i < 3 ? -4 : 4} -4`, '#b463d6', 17)).join('') + e(100, 94, 56, 54, '#c678e6') + eyes(100, 22) + smile(122, 12) + cheeks(116, 36) + c(76, 62, 7, '#e0a8f4') + c(94, 52, 4, '#e0a8f4')],
  baleine: ['Baleine', 'sand', () => line('M100 56 q-2 -18 -18 -22 M100 56 q2 -18 18 -22 M100 56 v-26', '#5cc8f2', 6) + e(100, 118, 68, 56, '#3b82c4') + p('M36 132 q64 34 128 0 q-14 44 -64 42 q-50 2 -64 -42z', '#d6ecfa') + eyes(108, 34) + smile(134, 16) + cheeks(124, 50)],
  abeille: ['Abeille', 'sky', () => both((k) => e(100 + k * 58, 82, 28, 34, '#eaf7ff', 'opacity=".9"') + line(`M${100 + k * 16} 62 q${k * 4} -24 ${k * 20} -26`, INK, 4) + c(100 + k * 38, 35, 7, INK)) + c(100, 112, 58, '#ffcc2f') + line('M52 82 q48 -18 96 0 M50 152 q50 18 100 0', '#33262a', 13) + eyes(108, 22) + smile(126, 11) + cheeks(122, 36)],
  coccinelle: ['Coccinelle', 'lime', () => both((k) => line(`M${100 + k * 18} 60 q${k * 6} -22 ${k * 22} -24`, INK, 4) + c(100 + k * 42, 36, 7, INK)) + c(100, 112, 62, '#e5372f') + line('M100 100 v74', INK, 4) + c(68, 120, 11, INK) + c(132, 120, 11, INK) + c(80, 154, 8, INK) + c(120, 154, 8, INK) + p('M52 90 a56 44 0 0 1 96 0 q-48 26 -96 0z', INK) + both((k) => c(100 + k * 20, 78, 8, '#fff') + c(100 + k * 20, 79, 4.5, INK)) + line('M90 92 q10 6 20 0', '#fff', 3)],
  licorne: ['Licorne', 'grape', () => p('M100 14 l13 52 h-26z', '#ffd45c') + line('M93 46 l15 -6 M91 58 l19 -7', '#e5a91f', 3) + pointEars('#fff', '#ffc2d0', 36, 40) + head('#fff', 52, 58, 112) + p('M56 76 q-26 26 -14 70 q10 -16 18 -18 q-8 -28 14 -46z', '#ff8fc7') + p('M60 70 q18 -20 42 -6 q-18 2 -26 22 q-8 -14 -16 -16z', '#8ec9ff') + happyEyes(106, 22) + muzzle('#ffe3ee', 142, 30, 22) + c(90, 140, 3.5, '#d77aa0') + c(110, 140, 3.5, '#d77aa0') + cheeks(124, 36)],
  dragon: ['Dragon', 'night', () => both((k) => p(`M${100 + k * 30} 66 q${k * 8} -36 ${k * 34} -38 q${k * -6} 22 ${k * -6} 48z`, '#f4e3c2')) + head('#34b36a', 60, 56, 108) + p('M86 56 l14 -24 l14 24z', '#228a4c') + eyes(98, 28) + e(100, 138, 42, 27, '#5ed08c') + c(86, 132, 5, '#1d6f3f') + c(114, 132, 5, '#1d6f3f') + line('M74 150 q26 16 52 0', INK, 4) + p('M82 154 l6 10 l5 -7z M118 154 l-6 10 l-5 -7z', '#fff')],
  dino: ['Dinosaure', 'coral', () => [[62, 66, -35], [86, 50, -12], [114, 50, 12], [138, 66, 35]].map(([x, y, a]) => rot(a, x, y, p(`M${x - 11} ${y + 12} l11 -28 l11 28z`, '#f5b82e'))).join('') + head('#7ccf4f', 60, 58, 112) + eyes(100, 28) + c(88, 122, 3, '#3d7a22') + c(112, 122, 3, '#3d7a22') + openMouth(134) + p('M88 134 l5 8 l5 -8z M102 134 l5 8 l5 -8z', '#fff') + cheeks(124, 42, '#ffb23f')],
};

// ------------------------------------------------------------------ robots, monstres, extraterrestres
const antenna = (col, tip) => line('M100 56 v-24', col, 6) + c(100, 28, 10, tip);
const creatures = {
  robot1: ['Robot bleu', 'sun', () => antenna('#4d6b8f', '#ff5a5a') + both((k) => r(100 + k * 66 - 8, 92, 16, 36, 6, '#4d6b8f')) + r(40, 56, 120, 112, 26, '#6f93bd') + r(56, 76, 88, 52, 18, '#14233c') + both((k) => c(100 + k * 22, 102, 11, '#5ef2ff') + c(100 + k * 22 + 4, 98, 3.5, '#fff')) + r(74, 140, 52, 14, 7, '#14233c') + line('M88 140 v14 M100 140 v14 M112 140 v14', '#6f93bd', 3)],
  robot2: ['Robot rouge', 'steel', () => both((k) => line(`M${100 + k * 30} 62 l${k * 10} -26`, '#8f2f2f', 6) + c(100 + k * 40, 34, 8, '#ffd45c')) + c(100, 112, 62, '#e25249') + r(52, 86, 96, 40, 20, '#2a1d24') + happyEyesColor('#ffd45c') + line('M76 146 q24 16 48 0', '#2a1d24', 7)],
  robot3: ['Robot vert', 'grape', () => antenna('#2d6a58', '#ffd45c') + r(48, 58, 104, 108, 52, '#48b39a') + c(100, 100, 32, '#fff') + c(100, 102, 19, '#244b9c') + c(100, 102, 10, INK) + c(108, 94, 6, '#fff') + line('M80 146 h40', '#1d4a3d', 7) + both((k) => c(100 + k * 60, 112, 12, '#2d6a58'))],
  monstre1: ['Monstre violet', 'lime', () => both((k) => p(`M${100 + k * 28} 62 q${k * 6} -30 ${k * 28} -34 q${k * -2} 24 ${k * -8} 46z`, '#f4e3c2')) + c(100, 114, 64, '#8e5ad6') + eyes(98, 24, 1.3) + openMouth(128) + p('M88 128 l6 10 l6 -10z M100 128 l6 10 l6 -10z', '#fff') + c(60, 142, 6, '#a97ce6') + c(140, 80, 8, '#a97ce6')],
  monstre2: ['Monstre à un œil', 'rose', () => line('M70 62 q-8 -26 -24 -26 M130 62 q8 -26 24 -26', '#2aa6a0', 8) + c(100, 112, 66, '#37c2ba') + c(100, 96, 32, '#fff') + c(100, 100, 16, '#5b3aa8') + c(100, 100, 8, INK) + c(108, 92, 5, '#fff') + line('M72 146 q28 22 56 0', INK, 5) + p('M86 153 l5 10 l6 -8z', '#fff')],
  monstre3: ['Boule de poils', 'sky', () => { let f = ''; for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; f += line(`M100 110 L${100 + Math.cos(a) * 74} ${110 + Math.sin(a) * 70}`, '#f2833a', 16); } return f + c(100, 110, 60, '#f2833a') + eyes(100, 22, 1.2) + openMouth(124); }],
  monstre4: ['Monstre à trois yeux', 'sun', () => e(100, 116, 62, 60, '#e0569b') + both((k) => line(`M${100 + k * 20} 64 l${k * 14} -24`, '#c23c80', 8) + c(100 + k * 34, 38, 9, '#c23c80')) + both((k) => c(100 + k * 30, 100, 13, '#fff') + c(100 + k * 30, 102, 7, INK)) + c(100, 82, 14, '#fff') + c(100, 84, 7.5, INK) + smile(134, 22) + cheeks(124, 44, '#ffb3d4')],
  extra1: ['Extraterrestre', 'night', () => line('M72 60 l-14 -26 M128 60 l14 -26', '#59c44a', 6) + c(56, 32, 9, '#a6f08c') + c(144, 32, 9, '#a6f08c') + p('M100 48 c-46 0 -70 30 -64 62 c6 34 44 66 64 66 c20 0 58 -32 64 -66 c6 -32 -18 -62 -64 -62z', '#7ee06a') + both((k) => rot(k * -28, 100 + k * 28, 106, e(100 + k * 28, 106, 17, 26, INK) + c(100 + k * 28 + 4, 95, 5, '#fff'))) + smile(148, 10)],
  extra2: ['Soucoupe', 'night', () => c(40, 48, 3, '#fff') + c(160, 70, 2.5, '#fff') + c(60, 170, 2, '#fff') + e(100, 92, 42, 42, '#bff0ff') + c(100, 88, 24, '#7ee06a') + eyes(86, 10, 0.6) + smile(98, 6) + e(100, 122, 76, 26, '#b9c4d8') + e(100, 116, 76, 18, '#dbe3f2') + [46, 73, 100, 127, 154].map((x, i) => c(x, 128 + (i === 2 ? 6 : i % 4 === 0 ? -2 : 3), 6, '#ffd45c')).join('')],
  fantome: ['Fantôme', 'grape', () => p('M42 174 v-70 a58 58 0 0 1 116 0 v70 l-19 -14 l-19 14 l-20 -14 l-20 14 l-19 -14z', '#fbfbff') + eyes(98, 22, 1.15) + e(100, 128, 10, 13, INK) + cheeks(118, 38)],
  citrouille: ['Citrouille', 'night', () => r(92, 38, 16, 28, 5, '#4f8a2f') + e(70, 116, 38, 56, '#ee7d1f') + e(130, 116, 38, 56, '#ee7d1f') + e(100, 116, 40, 60, '#f78f2e') + p('M62 100 l18 -20 l14 22z M138 100 l-18 -20 l-14 22z', '#3b1d05') + p('M60 132 q40 44 80 0 l-12 8 l-10 -8 l-10 10 l-10 -10 l-10 10 l-10 -10 l-8 8z', '#3b1d05')],
  bonhomme: ['Bonhomme de neige', 'ocean', () => r(70, 18, 60, 42, 6, '#2b2a33') + r(52, 56, 96, 12, 6, '#2b2a33') + r(70, 46, 60, 10, 0, '#e5372f') + c(100, 120, 58, '#fff') + eyes(104, 20, 0.9) + p('M96 116 l46 12 l-44 8z', '#f59b23') + [74, 87, 100, 113, 126].map((x, i) => c(x, 146 + [0, 7, 9, 7, 0][i], 4, INK)).join('') + r(54, 168, 92, 20, 9, '#e5372f')],
};
function happyEyesColor(col) { return both((k) => line(`M${100 + k * 22 - 11} 112 q11 -16 22 0`, col, 7)); }

// ------------------------------------------------------------------ objets
const face = (y = 108, dx = 20) => eyes(y, dx, 0.9) + smile(y + 18, 10) + cheeks(y + 14, dx + 16);
const objects = {
  etoile: ['Étoile', 'night', () => p('M100 26 l22 48 l52 6 l-39 36 l11 52 l-46 -27 l-46 27 l11 -52 l-39 -36 l52 -6z', '#ffd23f', 'stroke="#ffd23f" stroke-width="12" stroke-linejoin="round"') + face(100, 18)],
  soleil: ['Soleil', 'sky', () => { let s = ''; for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; s += line(`M${100 + Math.cos(a) * 60} ${102 + Math.sin(a) * 60} L${100 + Math.cos(a) * 82} ${102 + Math.sin(a) * 82}`, '#ffd23f', 11); } return s + c(100, 102, 52, '#ffd23f') + happyEyes(96, 18) + openMouth(110) + cheeks(112, 32); }],
  lune: ['Lune', 'night', () => c(44, 52, 4, '#fff') + c(160, 44, 3, '#fff') + c(166, 150, 4, '#fff') + p('M118 30 a74 74 0 1 0 50 116 a62 62 0 0 1 -50 -116z', '#ffe9a8') + line('M62 100 q9 8 18 0', INK, 4) + line('M104 108 q8 8 16 0', INK, 4) + smile(130, 9) + cheeks(120, 38)],
  planete: ['Planète', 'night', () => c(40, 44, 3, '#fff') + c(168, 160, 3, '#fff') + c(100, 102, 54, '#4ec5e0') + p('M62 66 q20 -16 40 -8 q-4 18 -24 20 q-16 0 -16 -12z M124 130 q18 -8 24 6 q-12 18 -26 16z', '#6bd68a') + line('M28 120 q10 28 80 4 q70 -26 66 -50 q-2 -10 -22 -6', '#ffc14d', 10) + face(98, 18)],
  fusee: ['Fusée', 'night', () => c(42, 60, 3, '#fff') + c(158, 40, 3, '#fff') + c(150, 150, 4, '#fff') + p('M84 148 q16 46 32 0z', '#ffb23f') + p('M92 148 q8 28 16 0z', '#ffe14d') + p('M66 118 l-24 38 l30 -8z M134 118 l24 38 l-30 -8z', '#e5372f') + p('M100 20 q46 34 36 128 h-72 q-10 -94 36 -128z', '#f4f6fb') + p('M100 20 q22 16 30 42 h-60 q8 -26 30 -42z', '#e5372f') + c(100, 100, 26, '#4d6b8f') + c(100, 100, 19, '#a8e4ff') + eyes(100, 8, 0.5) + smile(108, 5)],
  ballon: ['Ballon de soccer', 'lime', () => c(100, 104, 68, '#fff') + p('M100 38 l18 13 l-7 21 h-22 l-7 -21z', INK) + p('M36 90 l18 -8 l14 18 l-12 20 l-20 -6z M164 90 l-18 -8 l-14 18 l12 20 l20 -6z', INK) + face(106, 18)],
  rondelle: ['Rondelle de hockey', 'ocean', () => line('M34 40 l56 112 h40', '#c99a55', 13) + line('M166 40 l-56 112 h-40', '#a97c3c', 13) + e(100, 134, 60, 30, '#14141a') + r(40, 104, 120, 30, 0, '#14141a') + e(100, 104, 60, 28, '#33333d') + eyes(104, 20, 0.8) + line('M90 119 q10 8 20 0', '#fff', 4)],
  ballonpanier: ['Ballon de basket', 'night', () => c(100, 104, 68, '#ec7a25') + line('M32 104 h136 M100 36 v136 M54 54 q40 50 0 100 M146 54 q-40 50 0 100', '#7a360b', 4) + face(94, 22)],
  pizza: ['Pizza', 'mint', () => p('M30 62 q70 -34 140 0 l-70 116z', '#ffd45c') + p('M30 62 q70 -34 140 0 l-8 14 q-62 -30 -124 0z', '#d9923f') + c(66, 82, 10, '#d93a2b') + c(130, 84, 9, '#d93a2b') + c(100, 150, 8, '#d93a2b') + face(100, 17)],
  beigne: ['Beigne', 'sky', () => c(100, 106, 68, '#d99a54') + p('M100 42 c40 0 64 28 62 58 c-8 14 -18 -2 -26 10 c-6 12 -16 4 -24 14 c-10 10 -18 -6 -28 4 c-12 12 -18 -12 -28 -8 c-12 6 -14 -12 -20 -18 c-2 -32 24 -60 64 -60z', '#ff7fb0') + c(100, 100, 19, '#8a5a2a') + c(100, 100, 14, '#2f7fe0') + [[66, 74, 20], [90, 60, -30], [126, 66, 45], [142, 92, -10], [58, 98, 70], [118, 54, 0]].map(([x, y, a], i) => rot(a, x, y, r(x - 7, y - 2.5, 14, 5, 2.5, ['#fff', '#ffe14d', '#6fe3e1'][i % 3]))).join('') + eyes(138, 26, 0.8) + smile(150, 9)],
  petitgateau: ['Petit gâteau', 'grape', () => p('M56 112 h88 l-14 62 h-60z', '#4ec5e0') + line('M76 118 l6 50 M100 118 v50 M124 118 l-6 50', '#2f9ab3', 4) + c(68, 104, 24, '#fff0d6') + c(132, 104, 24, '#fff0d6') + c(100, 96, 34, '#fff0d6') + c(100, 66, 24, '#fff0d6') + c(100, 38, 12, '#e5372f') + face(94, 18)],
  fraise: ['Fraise', 'lime', () => p('M100 176 c-34 -14 -64 -56 -62 -90 c2 -30 36 -34 62 -22 c26 -12 60 -8 62 22 c2 34 -28 76 -62 90z', '#e93b4e') + p('M100 70 l-34 -14 l22 -6 l-8 -22 l20 14 l20 -14 l-8 22 l22 6z', '#3fa33c') + [[66, 92], [134, 92], [76, 142], [124, 142], [100, 156], [100, 84]].map(([x, y]) => e(x, y, 2.5, 4, '#ffe14d')).join('') + face(108, 18)],
  melon: ['Melon d\'eau', 'sky', () => p('M22 78 h156 a78 84 0 0 1 -156 0z', '#2f9a3e') + p('M34 78 h132 a66 72 0 0 1 -132 0z', '#eaf7d0') + p('M42 78 h116 a58 62 0 0 1 -116 0z', '#f0475a') + [[62, 90], [138, 90], [80, 124], [120, 124]].map(([x, y]) => e(x, y, 3, 5, INK)).join('') + face(94, 18)],
  manette: ['Manette', 'berry', () => p('M58 70 h84 c28 0 40 40 40 70 c0 30 -28 30 -42 6 c-8 -12 -14 -16 -24 -16 h-32 c-10 0 -16 4 -24 16 c-14 24 -42 24 -42 -6 c0 -30 12 -70 40 -70z', '#2f3350') + line('M54 98 v24 M42 110 h24', '#e8ebff', 8) + c(146, 98, 7, '#ff5a6e') + c(146, 122, 7, '#4dd68a') + c(134, 110, 7, '#ffd23f') + c(158, 110, 7, '#4aa8ff') + eyes(98, 12, 0.6) + line('M92 112 q8 7 16 0', '#fff', 3.5)],
  casque: ['Écouteurs', 'sun', () => line('M40 118 v-18 a60 60 0 0 1 120 0 v18', '#2f3350', 14) + c(100, 120, 48, '#fff2d9') + happyEyes(114, 17) + openMouth(128) + r(24, 100, 32, 56, 15, '#e5484d') + r(144, 100, 32, 56, 15, '#e5484d')],
  guitare: ['Guitare', 'coral', () => rot(35, 100, 100, r(92, 12, 16, 92, 3, '#6b4428') + r(86, 8, 28, 22, 6, '#3b2415') + c(100, 112, 34, '#f0a03c') + c(100, 146, 44, '#f0a03c') + c(100, 128, 15, '#4a2a10') + r(84, 162, 32, 8, 3, '#4a2a10') + line('M96 30 v134 M104 30 v134', '#fff2d9', 2))],
  couronne: ['Couronne', 'berry', () => p('M36 148 l-8 -86 l38 34 l34 -52 l34 52 l38 -34 l-8 86z', '#ffd23f', 'stroke="#ffd23f" stroke-width="8" stroke-linejoin="round"') + r(36, 140, 128, 22, 7, '#f0b017') + c(28, 58, 9, '#fff2a8') + c(100, 40, 9, '#fff2a8') + c(172, 58, 9, '#fff2a8') + c(100, 151, 7, '#e5372f') + c(68, 151, 6, '#4aa8ff') + c(132, 151, 6, '#4dd68a') + eyes(112, 18, 0.8) + smile(126, 9)],
  popcorn: ['Maïs soufflé', 'night', () => [[62, 70], [84, 54], [112, 56], [138, 70], [100, 74], [74, 82], [126, 82]].map(([x, y]) => c(x, y, 21, '#fff3c4') + c(x - 5, y - 5, 8, '#fffdf0')).join('') + p('M48 84 h104 l-14 94 h-76z', '#fff') + p('M48 84 h21 l8 94 h-15z M90 84 h20 l-2 94 h-16z M131 84 h21 l-14 94 h-15z', '#e5372f') + r(62, 102, 76, 46, 14, '#fff') + eyes(118, 16, 0.8) + smile(132, 9)],
};

// ------------------------------------------------------------------ personnages
const SKIN = ['#ffdcc2', '#f2c19a', '#d99a6c', '#b87748', '#8a5330', '#5e3721'];
const HAIR = { noir: '#24201f', brun: '#6b4026', blond: '#f0c25a', roux: '#d9622b', gris: '#b9bcc4', violet: '#7b52c4', bleu: '#2f7fe0', rose: '#ee6fa6' };
const hairBack = {
  long: (h) => p('M40 104 a60 64 0 0 1 120 0 v66 q-22 12 -34 0 h-52 q-12 12 -34 0z', h),
  tresses: (h) => both((k) => [0, 1, 2, 3].map((i) => c(100 + k * (54 + i * 2), 112 + i * 19, 13 - i, h)).join('') + c(100 + k * 61, 190, 7, '#ff5a6e')),
  afro: (h) => [[100, 60, 44], [60, 76, 30], [140, 76, 30], [48, 108, 24], [152, 108, 24]].map(([x, y, s]) => c(x, y, s, h)).join(''),
  chignon: (h) => c(100, 40, 24, h),
  queue: (h) => rot(-30, 152, 96, e(156, 108, 19, 42, h)),
};
const hairFront = {
  court: (h) => p('M50 100 q-4 -52 50 -54 q54 2 50 54 q-10 -26 -26 -30 q-34 14 -74 30z', h),
  long: (h) => p('M50 104 q-4 -56 50 -58 q54 2 50 58 q-8 -30 -22 -36 q-30 22 -78 36z', h),
  frange: (h) => p('M50 104 q-6 -58 50 -58 q56 0 50 58 l-8 -22 q-42 8 -84 0z', h),
  pics: (h) => p('M52 90 l-6 -34 l24 12 l6 -34 l22 24 l18 -28 l10 32 l26 -8 l-4 36 q-48 -24 -96 0z', h),
  boucles: (h) => [[64, 70, 17], [84, 58, 19], [108, 56, 20], [132, 66, 18], [146, 86, 13], [54, 88, 13]].map(([x, y, s]) => c(x, y, s, h)).join(''),
  ras: (h) => p('M54 92 q2 -42 46 -44 q44 2 46 44 q-46 -22 -92 0z', h, 'opacity=".9"'),
  mohawk: (h) => p('M88 76 q-6 -52 14 -60 q22 12 12 60z', h),
  chauve: () => '',
};
const accessory = {
  lunettes: () => both((k) => c(100 + k * 24, 106, 17, 'none', 'stroke="#2f3350" stroke-width="4.5"')) + line('M93 104 q7 -6 14 0', '#2f3350', 4),
  soleil: () => both((k) => r(100 + k * 24 - 18, 95, 36, 22, 10, '#17171f')) + line('M94 102 h12', '#17171f', 5),
  casquette: (col = '#e5372f') => p('M50 82 a50 44 0 0 1 100 0z', col) + p('M96 74 h76 q4 12 -14 12 h-62z', col) + c(100, 40, 6, '#fff'),
  tuque: () => p('M48 86 a52 52 0 0 1 104 0z', '#c8102e') + r(44, 76, 112, 18, 9, '#1f3a6e') + c(100, 32, 13, '#fff'),
  couronne: () => p('M66 62 l-4 -34 l20 16 l18 -26 l18 26 l20 -16 l-4 34z', '#ffd23f'),
  barbe: (h) => p('M52 112 q6 66 48 66 q42 0 48 -66 q-14 22 -26 18 q-22 -10 -44 0 q-12 4 -26 -18z', h),
  moustache: (h) => p('M100 126 q-14 -10 -30 2 q14 14 30 2 q16 12 30 -2 q-16 -12 -30 -2z', h),
  ecouteurs: () => line('M46 108 v-14 a54 54 0 0 1 108 0 v14', '#2f3350', 9) + r(36, 96, 20, 34, 9, '#4aa8ff') + r(144, 96, 20, 34, 9, '#4aa8ff'),
  boucle: () => p('M122 52 l22 -14 v28z M122 52 l-20 -14 v28z', '#ff5a8c') + c(122, 52, 7, '#e0306a'),
};
function person({ skin, hair = 'court', color = 'brun', shirt = '#4aa8ff', add = [], mouth = 'smile', eyesStyle = 'dot' }) {
  const s = SKIN[skin]; const h = HAIR[color];
  const covered = add.includes('casquette') || add.includes('tuque');
  return (hairBack[hair] ? hairBack[hair](h) : '')
    + p('M44 200 q2 -42 56 -42 q54 0 56 42z', shirt)
    + r(86, 140, 28, 28, 10, s)
    + both((k) => c(100 + k * 50, 108, 11, s))
    + e(100, 104, 50, 54, s)
    + (covered ? '' : (hairFront[hair] || (hair === 'afro' || hair === 'queue' || hair === 'tresses' || hair === 'chignon' ? hairFront.court : () => ''))(h))
    + (add.includes('barbe') ? accessory.barbe(h) : '')
    + (eyesStyle === 'happy' ? happyEyes(106, 22) : eyes(106, 22, 0.85))
    + line('M70 90 q8 -6 18 -2 M112 88 q10 -4 18 2', '#3a2a22', 3.5)
    + (mouth === 'open' ? openMouth(130) : smile(132, 12))
    + (skin < 3 ? cheeks(124, 34) : '')
    + add.filter((a) => a !== 'barbe').map((a) => accessory[a](h)).join('');
}
const people = [
  ['Garçon aux cheveux courts', 'sky', { skin: 0, hair: 'court', color: 'brun', shirt: '#e5484d' }],
  ['Fille aux cheveux longs', 'rose', { skin: 1, hair: 'long', color: 'noir', shirt: '#6d46d6', add: ['boucle'] }],
  ['Fille aux tresses', 'sun', { skin: 0, hair: 'tresses', color: 'roux', shirt: '#1fa57a', mouth: 'open' }],
  ['Garçon aux pics', 'mint', { skin: 2, hair: 'pics', color: 'noir', shirt: '#2f7fe0', mouth: 'open' }],
  ['Chevelure afro', 'grape', { skin: 4, hair: 'afro', color: 'noir', shirt: '#f59b23' }],
  ['Lunettes et chignon', 'ocean', { skin: 1, hair: 'chignon', color: 'brun', shirt: '#e4497d', add: ['lunettes'] }],
  ['Casquette', 'lime', { skin: 3, hair: 'court', color: 'noir', shirt: '#33415c', add: ['casquette'] }],
  ['Tuque', 'night', { skin: 0, hair: 'long', color: 'blond', shirt: '#1f3a6e', add: ['tuque'] }],
  ['Papa barbu', 'sand', { skin: 1, hair: 'court', color: 'brun', shirt: '#2f6b4f', add: ['barbe'] }],
  ['Maman blonde', 'coral', { skin: 0, hair: 'long', color: 'blond', shirt: '#12738f' }],
  ['Grand-papa', 'steel', { skin: 1, hair: 'chauve', color: 'gris', shirt: '#6b4428', add: ['lunettes', 'moustache'] }],
  ['Grand-maman', 'berry', { skin: 0, hair: 'chignon', color: 'gris', shirt: '#4d6b8f', add: ['lunettes'], eyesStyle: 'happy' }],
  ['Cheveux violets', 'sun', { skin: 2, hair: 'frange', color: 'violet', shirt: '#23212b', add: ['ecouteurs'] }],
  ['Crête bleue', 'coral', { skin: 0, hair: 'mohawk', color: 'bleu', shirt: '#23212b', mouth: 'open' }],
  ['Bouclettes', 'sky', { skin: 3, hair: 'boucles', color: 'brun', shirt: '#ffd23f', eyesStyle: 'happy', mouth: 'open' }],
  ['Queue de cheval', 'mint', { skin: 2, hair: 'queue', color: 'brun', shirt: '#e5484d' }],
  ['Lunettes de soleil', 'ocean', { skin: 4, hair: 'ras', color: 'noir', shirt: '#fff', add: ['soleil'] }],
  ['Princesse', 'grape', { skin: 1, hair: 'long', color: 'roux', shirt: '#ee6fa6', add: ['couronne'] }],
  ['Prince', 'night', { skin: 5, hair: 'ras', color: 'noir', shirt: '#6d46d6', add: ['couronne'] }],
  ['Cheveux roses', 'lime', { skin: 1, hair: 'boucles', color: 'rose', shirt: '#12738f', eyesStyle: 'happy' }],
  ['Joueuse', 'night', { skin: 3, hair: 'queue', color: 'noir', shirt: '#c8102e', add: ['ecouteurs'], mouth: 'open' }],
  ['Tresses noires', 'sun', { skin: 5, hair: 'tresses', color: 'noir', shirt: '#4aa8ff', mouth: 'open' }],
  ['Roux à lunettes', 'ocean', { skin: 0, hair: 'frange', color: 'roux', shirt: '#33415c', add: ['lunettes'] }],
  ['Barbe noire', 'sand', { skin: 4, hair: 'court', color: 'noir', shirt: '#e5e8f0', add: ['barbe'] }],
];

const GROUPS = [
  ...require('./avatars-adultes.cjs')({ c, e, p, r, line, rot, both }),
  { key: 'animaux', label: 'Animaux', items: Object.entries(animals).map(([id, [name, tone, draw]]) => ({ id, name, tone, draw })) },
  { key: 'personnages', label: 'Personnages', items: people.map(([name, tone, o], i) => ({ id: `perso${String(i + 1).padStart(2, '0')}`, name, tone, draw: () => person(o) })) },
  { key: 'monstres', label: 'Robots et monstres', items: Object.entries(creatures).map(([id, [name, tone, draw]]) => ({ id, name, tone, draw })) },
  { key: 'plaisirs', label: 'Objets et gâteries', items: Object.entries(objects).map(([id, [name, tone, draw]]) => ({ id, name, tone, draw })) },
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const ids = GROUPS.flatMap((g) => g.items.map((a) => a.id));
  const bad = ids.filter((id, i) => !/^[a-z0-9]+$/.test(id) || ids.indexOf(id) !== i);
  if (bad.length) throw new Error(`identifiants à corriger : ${bad.join(', ')}`);
  let n = 0;
  for (const g of GROUPS) {
    for (const a of g.items) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 200 200">${a.svg ? a.svg() : bg(...BG[a.tone]) + a.draw()}</svg>`;
      await sharp(Buffer.from(svg), { density: 192 }).resize(256, 256).png(a.svg ? { compressionLevel: 9 } : { compressionLevel: 9, palette: true, quality: 92 }).toFile(path.join(OUT, `${a.id}.png`));
      n++;
    }
  }
  fs.writeFileSync(LIST, JSON.stringify(GROUPS.map((g) => ({ key: g.key, label: g.label, items: g.items.map((a) => ({ id: a.id, name: a.name })) })), null, 1) + '\n');
  // Planche contact pour relire le résultat (argument : fichier de sortie)
  if (process.argv[2]) {
    const files = GROUPS.flatMap((g) => g.items.map((a) => path.join(OUT, `${a.id}.png`)));
    const cols = 10; const size = 128;
    const parts = await Promise.all(files.map(async (f, i) => ({ input: await sharp(f).resize(size, size).png().toBuffer(), left: (i % cols) * (size + 6), top: Math.floor(i / cols) * (size + 6) })));
    await sharp({ create: { width: cols * (size + 6), height: Math.ceil(files.length / cols) * (size + 6), channels: 3, background: '#ffffff' } }).composite(parts).png().toFile(process.argv[2]);
  }
  console.log(n, 'avatars');
})();
