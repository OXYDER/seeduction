/**
 * Émoticônes tapées en texte (« ;) », « :D », « <3 »…) changées en vrais émojis partout où un membre écrit : pendant la frappe (un seul écouteur pour
 * tout le site) et à l'affichage des messages écrits avant. Une émoticône doit être seule, entre des espaces ou au bord du texte : une adresse, une heure
 * (1:30) ou un « http:/ » ne sont jamais touchés. « 8) » et « B) » sont laissés tels quels (listes numérotées), comme le texte collé et les blocs de code.
 */
// Le standard occidental (américain), d'après https://en.wikipedia.org/wiki/List_of_emoticons, plus quelques usages courants (^^, (y), kaomoji simples).
// Volontairement absentes : celles qui veulent souvent dire autre chose sur ce site : « 8) » « B) » « *) » « %) » (listes, pourcentages), « D: » « C: » (disques),
// « XP » « DX » « 8D » « s2 » « x3 » « =3 » « qq » (Windows XP, DirectX, saison 2, « ×3 », « quelques »), « 8-0 » « 0:3 » « =0 » (pointages) ; et les dessins sexuels.
const GROUPS: [string, string][] = [
  ['🙂', ':) :-) =) :] :-] =] :} :-} :> :-> :^) :o)'],
  ['😄', ':)) :-))'],
  ['😃', ':D :-D =D'],
  ['😁', 'B^D'],
  ['😆', 'xD XD Xd x-D X-D x) X) x-) X-)'],
  ['😅', "':) ':-) '=) ':D ':-D '=D ^^' ^_^'"],
  ['😂', ":'D :'-D"],
  ['🥲', `:') :'-) :"D`],
  ['😉', ';) ;-) ;] ;-] ;^) ;> ;D ;-D *-) :-, ;3'],
  ['😊', '^^ ^_^ ^-^ n_n N_n'],
  ['😇', 'O:) O:-) 0:) 0:-) O=) O:3 O:-3 0:-3 O;-) 0;-) 0;^)'],
  ['😈', '>:) >:-) >;) >;-) >=) }:) }:-) 3:) 3:-) >;3'],
  ['😼', '>:3'],
  ['😺', ':3 :-3'],
  ['😎', '8-) B-) 8-D B-D |;-)'],
  ['😛', ':P :-P :p :-p =P =p :Þ :-Þ :þ :-þ :b :-b >:b'],
  ['😜', ';P ;p ;-P ;-p >:P'],
  ['😝', 'xP X-P x-p X-p'],
  ['😘', ':* :-* =* :^*'],
  ['😮', ':O :o :-O :-o :0 :-0 =O =o'],
  ['😳', 'O_O o_o O-O o-o O_o o_O o.O O.o :$ =$ ://) ://3'],
  ['😐', ':| :-|'],
  ['😑', '-_- -__- -___- =_= -.-'],
  ['😕', String.raw`:/ :-/ :\ :-\ =/ =\ >:/ >:\ :L =L :S :s :-S :-s`],
  ['🤨', "':-| ':-l"],
  ['😬', ':E'],
  ['😏', ':-J'],
  ['🙁', ':( :-( =( :[ :-[ =[ :c :-c :C :< :-< :{'],
  ['😢', ":'( :'-( ='( :=( ;( ;-( T_T T-T T.T ;_; ;-;"],
  ['😭', ':(( :-(('],
  ['😔', 'v.v ._. ._.; .__.'],
  ['😠', '>:( >:-( >:[ >:O :@ :-@ :-||'],
  ['😨', "D:< D-':"],
  ['😣', '>_< >.<'],
  ['👀', '<_< >_> <.< >.>'],
  ['😵', 'x_x X_X X_x x_X +_+ %-)'],
  ['🥴', '#-)'],
  ['🤒', ':-###.. :###..'],
  ['🤩', '*_* *-*'],
  ['🤑', '$_$'],
  ['🤐', ':x :X :-x :-X =x =X :# :-# =# :& :-&'],
  ['😌', 'u_u U_u'],
  ['😴', '|-)'],
  ['🥱', '|-O |-o'],
  ['☠️', '8-X 8=X'],
  ['🤓', '<:-|'],
  ['🎅', '*<|:-)'],
  ['🌹', "@};- @}->-- @}-;-'--- @>-->--"],
  ['🐟', '><> <>< <*)))-{ ><(((*>'],
  ['🐔', '~:>'],
  ['🦀', 'V.v.V'],
  ['🦈', '(^^^)'],
  ['🩹', '(::[]::)'],
  ['🙌', String.raw`\o/ \O/ \0/ *\o/* *\O/* *\0/*`],
  ['👋', String.raw`o/ O/ \o`],
  ['🫡', 'o7'],
  ['🙏', String.raw`^5 o/\o`],
  ['❤️', '<3'],
  ['💔', String.raw`</3 <\3`],
  ['👍', '(y) (Y)'],
  ['👎', '(n) (N)'],
];
export const EMOTICONS = new Map(GROUPS.flatMap(([emoji, tokens]) => tokens.split(' ').map((token) => [token, emoji] as const)));

