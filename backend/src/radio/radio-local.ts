/**
 * Les stations commerciales du Québec, avec le flux du diffuseur : la base communautaire en a très peu. Elles sont ajoutées une seule
 * fois, comme des stations saisies à la main (l'équipe peut les corriger, les cacher ou les effacer, et les mises à jour ne les touchent
 * pas), sauf celles que le répertoire a déjà. Chaque flux a donné du son lors de la vérification du 13 décembre 2026.
 */

export interface LocalStation { callSign: string; name: string; frequency: number; band: 'fm' | 'am'; city: string; url: string; genres: string[] }

const stw = (mount: string): string => `https://playerservices.streamtheworld.com/api/livestream-redirect/${mount}.aac`;
const radiostats = (port: number, server = ''): string => `https://stream${server}.statsradio.com:${port}/stream`;
const leclerc = (call: string): string => `https://stream-${call}-rr01.leclerccom.com/${call}.mp3`;

const s = (callSign: string, name: string, frequency: number, city: string, url: string, genres: string[] = ['Pop']): LocalStation =>
  ({ callSign, name, frequency, band: frequency > 200 ? 'am' : 'fm', city, url, genres });

const ROCK = ['Pop', 'Rock'], TALK = ['Parlé', 'Nouvelles'], COUNTRY = ['Country'], OLDIES = ['Rétro'], SPORTS = ['Sports'];

