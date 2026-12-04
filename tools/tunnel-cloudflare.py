#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Fait passer par un tunnel Cloudflare les noms de domaine servis par Nginx Proxy Manager (NPM).

À lancer sur le serveur qui héberge le conteneur NPM. Sans --appliquer, rien n'est modifié : le plan est seulement affiché.

  python3 tools/tunnel-cloudflare.py                                   montre le plan
  python3 tools/tunnel-cloudflare.py --appliquer --seulement NOM       bascule un seul nom (essai)
  python3 tools/tunnel-cloudflare.py --appliquer                       bascule tous les sites
  python3 tools/tunnel-cloudflare.py --appliquer --admin               bascule les pages d'administration (après Cloudflare Access)
  python3 tools/tunnel-cloudflare.py --par-npm DOMAINE                 les noms de ce domaine déjà dans le tunnel :
      les faire passer par NPM au lieu d'aller directement au service (avec --appliquer ; --seulement NOM pour essayer).
      Chaque nom est vérifié ensuite, et remis comme avant s'il ne répond pas comme avant.
  python3 tools/tunnel-cloudflare.py --annuler FICHIER                 remet les noms d'une bascule comme avant

La clé API Cloudflare est demandée au clavier et n'est écrite nulle part. Permissions nécessaires :
  Compte > Cloudflare Tunnel > Modifier ; Zone > DNS > Modifier ; Zone > Zone > Lire.

