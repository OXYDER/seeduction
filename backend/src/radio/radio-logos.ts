/**
 * Les images et les sites officiels des stations du Québec que la base communautaire laisse vides. L'image reste chez son hébergeur
 * (Wikimedia, le site de la station) : le serveur ne la télécharge pas. Une case déjà remplie, ou corrigée par l'équipe, est laissée.
 * Relevé du 13 décembre 2026.
 */
import { callSignInUrl } from './radio-local';

/** Par indicatif, sans le « -FM » : [image, site]. */
export const LOGOS: Record<string, [string, string]> = {
  'CFDA': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/d/df/Logo_de_VIVA_101%2C9.png/330px-Logo_de_VIVA_101%2C9.png', 'https://viva1019.com/'],
  'CFEI': ['https://assets.mesregions.ca/sites/33/2024/12/viva-o.png', 'https://o1065.ca/'],
  'CFEL': ['https://upload.wikimedia.org/wikipedia/commons/5/57/Logo-BLVD-2019.png', 'https://www.blvd.fm/'],
  'CFGE': ['https://thumb.wikimedia.org/wikipedia/en/thumb/9/99/Logo_rythme_estrie_color_default.svg/330px-Logo_rythme_estrie_color_default.svg.png', 'https://estrie.rythmefm.com/'],
  'CFGL': ['https://thumb.wikimedia.org/wikipedia/en/thumb/1/19/Rythme_105.7_logo_2022.svg/330px-Rythme_105.7_logo_2022.svg.png', 'http://montreal.rythmefm.com'],
  'CFGT': ['https://thumb.wikimedia.org/wikipedia/en/thumb/5/54/Planete1045.jpg/330px-Planete1045.jpg', 'http://alma.planeteradio.ca'],
  'CFIM': ['https://cfim.ca/wp-content/uploads/2019/04/CFIM-Logo-trans-bien-site-internet-2019-2.png', 'https://cfim.ca/'],
  'CFIX': ['https://thumb.wikimedia.org/wikipedia/en/thumb/e/e4/Logo-rougefm-saguenay.svg/330px-Logo-rougefm-saguenay.svg.png', 'https://www.rougefm.ca/saguenay/'],
  'CFJO': ['https://upload.wikimedia.org/wikipedia/en/9/93/O973b.JPG', 'https://o973.ca'],
  'CFLM': ['https://thumb.wikimedia.org/wikipedia/fr/thumb/c/c3/O_97.1_logo.png/330px-O_97.1_logo.png', 'https://o971.ca/'],
  'CFLO': ['https://upload.wikimedia.org/wikipedia/en/7/79/CFLO_104.7-101.9_logo.png', ''],
  'CFMV': ['https://upload.wikimedia.org/wikipedia/en/8/80/CFMV_96%2C3bleufm_logo.png', 'https://chandler.bleufm.ca/'],
  'CFNJ': ['https://thumb.wikimedia.org/wikipedia/en/thumb/9/93/CFNJ_99%2C1-88%2C9_logo.jpg/330px-CFNJ_99%2C1-88%2C9_logo.jpg', 'https://cfnj.net/'],
  'CFOM': ['https://thumb.wikimedia.org/wikipedia/en/thumb/3/35/Logo_rythme_quebec_color_default.svg/330px-Logo_rythme_quebec_color_default.svg.png', 'https://quebec.rythmefm.com'],
  'CFQR': ['https://mmo.aiircdn.com/1755/672799daf031b.jpg', 'https://www.cfqr600.com/'],
  'CFTX': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/0/06/BPM_SPORTS_logo.svg/330px-BPM_SPORTS_logo.svg.png', 'https://arsenalsports.ca/fr'],
  'CFVD': ['https://assets.mesregions.ca/sites/30/2024/12/viva-o-1.png', 'https://o955.ca'],
  'CFVM': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b7/CFVM-FM_Viva_99%2C9_%282025%29.webp/330px-CFVM-FM_Viva_99%2C9_%282025%29.webp', 'https://viva999.ca/'],
  'CFXM': ['https://upload.wikimedia.org/wikipedia/en/0/0a/CFXM_M105_logo.png', 'https://m105.ca/'],
  'CFYX': ['https://upload.wikimedia.org/wikipedia/en/d/d9/CFYX-FM_logo.PNG', 'https://www.cfyxrimouski.com/'],
  'CFZZ': ['https://assets.mesregions.ca/sites/34/2024/12/viva-o.png', 'https://o1041.ca/'],
  'CHCT': ['https://assets.mesregions.ca/sites/22/2026/08/1053_beauce-1-1.png', 'https://hitcountry1053.com/'],
  'CHEQ': ['https://upload.wikimedia.org/wikipedia/en/a/a4/CHEQ-FM_O_101%2C5.png', 'https://o1015.ca/'],
  'CHEY': ['https://upload.wikimedia.org/wikipedia/commons/1/1d/Logo_94_7_rouge.png', 'https://www.rougefm.ca/mauricie/'],
  'CHGO': ['https://assets.mesregions.ca/sites/26/2024/12/viva-o.png', 'https://oabitibi.ca/'],
  'CHIK': ['https://upload.wikimedia.org/wikipedia/en/4/45/CHIK-FM.png', 'https://www.radioenergie.ca/quebec/'],
  'CHJM': ['https://www.mix997.com/assets/favicons/apple-touch-icon.png', 'https://www.mix997.com/'],
  'CHLC': ['https://upload.wikimedia.org/wikipedia/en/e/e5/CHLC_97%2C1-100%2C5_logo.png', 'https://www.chlc.com/'],
  'CHLX': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a1/CHLX_97.1_Rythme_FM_Logo.svg/330px-CHLX_97.1_Rythme_FM_Logo.svg.png', 'https://rythme971.ca/'],
  'CHMP': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b1/CHMP_logo_98.5_2021_color_default.svg/330px-CHMP_logo_98.5_2021_color_default.svg.png', 'http://www.985fm.ca'],
  'CHNC': ['https://radiochnc.com/wp-content/uploads/2023/08/chnc-logo.png', 'https://radiochnc.com/'],
  'CHOA': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/0/01/CHOA-FM_-_VIVA_96%2C5-103%2C5-103%2C9.png/330px-CHOA-FM_-_VIVA_96%2C5-103%2C5-103%2C9.png', 'https://viva965.com/'],
  'CHOE': ['https://assets.mesregions.ca/sites/11/2024/12/viva-o.png', 'https://o953.ca/'],
  'CHOI': ['https://thumb.wikimedia.org/wikipedia/en/thumb/3/3b/CHOI_98.1_Radio_X_%282021%29.png/330px-CHOI_98.1_Radio_X_%282021%29.png', 'https://radiox.com/'],
  'CHOM': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a7/CHOM_2013.svg/330px-CHOM_2013.svg.png', 'https://www.chom.com/'],
  'CHOW': ['https://radioboreale.com/wp-content/uploads/2024/02/cropped-cropped-FaviconRB1053-1-180x180.png', 'https://radioboreale.com/'],
  'CHOX': ['https://upload.wikimedia.org/wikipedia/en/3/3a/CHOX-FM_logo.png', 'https://www.chox97.com/'],
  'CHRD': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d8/CHRD-FM_-_VIVA_105.3.png/330px-CHRD-FM_-_VIVA_105.3.png', 'https://vivadrummondville.com/'],
  'CHRL': ['https://upload.wikimedia.org/wikipedia/en/2/29/CHRL-FM.png', 'http://www.roberval.planeteradio.ca'],
  'CHRM': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/d/dc/CHRM-FM_-_VIVA_105%2C3.png/330px-CHRM-FM_-_VIVA_105%2C3.png', 'https://viva1053.com/'],
  'CHRN': ['https://radiohumsafar.com/wp-content/uploads/2020/03/cropped-icon-180x180.png', 'https://radiohumsafar.com/'],
  'CHVD': ['https://upload.wikimedia.org/wikipedia/en/1/19/CHVD-FM.png', ''],
  'CHXX': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/0/06/BPM_SPORTS_logo.svg/330px-BPM_SPORTS_logo.svg.png', 'https://arsenalsports.ca/fr'],
  'CHYZ': ['https://chyz.ca/wp-content/themes/chyz/assets/img/favicon/apple-touch-icon.png', 'https://chyz.ca/'],
  'CIBM': ['https://upload.wikimedia.org/wikipedia/en/1/18/CIBM_FM107_logo.gif', 'https://www.cibm107.com/'],
  'CIEL': ['https://upload.wikimedia.org/wikipedia/en/e/eb/CIEL_FM103_logo.png', 'https://www.ciel103.com/'],
  'CIGB': ['https://thumb.wikimedia.org/wikipedia/en/thumb/6/6f/CIGB-FM.png/330px-CIGB-FM.png', 'https://www.radioenergie.ca/'],
  'CIHO': ['https://upload.wikimedia.org/wikipedia/en/6/69/CIHO_FMCharlevoix96.3_logo.png', 'https://cihofm.com/'],
  'CIKI': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ac/CIKI-FM_-_O_98%2C7.png/330px-CIKI-FM_-_O_98%2C7.png', 'https://o987.ca/'],
  'CILM': ['https://thumb.wikimedia.org/wikipedia/en/thumb/8/86/Logo_rythme_saguenay_color_default.svg/330px-Logo_rythme_saguenay_color_default.svg.png', 'https://saguenay.rythmefm.com/'],
  'CIME': ['https://upload.wikimedia.org/wikipedia/en/b/ba/CIME-FM.png', 'https://laurentides.cime.fm'],
  'CIMF': ['https://thumb.wikimedia.org/wikipedia/en/thumb/b/b0/Logo-rougefm-gatineau.svg/330px-Logo-rougefm-gatineau.svg.png', 'https://www.rougefm.ca/gatineau-ottawa/'],
  'CIMO': ['https://thumb.wikimedia.org/wikipedia/en/thumb/2/2f/CIMO-FM.png/330px-CIMO-FM.png', 'https://www.radioenergie.ca/estrie/'],
  'CIPC': ['https://assets.mesregions.ca/sites/14/2024/12/viva-o.png', 'https://o991.ca/'],
  'CISM': ['https://upload.wikimedia.org/wikipedia/en/9/93/CISM-FM_logo.PNG', 'https://cism893.ca/'],
  'CITE': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/0/0c/Logo-rougefm-montreal.svg/330px-Logo-rougefm-montreal.svg.png', 'https://www.rougefm.ca/montreal/'],
  'CITE-1': ['https://thumb.wikimedia.org/wikipedia/en/thumb/7/77/Logo-rougefm-estrie.svg/330px-Logo-rougefm-estrie.svg.png', 'https://www.rougefm.ca/estrie/'],
  'CITF': ['https://thumb.wikimedia.org/wikipedia/en/thumb/c/c6/Logo-rougefm-quebec.svg/330px-Logo-rougefm-quebec.svg.png', 'https://www.rougefm.ca/quebec/'],
  'CJAB': ['https://thumb.wikimedia.org/wikipedia/en/thumb/4/4e/CJAB-FM.png/330px-CJAB-FM.png', 'https://www.radioenergie.ca/saguenay/'],
  'CJAD': ['https://upload.wikimedia.org/wikipedia/en/c/c8/CJAD_Logo_2011.png', 'https://www.cjad800.com'],
  'CJAN': ['https://upload.wikimedia.org/wikipedia/en/8/88/CJAN_99.3FM_logo.png', 'https://ouiradio993.com/'],
  'CJDM': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/d/dc/CJDM-FM_-_O_92%2C1.png/330px-CJDM-FM_-_O_92%2C1.png', 'https://o921.ca/'],
  'CJEB': ['https://thumb.wikimedia.org/wikipedia/en/thumb/6/6c/Logo_rythme_mauricie_color_default.svg/330px-Logo_rythme_mauricie_color_default.svg.png', 'https://mauricie.rythmefm.com/'],
  'CJEC': ['https://upload.wikimedia.org/wikipedia/en/c/ce/CJEC_2012.png', 'https://www.wknd.fm/'],
  'CJFM': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e4/95_9_Virgin_Radio_Logo.svg/330px-95_9_Virgin_Radio_Logo.svg.png', 'https://www.virginradio.ca/montreal/'],
  'CJIT': ['https://assets.mesregions.ca/sites/21/2024/12/hit-fav.png', 'https://hitcountry1067.com/'],
  'CJLA': ['https://upload.wikimedia.org/wikipedia/en/b/ba/CIME-FM.png', 'https://lachutehawkesbury.cime.fm/'],
  'CJLM': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/3/36/O_103%2C5_logo.png/330px-O_103%2C5_logo.png', 'https://o1035.ca/'],
  'CJLO': ['https://upload.wikimedia.org/wikipedia/en/b/bf/CJLO-AM.png', 'https://www.cjlo.com/'],
  'CJMC': ['https://upload.wikimedia.org/wikipedia/en/c/ce/CJMC_100%2C3bleufm_logo.png', 'https://steanne.bleufm.ca/'],
  'CJMF': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/b/bb/CJMF_logo_fm93_2024_color_default.svg/330px-CJMF_logo_fm93_2024_color_default.svg.png', 'http://www.fm93.com/'],
  'CJMM': ['https://upload.wikimedia.org/wikipedia/en/c/cf/Cjmm.gif', 'https://www.radioenergie.ca/rouyn/'],
  'CJMV': ['https://upload.wikimedia.org/wikipedia/fr/b/b6/%C3%89nergie_102.7_logo.png', 'https://www.radioenergie.ca/val-d-or/'],
  'CJOI': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1d/CJOI-FM_-_VIVA_102%2C9.png/330px-CJOI-FM_-_VIVA_102%2C9.png', 'https://viva1029.com/'],
  'CJPX': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c3/99.5_MTL_logo.png/330px-99.5_MTL_logo.png', 'https://995.fm/'],
  'CJSO': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c4/CJSO_101.7_FM_logo.png/330px-CJSO_101.7_FM_logo.png', 'https://www.cjso.ca/'],
  'CJSQ': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8b/92.7_Hit_Country_Qu%C3%A9bec_logo.png/330px-92.7_Hit_Country_Qu%C3%A9bec_logo.png', 'https://hitcountry927.com/'],
  'CKAC': ['https://upload.wikimedia.org/wikipedia/en/2/26/Radio-circulation-730am.png', 'https://www.radiocirculation.net/'],
  'CKAJ': ['https://ckaj.org/wp-content/uploads/2021/09/cropped-ckaj_new_black-1-180x180.png', 'https://ckaj.org/'],
  'CKBE': ['https://upload.wikimedia.org/wikipedia/en/3/3a/CKBE925TheBeat.png', 'http://www.thebeat925.ca'],
  'CKCN': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5d/CKCN-FM_-_VIVA_94%2C1.png/330px-CKCN-FM_-_VIVA_94%2C1.png', 'https://viva941.com/'],
  'CKGM': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d7/TSN_690_Montr%C3%A9al.svg/330px-TSN_690_Montr%C3%A9al.svg.png', 'https://www.iheartradio.ca/tsn/tsn-montreal'],
  'CKGS': ['https://assets.mesregions.ca/sites/23/2024/12/hit-fav.png', 'https://hitcountry1055.com/'],
  'CKKI': ['https://upload.wikimedia.org/wikipedia/commons/5/52/KIC_logo.png', 'https://899kic.com/'],
  'CKLD': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/7/73/CKLD-FM_-_VIVA_105%2C5.png/330px-CKLD-FM_-_VIVA_105%2C5.png', 'https://viva1055.com/'],
  'CKLX': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/0/06/BPM_SPORTS_logo.svg/330px-BPM_SPORTS_logo.svg.png', 'https://arsenalsports.ca/fr'],
  'CKMF': ['https://upload.wikimedia.org/wikipedia/fr/d/d6/%C3%89nergie_94.3_logo.png', 'https://www.radioenergie.ca/montreal/'],
  'CKOB': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/2/29/CKOB-FM_logo_106.9_Mauricie_2021_color_default.svg/330px-CKOB-FM_logo_106.9_Mauricie_2021_color_default.svg.png', 'https://www.fm1069.ca/'],
  'CKOD': ['https://static.wixstatic.com/media/133595_2dc8fbd5cc8e43cc84db6e8bd3b1fcb1~mv2.png/v1/fill/w_330,h_290,al_c,q_85/logo.png', 'https://www.max103.com'],
  'CKOF': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/3/30/CKOF-FM_logo_1047_Outaouais_2021_color_default.svg/330px-CKOF-FM_logo_1047_Outaouais_2021_color_default.svg.png', 'http://www.fm1047.ca/'],
  'CKOI': ['https://thumb.wikimedia.org/wikipedia/en/thumb/b/b4/Ckoi_96.9fm_default_color_logo.svg/330px-Ckoi_96.9fm_default_color_logo.svg.png', 'https://www.ckoi.com/'],
  'CKOY': ['https://thumb.wikimedia.org/wikipedia/commons/thumb/5/54/CKOY-FM_logo_1077_Estrie_2021_color_default.svg/330px-CKOY-FM_logo_1077_Estrie_2021_color_default.svg.png', 'https://www.fm1077.ca/'],
  'CKRB': ['https://www.coolfm.biz/assets/favicons/apple-touch-icon.png', 'https://www.coolfm.biz/'],
  'CKTF': ['https://upload.wikimedia.org/wikipedia/fr/e/e8/%C3%89nergie_104.1_logo.png', 'https://www.radioenergie.ca/'],
  'CKVM': ['https://thumb.wikimedia.org/wikipedia/en/thumb/3/37/CKVM_FM93%2C1_logo.png/330px-CKVM_FM93%2C1_logo.png', 'https://www.ckvmfm.com/'],
  'CKXO': ['https://upload.wikimedia.org/wikipedia/en/0/09/CKXO-FM.png', 'http://www.chibougamau.planeteradio.ca'],
  'CKYK': ['https://thumb.wikimedia.org/wikipedia/en/thumb/6/6c/Logo_95%2C7_KYK.svg/330px-Logo_95%2C7_KYK.svg.png', 'http://www.957kyk.com/'],
  'CKYQ': ['https://assets.mesregions.ca/sites/24/2024/12/hit-fav.png', 'https://hitcountry957.com/'],
};