export const LOCAL_STATIONS: LocalStation[] = [
  // Montréal
  s('CKMF-FM', 'Énergie 94,3 Montréal', 94.3, 'Montréal', stw('CKMFFMAAC'), ROCK),
  s('CITE-FM', 'Rouge FM 107,3 Montréal', 107.3, 'Montréal', stw('CITEFMAAC')),
  s('CFGL-FM', 'Rythme 105,7 Montréal', 105.7, 'Montréal', stw('CFGLFMAAC')),
  s('CKOI-FM', 'CKOI 96,9 Montréal', 96.9, 'Montréal', stw('CKOIFMAAC')),
  s('CHMP-FM', '98,5 Montréal', 98.5, 'Montréal', stw('CHMPFMAAC'), TALK),
  s('CHOM-FM', 'CHOM 97,7 Montréal', 97.7, 'Montréal', stw('CHOMFMAAC'), ['Rock']),
  s('CJFM-FM', 'Virgin Radio 95,9 Montréal', 95.9, 'Montréal', stw('CJFMFMAAC')),
  s('CKBE-FM', 'The Beat 92,5 Montréal', 92.5, 'Montréal', stw('CKBEFMAAC')),
  s('CJPX-FM', 'QUB Radio 99,5 Montréal', 99.5, 'Montréal', leclerc('cjpx'), TALK),
  s('CKLX-FM', 'BPM Sports 91,9 Montréal', 91.9, 'Montréal', stw('CKLXFMAAC'), SPORTS),
  s('CJAD', 'CJAD 800 Montréal', 800, 'Montréal', stw('CJADAMAAC'), TALK),
  s('CKGM', 'TSN 690 Montréal', 690, 'Montréal', stw('CKGMAMAAC'), SPORTS),
  s('CKAC', 'Radio Circulation 730 Montréal', 730, 'Montréal', stw('CKACAMAAC'), ['Nouvelles']),
  s('CFQR', 'CFQR 600 Montréal', 600, 'Montréal', 'https://stream.aiir.com/0y9ueu7fvszuv', TALK),
  s('CKKI-FM', 'KIC Country 89,9 Kahnawake', 89.9, 'Châteauguay', 'http://andromeda.shoutca.st:8221/stream', COUNTRY),
  // Montérégie, Laurentides, Lanaudière
  s('CFEI-FM', 'O 106,5 Saint-Hyacinthe', 106.5, 'Saint-Hyacinthe', stw('CFEIFMAAC'), OLDIES),
  s('CFZZ-FM', 'O 104,1 Saint-Jean-sur-Richelieu', 104.1, 'Saint-Jean-sur-Richelieu', stw('CFZZFMAAC'), OLDIES),
  s('CJSO-FM', 'CJSO 101,7 Sorel-Tracy', 101.7, 'Sorel-Tracy', radiostats(8032)),
  s('CKOD-FM', 'Max 103,1 Valleyfield', 103.1, 'Salaberry-de-Valleyfield', 'https://torres-media.streamb.live/SB00190'),
  s('CFXM-FM', 'M105 104,9 Granby', 104.9, 'Granby', stw('CFXMFMAAC')),
  s('CIME-FM', 'CIME 103,9 Laurentides', 103.9, 'Saint-Jérôme', stw('CIMEFMAAC')),
  s('CJLA-FM', 'CIME 104,9 Lachute', 104.9, 'Lachute', stw('CJLAFMAAC')),
  s('CFLO-FM', 'CFLO 104,7 Mont-Laurier', 104.7, 'Mont-Laurier', radiostats(8088)),
  s('CJLM-FM', 'O 103,5 Joliette', 103.5, 'Joliette', stw('CJLM_FMAAC')),
  s('CFNJ-FM', 'CFNJ 99,1 Saint-Gabriel', 99.1, 'Saint-Gabriel-de-Brandon', radiostats(8104)),
  // Québec et environs
  s('CHIK-FM', 'Énergie 98,9 Québec', 98.9, 'Québec', stw('CHIKFMAAC'), ROCK),
  s('CITF-FM', 'Rouge FM 107,5 Québec', 107.5, 'Québec', stw('CITFFMAAC')),
  s('CFOM-FM', 'Rythme 102,9 Québec', 102.9, 'Lévis', stw('CFOMFMAAC')),
  s('CJMF-FM', 'FM93 93,3 Québec', 93.3, 'Québec', stw('CJMFFMAAC'), TALK),
  s('CHOI-FM', 'Radio X 98,1 Québec', 98.1, 'Québec', 'https://lb0-stream.radiox981.ca/choi.aac', ['Parlé', 'Rock']),
  s('CJEC-FM', 'WKND 91,9 Québec', 91.9, 'Québec', leclerc('cjec')),
  s('CFEL-FM', 'BLVD 102,1 Québec', 102.1, 'Lévis', leclerc('cfel'), ROCK),
  s('CJSQ-FM', 'Hit Country 92,7 Québec', 92.7, 'Québec', stw('CJSQFMAAC'), COUNTRY),
  s('CHXX-FM', 'BPM Sports 100,9 Québec', 100.9, 'Québec', stw('CHXXFMAAC'), SPORTS),
  // Outaouais
  s('CKTF-FM', 'Énergie 104,1 Outaouais', 104.1, 'Gatineau', stw('CKTFFMAAC'), ROCK),
  s('CIMF-FM', 'Rouge FM 94,9 Outaouais', 94.9, 'Gatineau', stw('CIMFFMAAC')),
  s('CKOF-FM', '104,7 Outaouais', 104.7, 'Gatineau', stw('CKOFFMAAC'), TALK),
  s('CFTX-FM', 'BPM Sports 96,5 Gatineau', 96.5, 'Gatineau', stw('CFTXFMAAC'), SPORTS),
  s('CHLX-FM', 'Rythme 97,1 Gatineau', 97.1, 'Gatineau', 'https://stream.rythme971.ca/chlx.aac'),
  // Estrie
  s('CIMO-FM', 'Énergie 106,1 Estrie', 106.1, 'Sherbrooke', stw('CIMOFMAAC'), ROCK),
  s('CITE-FM-1', 'Rouge FM 102,7 Estrie', 102.7, 'Sherbrooke', stw('CITE1FMAAC')),
  s('CFGE-FM', 'Rythme 93,7 Estrie', 93.7, 'Sherbrooke', stw('CFGEFMAAC')),
  s('CKOY-FM', '107,7 Estrie', 107.7, 'Sherbrooke', stw('CKOYFMAAC'), TALK),
  s('CJAN-FM', 'Oui Radio 99,3 Val-des-Sources', 99.3, 'Asbestos', radiostats(8018, '2')),
  s('CJIT-FM', 'Hit Country 106,7 Lac-Mégantic', 106.7, 'Lac-Mégantic', stw('CJIT_FMAAC'), COUNTRY),
  // Mauricie et Centre-du-Québec
  s('CIGB-FM', 'Énergie 102,3 Mauricie', 102.3, 'Trois-Rivières', stw('CIGBFMAAC'), ROCK),
  s('CHEY-FM', 'Rouge FM 94,7 Mauricie', 94.7, 'Trois-Rivières', stw('CHEYFMAAC')),
  s('CJEB-FM', 'Rythme 100,1 Mauricie', 100.1, 'Trois-Rivières', stw('CJEBFMAAC')),
  s('CKOB-FM', '106,9 Mauricie', 106.9, 'Trois-Rivières', stw('CKOBFMAAC'), TALK),
  s('CFLM-FM', 'O 97,1 La Tuque', 97.1, 'La Tuque', stw('CFLM_FMAAC')),
  s('CJDM-FM', 'O 92,1 Drummondville', 92.1, 'Drummondville', stw('CJDMFMAAC'), ROCK),
  s('CHRD-FM', 'Viva 105,3 Drummondville', 105.3, 'Drummondville', stw('CHRDFMAAC')),
  s('CFJO-FM', 'O 97,3 Victoriaville', 97.3, 'Victoriaville', stw('CFJO_FMAAC')),
  s('CFDA-FM', 'Viva 101,9 Victoriaville', 101.9, 'Victoriaville', stw('CFDA_FMAAC')),
  s('CKYQ-FM', 'Hit Country 95,7 Plessisville', 95.7, 'Plessisville', stw('CKYQ_FMAAC'), COUNTRY),
  s('CKLD-FM', 'Viva 105,5 Thetford Mines', 105.5, 'Thetford Mines', stw('CKLD_FMAAC')),
  // Beauce et Chaudière-Appalaches
  s('CHJM-FM', 'Mix 99,7 Beauce', 99.7, 'Saint-Georges', radiostats(8054)),
  s('CKRB-FM', 'Cool FM 103,5 Beauce', 103.5, 'Saint-Georges', radiostats(8040)),
  s('CHEQ-FM', 'O 101,5 Beauce', 101.5, 'Sainte-Marie', stw('CHEQ_FMAAC')),
  s('CHCT-FM', 'Hit Country 105,3 Beauce', 105.3, 'Sainte-Marie', stw('CHCT_FMAAC'), COUNTRY),
  // Bas-Saint-Laurent et Côte-du-Sud
  s('CIKI-FM', 'O 98,7 Rimouski', 98.7, 'Rimouski', stw('CIKIFMAAC'), ROCK),
  s('CJOI-FM', 'Viva 102,9 Rimouski', 102.9, 'Rimouski', stw('CJOIFMAAC')),
  s('CFVM-FM', 'Viva 99,9 Amqui', 99.9, 'Amqui', stw('CFVMFMAAC')),
  s('CIBM-FM', 'CIBM 107,1 Rivière-du-Loup', 107.1, 'Rivière-du-Loup', radiostats(8050)),
  s('CIEL-FM', 'CIEL 103,7 Rivière-du-Loup', 103.7, 'Rivière-du-Loup', radiostats(8046)),
  s('CHOX-FM', 'CHOX 97,5 La Pocatière', 97.5, 'La Pocatière', radiostats(8052)),
  s('CFVD-FM', 'O 95,5 Témiscouata', 95.5, 'Dégelis', stw('CFVD_FMAAC')),
  s('CHRM-FM', 'Viva 105,3 Matane', 105.3, 'Matane', stw('CHRM_FMAAC')),
  s('CHOE-FM', 'O 95,3 Matane', 95.3, 'Matane', stw('CHOE_FMAAC')),
  // Saguenay–Lac-Saint-Jean
  s('CJAB-FM', 'Énergie 94,5 Saguenay', 94.5, 'Saguenay', stw('CJABFMAAC'), ROCK),
  s('CFIX-FM', 'Rouge FM 96,9 Saguenay', 96.9, 'Saguenay', stw('CFIXFMAAC')),
  s('CILM-FM', 'CILM 98,3 Saguenay', 98.3, 'Saguenay', stw('CILMFMAAC')),
  s('CKGS-FM', 'Hit Country 105,5 Saguenay', 105.5, 'La Baie', stw('CKGS_FMAAC'), COUNTRY),
  s('CKYK-FM', 'KYK 95,7 Alma', 95.7, 'Alma', stw('CKYKFMAAC'), ROCK),
  s('CFGT-FM', 'Planète 104,5 Alma', 104.5, 'Alma', stw('CFGTFMAAC')),
  s('CHRL-FM', 'Planète 99,5 Roberval', 99.5, 'Roberval', stw('CHRLFMAAC')),
  s('CHVD-FM', 'Planète 100,3 Dolbeau-Mistassini', 100.3, 'Dolbeau-Mistassini', stw('CHVDFMAAC')),
  s('CKXO-FM', 'Planète 93,5 Chibougamau', 93.5, 'Chibougamau', stw('CKXOFMAAC')),
  // Abitibi-Témiscamingue
  s('CJMM-FM', 'Énergie 99,1 Rouyn-Noranda', 99.1, 'Rouyn-Noranda', stw('CJMMFMAAC'), ROCK),
  s('CJMV-FM', 'Énergie 102,7 Val-d’Or', 102.7, 'Val-d’Or', stw('CJMVFMAAC'), ROCK),
  s('CHOA-FM', 'Viva 96,5 Abitibi', 96.5, 'Rouyn-Noranda', stw('CHOA_FMAAC')),
  s('CHGO-FM', 'O 104,3 Abitibi', 104.3, 'Val-d’Or', stw('CHGO_FMAAC'), ROCK),
  s('CKVM-FM', 'CKVM 93,1 Ville-Marie', 93.1, 'Ville-Marie', radiostats(8138, '2')),
  // Côte-Nord et Gaspésie
  s('CHLC-FM', 'CHLC 97,1 Baie-Comeau', 97.1, 'Baie-Comeau', radiostats(8120, '2')),
  s('CKCN-FM', 'Viva 94,1 Sept-Îles', 94.1, 'Sept-Îles', stw('CKCN_FMAAC')),
  s('CIPC-FM', 'O 99,1 Port-Cartier', 99.1, 'Port-Cartier', stw('CIPC_FMAAC')),
  s('CHNC-FM', 'CHNC 107,1 New Carlisle', 107.1, 'New Carlisle', radiostats(8098, '2')),
  s('CFMV-FM', 'Bleu FM 96,3 Chandler', 96.3, 'Chandler', radiostats(8136)),
  s('CJMC-FM', 'Bleu FM 100,3 Sainte-Anne-des-Monts', 100.3, 'Sainte-Anne-des-Monts', radiostats(8134)),
];