Le tunnel passe par NPM : les réglages de NPM (mots de passe, règles) restent en place.
Un petit réglage est ajouté à NPM pour qu'il voie toujours la vraie adresse du visiteur : sinon les applications
croiraient la visite locale, et certaines ne demandent pas de mot de passe au réseau local.
"""
import argparse
import getpass
import ipaddress
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = os.environ.get('CF_API_BASE', 'https://api.cloudflare.com/client/v4')

# Pages d'administration : à ne basculer qu'avec --admin, une fois Cloudflare Access en place.
ADMIN_LABELS = {
    'npm', 'nas', 'dsm', 'admin', 'panel', 'router', 'omada', 'portainer', 'nportainer', 'adguard', 'qbittorrent',
    'jackett', 'sonarr', 'radarr', 'lidarr', 'lidarryt', 'prowlarr', 'dispatcharr', 'lyrics', 'picard', 'audiomuse',
}
ADMIN_PORTS = {81, 2051, 5000, 5001, 8043, 9000, 9443, 9444}
# Jamais par le tunnel : ces protocoles ne sont pas du web.
NOT_WEB_PORTS = {22, 1883, 3478, 8883, 25565, 25566}

DUMP = ('for f in /data/nginx/proxy_host/*.conf /data/nginx/redirection_host/*.conf; do '
        '[ -f "$f" ] || continue; echo "=== $f"; cat "$f"; done')


# Ajouté à NPM : une visite arrivée par le tunnel (adresse privée) reprend l'adresse que Cloudflare indique.
REALIP_FILE = '/data/nginx/custom/server_proxy.conf'
REALIP_MARK = '# tunnel-cloudflare : adresse reelle du visiteur'
REALIP = '\n'.join([
    REALIP_MARK,
    'set_real_ip_from 10.0.0.0/8;',
    'set_real_ip_from 172.16.0.0/12;',
    'set_real_ip_from 192.168.0.0/16;',
    'real_ip_header CF-Connecting-IP;',
])


class Stop(Exception):
    pass


# ---------------------------------------------------------------- lecture de NPM

def npm_sh(container, script):
    docker = shutil.which('docker') or '/usr/local/bin/docker'  # « sudo » sur DSM ne trouve pas toujours docker
    return subprocess.check_output([docker, 'exec', container, 'sh', '-c', script], stderr=subprocess.STDOUT).decode('utf-8', 'replace')


def read_npm(container, conf_file):
    if conf_file:
        with open(conf_file, encoding='utf-8') as f:
            return f.read()
    try:
        return npm_sh(container, DUMP)
    except (OSError, subprocess.CalledProcessError) as e:
        raise Stop("Impossible de lire la configuration de NPM (conteneur « %s ») : %s\nLance le script en root, sur le serveur de NPM." % (container, e))


def realip_state(container):
    """« présent », « absent » ou « occupé » (le fichier contient déjà autre chose sur les adresses)."""
    current = npm_sh(container, 'cat %s 2>/dev/null || true' % REALIP_FILE)
    if REALIP_MARK in current:
        return 'présent'
    return 'occupé' if re.search(r'^\s*(real_ip_header|set_real_ip_from)\b', current, flags=re.M) else 'absent'


def install_realip(container):
    """Ajoute le réglage à la fin du fichier, vérifie avec nginx, et remet tout comme avant au moindre refus."""
    state = realip_state(container)
    if state == 'présent':
        return
    if state == 'occupé':
        raise Stop('%s contient déjà un réglage d\'adresses : je n\'y touche pas, et rien n\'a été basculé.' % REALIP_FILE)
    f = REALIP_FILE
    npm_sh(container, 'mkdir -p /data/nginx/custom; rm -f %s.avant-tunnel; if [ -f %s ]; then cp %s %s.avant-tunnel; fi' % (f, f, f, f))
    npm_sh(container, "cat >> %s <<'FIN'\n\n%s\nFIN" % (f, REALIP))
    try:
        npm_sh(container, 'nginx -t')
    except subprocess.CalledProcessError as e:
        npm_sh(container, 'if [ -f %s.avant-tunnel ]; then mv %s.avant-tunnel %s; else rm -f %s; fi' % (f, f, f, f))
        raise Stop('NPM refuse le réglage, il a été retiré et rien n\'a été basculé :\n%s' % e.output.decode('utf-8', 'replace'))
    npm_sh(container, 'nginx -s reload')
    print('NPM : réglage « adresse réelle du visiteur » ajouté dans %s' % f)


def parse_npm(text):
    hosts = []
    for block in re.split(r'^=== .*$', text, flags=re.M):
        names = []
        for line in re.findall(r'^\s*server_name\s+([^;]+);', block, flags=re.M):
            names += [n for n in line.split() if n not in names and n != '_']
        if not names:
            continue
        server = re.search(r'^\s*set\s+\$server\s+"?([^";]+)"?\s*;', block, flags=re.M)
        port = re.search(r'^\s*set\s+\$port\s+(\d+)\s*;', block, flags=re.M)
        info = {
            'server': server.group(1) if server else None,
            'port': int(port.group(1)) if port else None,
            'https': bool(re.search(r'^\s*listen\s+(\[::\]:)?443\b', block, flags=re.M)),
            # « allow » ou « deny <adresse> » : une liste d'accès par adresse IP (le simple « deny all » des blocages de fichiers n'en est pas une)
            'ip_rules': bool(re.search(r'^\s*(allow|deny)\s+(?!all\b)', block, flags=re.M)),
            'proxy': bool(server),
            'custom': 'custom/server_proxy[.]conf' in block,
            'websocket': 'http_upgrade' in block,
            'aliases': [n.lower() for n in names],
        }
        for n in names:
            if not any(h['name'] == n.lower() for h in hosts):
                hosts.append(dict(info, name=n.lower()))
    return sorted(hosts, key=lambda h: h['name'])


def why_excluded(host, routed):
    name, server, port = host['name'], host['server'], host['port']
    if name in routed:
        return 'déjà dans le tunnel'
    if '*' in name:
        return 'nom générique : à faire à la main'
    if name.split('.')[0] == 'turn' or name.split('.')[0] == 'minecraft' or port in NOT_WEB_PORTS:
        return "ce n'est pas un site web (jeu, relais d'appels...)"
    if server:
        try:
            if ipaddress.ip_address(server).is_global:
                return 'NPM le renvoie vers un serveur externe (%s) : à décider à part' % server
        except ValueError:
            pass  # un nom de conteneur : c'est local
    if host['ip_rules']:
        return "NPM le limite par adresse IP : à vérifier à la main"
    if host['proxy'] and not host['custom']:
        return "sa configuration NPM n'accepte pas le réglage « adresse réelle » : ré-enregistre-le dans NPM puis recommence"
    return None


def is_admin(host):
    return host['name'].split('.')[0] in ADMIN_LABELS or host['port'] in ADMIN_PORTS


# ---------------------------------------------------------------- Cloudflare

class Cloudflare:
    def __init__(self, token):
        self.token = token

    def call(self, method, path, body=None):
        req = urllib.request.Request(API + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={'Authorization': 'Bearer ' + self.token, 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                payload = json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            try:
                errors = json.loads(e.read().decode()).get('errors') or []
            except ValueError:
                errors = []
            detail = ' ; '.join(str(x.get('message')) for x in errors) or e.reason
            hint = '\nVérifie les permissions de la clé API.' if e.code in (401, 403) else ''
            raise Stop('Cloudflare a refusé (%s %s) : %s%s' % (method, path.split('?')[0], detail, hint))
        except urllib.error.URLError as e:
            raise Stop('Cloudflare injoignable : %s' % e.reason)
        if not payload.get('success', False):
            raise Stop('Cloudflare a refusé : %s' % payload.get('errors'))
        return payload

    def paged(self, path):
        page, out = 1, []
        while True:
            sep = '&' if '?' in path else '?'
            p = self.call('GET', '%s%spage=%d&per_page=50' % (path, sep, page))
            out += p.get('result') or []
            if page >= (p.get('result_info') or {}).get('total_pages', 1):
                return out
            page += 1


def zone_of(name, zones):
    matches = [z for z in zones if name == z['name'] or name.endswith('.' + z['name'])]
    return max(matches, key=lambda z: len(z['name'])) if matches else None


def pick_tunnel(cf, account_ids, wanted):
    found = []
    for acc in account_ids:
        for t in cf.paged('/accounts/%s/cfd_tunnel?is_deleted=false' % acc):
            found.append((acc, t))
    if wanted:
        found = [(a, t) for a, t in found if t['name'] == wanted]
    if len(found) != 1:
        names = ', '.join(t['name'] for _, t in found) or 'aucun'
        raise Stop('Je ne sais pas quel tunnel utiliser (trouvés : %s). Précise-le avec --tunnel NOM.' % names)
    return found[0][0], found[0][1]


def get_config(cf, acc, tid):
    config = (cf.call('GET', '/accounts/%s/cfd_tunnel/%s/configurations' % (acc, tid)).get('result') or {}).get('config') or {}
    config.setdefault('ingress', [{'service': 'http_status:404'}])
    return config


def put_config(cf, acc, tid, config):
    cf.call('PUT', '/accounts/%s/cfd_tunnel/%s/configurations' % (acc, tid), {'config': config})


def with_rules(config, rules):
    """Ajoute les règles avant la règle finale « tout le reste » (celle qui n'a pas de nom)."""
    names = {r['hostname'] for r in rules}
    kept = [r for r in config['ingress'] if r.get('hostname') not in names]
    named = [r for r in kept if r.get('hostname')]
    catch_all = [r for r in kept if not r.get('hostname')] or [{'service': 'http_status:404'}]
    return dict(config, ingress=named + rules + catch_all)


def without_names(config, names):
    return dict(config, ingress=[r for r in config['ingress'] if r.get('hostname') not in names])


# ---------------------------------------------------------------- NPM vu par le tunnel

def lan_address():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('1.1.1.1', 53))  # aucun paquet envoyé : sert seulement à connaître l'adresse locale utilisée
        return s.getsockname()[0]
    finally:
        s.close()