/** Les radios sans indicatif, reconnues à leur site. */
export const SITE_LOGOS: Record<string, string> = {
  'labgateradio.com': 'https://labgateradio.com/wp-content/uploads/2020/07/cropped-FullColor_IconOnly_1280x1024_72dpi-180x180.jpg',
  'lafaceb.live': 'https://lafaceb.live/apple-icon-180x180.png',
  'quebec-country.com': 'https://quebec-country.com/wp-content/uploads/2024/08/RQC-logo-site-300x300.jpg',
  'radio-shalom.ca': 'https://radio-shalom.ca/wp-content/uploads/cropped-logo.jpg',
  'cbc.ca': 'https://www.cbc.ca/listen/static/icons/asset-cbc-listen-icon-apple-touch-60@3x-beta.png',
  'vuesetvoix.com': 'https://www.vuesetvoix.com/wp-content/themes/vues-voix/library/img/logo.png',
  'rbwrm.xyz': 'https://rsmassets.radiositemaker.com/412/branding/1efb7a8178a94783b5b169c6b0e1fd3d.png',
};

const keyOf = (call: string): string => call.toUpperCase().replace(/-(FM|AM)(?=$|-)/, '');

interface Looked { countryCode?: string | null; callSign?: string | null; name?: string | null; url?: string | null; logo?: string | null; homepage?: string | null }

const hostOf = (url: string): string => { try { return new URL(url).host.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

/** Ce qui manque à une station canadienne et qu'on sait : { } quand il n'y a rien à ajouter. */
export function missingLooks(s: Looked): { logo?: string; homepage?: string } {
  if (s.countryCode !== 'CA' || (s.logo && s.homepage)) return {};
  const call = s.callSign || callSignInUrl(s.url ?? '') || /\bC[BFHIJK][A-Z]{2}(?:-FM(?:-\d)?)?\b/.exec(s.name ?? '')?.[0];
  const [logo, homepage] = (call ? LOGOS[keyOf(call)] : undefined) ?? ['', ''];
  const found = logo || SITE_LOGOS[hostOf(s.homepage ?? '')] || '';
  return { ...(!s.logo && found ? { logo: found } : {}), ...(!s.homepage && homepage ? { homepage } : {}) };
}