/** « ’ » : l'apostrophe posée par la correction automatique pendant la frappe. */
const emojiOf = (token: string): string | undefined => EMOTICONS.get(token.replace(/’/g, "'"));

/** Toutes les émoticônes isolées d'un texte, pour l'affichage (le texte peut être déjà échappé pour le HTML : « &lt;3 », « :&#39;( »). */
export function emojify(text: string): string {
  return text.replace(/(^|\s)(\S{2,16})(?=\s|$)/g, (all, before: string, token: string) => {
    const emoji = emojiOf(token.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    return emoji ? before + emoji : all;
  });
}

/** L'émoticône qui vient d'être tapée juste avant le curseur ; `spaced` : suivie de l'espace ou du retour à la ligne qui la termine. */
function typed(before: string, spaced: boolean): { start: number; length: number; emoji: string } | null {
  const m = before.match(spaced ? /(^|\s)(\S{2,12})(\s)$/ : /(^|\s)(\S{2,12})()$/);
  const emoji = m && emojiOf(m[2]);
  if (!m || !emoji) return null;
  return { start: before.length - m[3].length - m[2].length, length: m[2].length, emoji };
}

/** Champ où un membre écrit : zone de texte, champ « texte » (jamais mot de passe, courriel, adresse, recherche…) ou éditeur. */
function writable(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement) || el.closest('[data-no-emoji], code, pre')) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLInputElement) return el.type === 'text' && !el.readOnly && !/username|password|email|url|one-time/.test(el.autocomplete);
  return el.isContentEditable;
}

/** Remplace l'émoticône située avant le curseur ; true si le champ a changé. */
function convert(el: HTMLElement, spaced: boolean): boolean {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const caret = el.selectionStart;
    if (caret == null || caret !== el.selectionEnd) return false;
    const hit = typed(el.value.slice(0, caret), spaced);
    if (!hit) return false;
    // Par la propriété d'origine : React voit la différence et met son état à jour.
    const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
    set?.call(el, el.value.slice(0, hit.start) + hit.emoji + el.value.slice(hit.start + hit.length));
    if (document.activeElement === el) { const at = caret - hit.length + hit.emoji.length; el.setSelectionRange(at, at); }
    return true;
  }
  const sel = window.getSelection();
  const node = sel?.anchorNode;
  if (!sel?.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE || !el.contains(node) || node.parentElement?.closest('code, pre, a')) return false;
  const offset = sel.anchorOffset;
  const hit = typed((node as Text).data.slice(0, offset), spaced);
  if (!hit) return false;
  (node as Text).replaceData(hit.start, hit.length, hit.emoji);
  sel.collapse(node, offset - hit.length + hit.emoji.length);
  return true;
}

/** Une seule fois au démarrage du site : couvre le chat, les messages, le forum, les commentaires et tout autre champ, présent ou à venir. */
export function installEmoticons(): void {
  // Espace ou retour à la ligne tapé après l'émoticône. (Capture sur le document : avant que React lise la valeur.)
  document.addEventListener('input', (e) => {
    const { inputType, isComposing } = e as InputEvent;
    if (!inputType?.startsWith('insert') || inputType === 'insertFromPaste' || inputType === 'insertFromDrop' || isComposing || !writable(e.target)) return;
    convert(e.target, true);
  }, true);
  // Émoticône en fin de message, envoyée sans espace : par Entrée, par un bouton, ou en quittant le champ.
  const finish = (el: EventTarget | null) => {
    if (writable(el) && convert(el, false)) el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) finish(e.target); }, true);
  document.addEventListener('pointerdown', (e) => { if ((e.target as Element | null)?.closest?.('button, [type="submit"]')) finish(document.activeElement); }, true);
  document.addEventListener('focusout', (e) => finish(e.target), true);
}