def certificate_ok(address, name):
    try:
        with socket.create_connection((address, 443), timeout=5) as raw:
            with ssl.create_default_context().wrap_socket(raw, server_hostname=name):
                return True
    except (OSError, ssl.SSLError, ssl.CertificateError):
        return False


def rule_for(host, address, test_tls):
    name = host['name']
    if not host['https']:
        return {'hostname': name, 'service': 'http://%s:80' % address, 'originRequest': {}}
    origin = {'originServerName': name}
    if test_tls and not certificate_ok(address, name):
        # le certificat d'un autre nom de la même entrée NPM fait l'affaire (« www » ajouté après coup, par exemple)
        other = next((a for a in host.get('aliases', []) if a != name and '*' not in a and certificate_ok(address, a)), None)
        if other:
            origin = {'originServerName': other}
        else:
            origin['noTLSVerify'] = True  # certificat absent ou périmé : la liaison reste chiffrée sur le réseau local
    return {'hostname': name, 'service': 'https://%s:443' % address, 'originRequest': origin}


# ---------------------------------------------------------------- vérification

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def probe(url):
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(urllib.request.Request(url, headers={'User-Agent': 'verification-tunnel/1.0'}), timeout=20) as r:
            return r.status, r.headers.get('Location')
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get('Location')
    except Exception as e:  # noqa: BLE001 - une vérification ratée ne doit pas interrompre la suite
        return None, str(getattr(e, 'reason', e))