/** Les noms sous lesquels ces stations ont d'abord été ajoutées : elles sont renommées si l'équipe n'y a pas touché. */
export const OLD_NAMES: Record<string, string> = {
  'CFEI-FM': 'Boom 106,5 Saint-Hyacinthe',
  'CFZZ-FM': 'Boom 104,1 Saint-Jean-sur-Richelieu',
  'CIME-FM': 'Rythme 103,9 Laurentides',
  'CJLA-FM': 'CJLA 104,9 Lachute',
  'CJSQ-FM': 'CJSQ 92,7 Québec',
  'CFTX-FM': 'CFTX 96,5 Gatineau',
  'CHXX-FM': 'CHXX 100,9 Portneuf',
  'CFDA-FM': 'Plaisir 101,9 Victoriaville',
  'CKLD-FM': 'Plaisir 105,5 Thetford Mines',
  'CHRM-FM': 'Plaisir 105,3 Matane',
  'CHRD-FM': 'Rouge FM 105,3 Drummondville',
  'CFVM-FM': 'Rouge FM 99,9 Amqui',
  'CJOI-FM': 'Rouge FM 102,9 Rimouski',
  'CHOA-FM': 'WOW 96,5 Rouyn-Noranda',
  'CKCN-FM': 'CKCN 94,1 Sept-Îles',
  'CJDM-FM': 'Énergie 92,1 Drummondville',
  'CIKI-FM': 'Énergie 98,7 Rimouski',
  'CHEQ-FM': 'CHEQ 101,5 Sainte-Marie',
  'CFLM-FM': 'CFLM 97,1 La Tuque',
  'CHOE-FM': 'CHOE 95,3 Matane',
  'CFVD-FM': 'CFVD 95,5 Dégelis',
  'CIPC-FM': 'CIPC 99,1 Port-Cartier',
  'CHGO-FM': 'CHGO 104,3 Val-d’Or et Amos',
  'CHCT-FM': 'CHCT 105,3 Sainte-Marie',
  'CKGS-FM': 'CKGS 105,5 La Baie',
  'CFGT-FM': 'CFGT 104,5 Alma',
  'CHRL-FM': 'CHRL 99,5 Roberval',
  'CHVD-FM': 'CHVD 100,3 Dolbeau-Mistassini',
  'CKXO-FM': 'CKXO 93,5 Chibougamau',
};

/** L'indicatif que l'adresse du flux laisse voir (« …/CKOIFMAAC.aac », « …/cjec.mp3 ») : utile quand le nom ne le dit pas. */
export function callSignInUrl(url: string): string | null {
  const hit = /streamtheworld\.com(?::\d+)?\/(?:api\/livestream-redirect\/)?(C[BFHIJK][A-Z]{2})_?(FM|AM)(?![A-Z]*\d)/i.exec(url);
  if (hit) return hit[1].toUpperCase() + (hit[2].toUpperCase() === 'FM' ? '-FM' : '');
  const file = /\/(c[fhijk][a-z]{2})\.(?:mp3|aac)(?:\?|$)/i.exec(url);
  return file ? `${file[1].toUpperCase()}-FM` : null;
}