def page(url):
    """(code, titre de la page ou destination du renvoi) : de quoi reconnaître un site avant et après."""
    opener = urllib.request.build_opener(NoRedirect)
    try:
        with opener.open(urllib.request.Request(url, headers={'User-Agent': 'verification-tunnel/1.0'}), timeout=20) as r:
            found = re.search(r'<title[^>]*>(.*?)</title>', r.read(65536).decode('utf-8', 'replace'), flags=re.S | re.I)
            return r.status, found.group(1).strip() if found else ''
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get('Location') or ''
    except Exception as e:  # noqa: BLE001
        return None, str(getattr(e, 'reason', e))


def verify(names, zones):
    print('\nVérification (patiente quelques secondes)...')
    time.sleep(float(os.environ.get('VERIFY_WAIT', '8')))
    bad, plain = [], set()
    for name in names:
        status, info = probe('https://%s/' % name)
        ok = status is not None and status < 500
        print('  %s %-32s %s' % ('OK ' if ok else '!! ', name, status if status is not None else info))
        if not ok:
            bad.append(name)
            continue
        status, location = probe('http://%s/' % name)
        if status is not None and not (300 <= status < 400 and str(location).startswith('https://')) and status < 400:
            z = zone_of(name, zones)
            plain.add(z['name'] if z else name)
    if plain:
        print('\nATTENTION : http n\'est pas renvoyé vers https. Active « Toujours utiliser HTTPS » (SSL/TLS > Certificats Edge) pour : %s' % ', '.join(sorted(plain)))
    if bad:
        print('\n!! Ne répondent pas : %s\nUn 502 vient souvent d\'un service arrêté. Pour revenir en arrière : --annuler avec le fichier de sauvegarde.' % ', '.join(bad))


# ---------------------------------------------------------------- actions

def save(path, data):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def ask(question):
    return input(question + ' (écris oui) : ').strip().lower() == 'oui'


def token_from_user():
    token = os.environ.get('CF_API_TOKEN') or getpass.getpass('Colle ta clé API Cloudflare (rien ne s\'affiche), puis Entrée : ')
    if not token.strip():
        raise Stop('Aucune clé saisie.')
    return token.strip()


def replace_rules(config, rules):
    """Remplace les règles de même nom à leur place ; les autres s'ajoutent avant la règle finale."""
    new = {r['hostname']: r for r in rules}
    present = {r.get('hostname') for r in config['ingress']}
    config = dict(config, ingress=[new.get(r.get('hostname'), r) for r in config['ingress']])
    missing = [r for r in rules if r['hostname'] not in present]
    return with_rules(config, missing) if missing else config


def via_npm(args):
    """Les noms d'un domaine déjà dans le tunnel : les faire passer par NPM. Le DNS ne change pas."""
    domain = args.par_npm.lower()
    hosts = {h['name']: h for h in parse_npm(read_npm(args.conteneur, args.npm_conf))}
    cf = Cloudflare(token_from_user())
    zones = cf.paged('/zones')
    acc, tunnel = pick_tunnel(cf, sorted({z['account']['id'] for z in zones}), args.tunnel)
    tid = tunnel['id']
    config = get_config(cf, acc, tid)
    address = args.adresse or lan_address()
    already = {'https://%s:443' % address, 'http://%s:80' % address}

    chosen, skipped = [], []
    for old in config['ingress']:
        name = old.get('hostname')
        if not name or not (name == domain or name.endswith('.' + domain)) or (args.seulement and name not in args.seulement):
            continue
        host = hosts.get(name)
        port = urllib.parse.urlsplit(old['service']).port
        reason = None
        if old['service'] in already:
            reason = 'passe déjà par NPM'
        elif name in args.sauf:
            reason = 'exclu à ta demande'
        elif not host:
            apex = name[4:] if name.startswith('www.') else None
            reason = ('ajoute-le aux « Domain Names » de %s dans NPM, puis relance' % apex if apex in hosts
                      else "NPM ne le connaît pas : il reste tel quel")
        elif host['ip_rules']:
            reason = 'NPM le limite par adresse IP : à vérifier à la main'
        elif host['proxy'] and not host['custom']:
            reason = "sa configuration NPM n'accepte pas le réglage « adresse réelle » : ré-enregistre-le dans NPM"
        elif host['proxy'] and port and host['port'] != port:
            reason = "NPM l'envoie au port %s, le tunnel au port %s : mets le bon port des deux côtés, puis relance" % (host['port'], port)
        if reason:
            skipped.append((name, reason))
        else:
            chosen.append((old, host, rule_for(host, address, not args.sans_test_tls)))

    print('\nTunnel : %s   ·   domaine : %s' % (tunnel['name'], domain))
    if skipped:
        print('\nLaissés tels quels :')
        for name, reason in skipped:
            print('  - %-28s %s' % (name, reason))
    print('\nÀ faire passer par NPM (%d) :' % len(chosen))
    for old, host, new in chosen:
        target = '%s:%s' % (host['server'], host['port']) if host['proxy'] else 'renvoi vers une autre adresse'
        print('  + %-28s %s  ->  NPM %s  ->  %s' % (host['name'], old['service'], new['service'], target))
        if new['originRequest'].get('noTLSVerify'):
            print('      (certificat non vérifié)')
        if host['proxy'] and not host['websocket']:
            print('      !! « Websockets Support » ne semble pas coché dans NPM : coche-le avant (messagerie en direct)')
    if not chosen:
        print('  rien')
        return
    needs_realip = any(h['proxy'] for _, h, _ in chosen)
    if needs_realip and realip_state(args.conteneur) == 'absent':
        print('\nNPM recevra aussi un réglage (%s) pour voir la vraie adresse des visiteurs.' % REALIP_FILE)
    if not args.appliquer:
        print('\nRien n\'a été modifié. Ajoute --appliquer pour le faire.')
        return
    if not ask('\nModifier %s' % ('cette route' if len(chosen) == 1 else 'ces %d routes' % len(chosen))):
        print('Annulé, rien n\'a été modifié.')
        return

    before = {h['name']: page('https://%s/' % h['name']) for _, h, _ in chosen}
    backup = args.sauvegarde or 'tunnel-sauvegarde-%s.json' % time.strftime('%Y%m%d-%H%M%S')
    save(backup, {'type': 'routes', 'account': acc, 'tunnel': tid, 'rules_before': [o for o, _, _ in chosen], 'config_before': config})
    print('Sauvegarde : %s' % os.path.abspath(backup))
    if needs_realip:
        install_realip(args.conteneur)
    put_config(cf, acc, tid, replace_rules(get_config(cf, acc, tid), [n for _, _, n in chosen]))

    print('\nVérification (patiente quelques secondes)...')
    time.sleep(float(os.environ.get('VERIFY_WAIT', '10')))
    bad = []
    for old, host, _ in chosen:
        name = host['name']
        after = page('https://%s/' % name)
        works = after[0] is not None and after[0] < 500
        same = after == before[name] or (not host['proxy'] and works and 300 <= after[0] < 400)
        note = ' (page différente)' if works and not same and after[0] == before[name][0] else ''
        print('  %s %-28s avant %s, après %s%s' % ('OK ' if works and same else '!! ', name, before[name][0], after[0] if after[0] is not None else after[1], note))
        if not (works and same):
            bad.append(old)
    if bad:
        put_config(cf, acc, tid, replace_rules(get_config(cf, acc, tid), bad))
        print('\nRemis comme avant (la réponse n\'était plus la même) : %s' % ', '.join(r['hostname'] for r in bad))
        print('Vérifie dans NPM où ces noms sont envoyés, puis relance.')
    if len(bad) < len(chosen):
        print('\nPour revenir en arrière :  python3 %s --annuler %s' % (sys.argv[0], backup))


def undo(cf, path):
    with open(path, encoding='utf-8') as f:
        saved = json.load(f)
    acc, tid = saved['account'], saved['tunnel']
    if saved.get('type') == 'routes':
        print('Anciennes routes à remettre : %s' % ', '.join(r['hostname'] for r in saved['rules_before']))
        if ask('Continuer'):
            put_config(cf, acc, tid, replace_rules(get_config(cf, acc, tid), saved['rules_before']))
            print('Routes remises comme avant. Terminé.')
        return
    names = [c['name'] for c in saved['changes']]
    print('Remise en place de : %s' % ', '.join(names))
    if not ask('Continuer'):
        return
    for change in saved['changes']:
        current = cf.call('GET', '/zones/%s/dns_records?name=%s' % (change['zone'], urllib.parse.quote(change['name'])))['result']
        ours = [{'id': r['id']} for r in current if r['type'] == 'CNAME' and r['content'] == saved['target']]
        posts = [{k: r[k] for k in ('type', 'name', 'content', 'proxied', 'ttl', 'comment') if r.get(k) is not None} for r in change['before']]
        if not ours and current:
            same = sorted(r['content'] for r in current) == sorted(r['content'] for r in change['before'])
            print('  %s : %s' % (change['name'], "n'avait pas été basculé" if same else "la ligne DNS a changé depuis, je n'y touche pas"))
            continue
        cf.call('POST', '/zones/%s/dns_records/batch' % change['zone'], {'deletes': ours, 'posts': posts})
        print('  %s : DNS remis comme avant' % change['name'])
    put_config(cf, acc, tid, without_names(get_config(cf, acc, tid), set(names)))
    print('Routes retirées du tunnel. Terminé.')


def run(args):
    if args.annuler:
        undo(Cloudflare(token_from_user()), args.annuler)
        return
    if args.par_npm:
        via_npm(args)
        return

    hosts = parse_npm(read_npm(args.conteneur, args.npm_conf))
    if not hosts:
        raise Stop('Aucun nom trouvé dans NPM.')
    cf = Cloudflare(token_from_user())
    zones = cf.paged('/zones')
    if not zones:
        raise Stop('La clé ne voit aucun domaine : ajoute la permission Zone > Zone > Lire, sur toutes les zones.')
    acc, tunnel = pick_tunnel(cf, sorted({z['account']['id'] for z in zones}), args.tunnel)
    tid = tunnel['id']
    config = get_config(cf, acc, tid)
    routed = {r['hostname'] for r in config['ingress'] if r.get('hostname')}

    chosen, skipped, later = [], [], []
    for h in hosts:
        name = h['name']
        if args.seulement and name not in args.seulement:
            continue
        reason = why_excluded(h, routed)
        if not reason and name in args.sauf:
            reason = 'exclu à ta demande'
        if not reason and not zone_of(name, zones):
            reason = "son domaine n'est pas dans ce compte Cloudflare (ou hors de portée de la clé)"
        if reason:
            skipped.append((name, reason))
        elif not args.seulement and is_admin(h) != args.admin:
            later.append(name)
        else:
            chosen.append(h)

    unknown = [n for n in args.seulement if n not in {h['name'] for h in hosts}]
    if unknown:
        print('\nInconnu dans NPM : %s' % ', '.join(unknown))
    address = args.adresse or lan_address()
    rules = [rule_for(h, address, not args.sans_test_tls) for h in chosen]

    print('\nTunnel : %s   ·   NPM joint à l\'adresse %s' % (tunnel['name'], address))
    if skipped:
        print('\nLaissés tels quels :')
        for name, reason in skipped:
            print('  - %-32s %s' % (name, reason))
    if later:
        heading = 'Sites, non touchés avec --admin' if args.admin else "Pages d'administration, à basculer ensuite avec --admin"
        print('\n%s (%d) :' % (heading, len(later)))
        print('  ' + ', '.join(later))
    print('\nÀ basculer (%d) :' % len(rules))
    for r in rules:
        extra = '  (certificat non vérifié)' if r['originRequest'].get('noTLSVerify') else ''
        print('  + %-32s -> %s%s' % (r['hostname'], r['service'], extra))
    if not rules:
        print('  rien')
        return
    needs_realip = any(h['proxy'] for h in chosen)
    state = realip_state(args.conteneur) if needs_realip else None
    if state == 'absent':
        print('\nNPM recevra aussi un réglage (%s) pour voir la vraie adresse des visiteurs.' % REALIP_FILE)
    elif state == 'occupé':
        print('\n!! %s contient déjà un réglage d\'adresses : --appliquer refusera.' % REALIP_FILE)
    if not args.appliquer:
        print('\nRien n\'a été modifié. Ajoute --appliquer pour le faire.')
        return
    if any(is_admin(h) for h in chosen):
        print('\nDes pages d\'administration sont dans la liste. Mets Cloudflare Access devant elles : le tunnel ne les protège pas à lui seul.')
    if not ask('\nBasculer %s' % ('ce nom' if len(rules) == 1 else 'ces %d noms' % len(rules))):
        print('Annulé, rien n\'a été modifié.')
        return

    target = '%s.cfargotunnel.com' % tid
    changes = []
    for r in rules:
        zone = zone_of(r['hostname'], zones)
        found = cf.call('GET', '/zones/%s/dns_records?name=%s' % (zone['id'], urllib.parse.quote(r['hostname'])))['result']
        changes.append({'name': r['hostname'], 'zone': zone['id'], 'before': [x for x in found if x['type'] in ('A', 'AAAA', 'CNAME')]})
    backup = args.sauvegarde or 'tunnel-sauvegarde-%s.json' % time.strftime('%Y%m%d-%H%M%S')
    save(backup, {'account': acc, 'tunnel': tid, 'target': target, 'changes': changes, 'config_before': config})
    print('Sauvegarde : %s' % os.path.abspath(backup))

    if needs_realip:
        install_realip(args.conteneur)  # avant tout : aucune visite ne doit paraître locale
    # d'abord les règles du tunnel, ensuite le DNS : un nom n'arrive jamais au tunnel avant qu'il sache quoi en faire
    put_config(cf, acc, tid, with_rules(get_config(cf, acc, tid), rules))
    done = []
    for change in changes:
        try:
            cf.call('POST', '/zones/%s/dns_records/batch' % change['zone'], {
                'deletes': [{'id': x['id']} for x in change['before']],
                'posts': [{'type': 'CNAME', 'name': change['name'], 'content': target, 'proxied': True, 'ttl': 1}],
            })
            done.append(change['name'])
            print('  basculé : %s' % change['name'])
        except Stop as e:
            print('  !! %s : %s' % (change['name'], e))
    failed = {c['name'] for c in changes} - set(done)
    if failed:  # sans quoi un prochain passage les croirait déjà basculés
        put_config(cf, acc, tid, without_names(get_config(cf, acc, tid), failed))
        print('Pas basculés (routes retirées, tu peux recommencer) : %s' % ', '.join(sorted(failed)))
    verify(done, zones)
    print('\nPour revenir en arrière :  python3 %s --annuler %s' % (sys.argv[0], backup))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--appliquer', action='store_true', help='faire les changements (sinon : seulement le plan)')
    p.add_argument('--admin', action='store_true', help="les pages d'administration au lieu des sites")
    p.add_argument('--seulement', action='append', default=[], metavar='NOM', help='ne traiter que ce nom (répétable)')
    p.add_argument('--sauf', action='append', default=[], metavar='NOM', help='laisser ce nom tel quel (répétable)')
    p.add_argument('--par-npm', metavar='DOMAINE', help='faire passer par NPM les noms de ce domaine déjà dans le tunnel')
    p.add_argument('--tunnel', help='nom du tunnel, s\'il y en a plusieurs')
    p.add_argument('--annuler', metavar='FICHIER', help='remettre comme avant à partir d\'une sauvegarde')
    p.add_argument('--conteneur', default='npm', help='nom du conteneur NPM (npm)')
    p.add_argument('--adresse', help='adresse locale de NPM (détectée par défaut)')
    p.add_argument('--sauvegarde', help='nom du fichier de sauvegarde')
    p.add_argument('--npm-conf', help=argparse.SUPPRESS)      # essais : lire la configuration dans un fichier
    p.add_argument('--sans-test-tls', action='store_true', help=argparse.SUPPRESS)
    args = p.parse_args(argv)
    args.seulement = [n.lower() for n in args.seulement]
    args.sauf = [n.lower() for n in args.sauf]
    try:
        run(args)
    except Stop as e:
        print('\n' + str(e))
        return 1
    except KeyboardInterrupt:
        print('\nInterrompu.')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
