#!/usr/bin/env bash
# Installe un relais de diffusion en direct sur un serveur Debian / Ubuntu.
#
# CANAL DU SITE (Admin > Direct) : le site te donne un calendrier ; il dit au relais quel flux de ton Dispatcharr diffuser à chaque moment, par une API
# protégée par un secret. Le relais publie le tout sous UNE adresse secrète. En mode « à la demande », il ne se connecte à ton Dispatcharr que lorsqu'un
# spectateur regarde (quelques secondes d'attente au début) et se coupe environ une minute après le dernier ; en mode « continu », il reste connecté pendant tout le créneau.
# COMPATIBILITÉ NAVIGATEUR : par défaut, le relais convertit le son en AAC stéréo et conserve l'image (un navigateur ne lit pas l'AC3, l'E-AC3, le DTS…). Le site peut aussi demander « copy » (tel quel) ou « full » (image et son : H.264 + AAC).
# MODE « TOUT CONVERTIR » : le relais réencode aussi l'image et y écrit le logo de Seeduction (coin bas droit, 8 s toutes les 38 s) avec le pointage, la période, le temps restant
#   et « Go HABS Go! » si le Canadien est à égalité ou devant (les chiffres viennent du site). Il faut alors un processeur costaud (1 à 4 cœurs par flux).
# FLUX MANUELS (facultatif, --ajouter) : des flux nommés, toujours à la demande ; le site ne les utilise pas.
# Pendant qu'on regarde, il ne sort de chez toi qu'un flux par canal, peu importe le nombre de spectateurs. Le flux est découpé en HLS sans ré-encodage, puis servi en HTTPS.
#
# Les ports HTTP (80) et HTTPS (443) sont demandés : si un autre programme les occupe, le script le dit et propose d'autres ports (8080 / 8443).
#
# Utilisation (en root, sur le serveur relais) :
#   sudo bash installer-relais.sh                       installation (pose les questions : domaine, puis un ou plusieurs flux)
#   sudo bash installer-relais.sh --ajouter NOM URL     ajoute un flux (ex. --ajouter salle2 http://100.x.y.z:9191/proxy/ts/stream/ID)
#   sudo bash installer-relais.sh --retirer NOM         retire un flux
#   sudo bash installer-relais.sh --lister              liste les flux et leur état (connecté / en veille)
#   sudo bash installer-relais.sh --infos               réaffiche ce qu'il faut copier dans le site (adresse de contrôle, secret, adresse du flux)
#   sudo bash installer-relais.sh --mettre-a-jour       met à jour le relais avec la dernière version du script (sans reposer les questions)
#   sudo bash installer-relais.sh --desinstaller        retire tout
#
# Chaque flux a son lien : https://DOMAINE/live/NOM/index.m3u8 (page de test : https://DOMAINE/?flux=NOM).

set -euo pipefail

DOSSIER_WEB="/var/www/relais-live"
CONF_DIR="/etc/relais-live"
CONF_NGINX="/etc/nginx/conf.d/relais-live.conf"
UNITE="/etc/systemd/system/relais-live@.service"
DEMANDE_BIN="/usr/local/bin/relais-live-demande"
DEMANDE_UNITE="/etc/systemd/system/relais-live-demande.service"
BUG_DIR="/var/lib/relais-live"   # logo et textes du mode « tout convertir » (pointage, temps restant)

if [ "$(id -u)" -ne 0 ]; then echo "Lance ce script en root : sudo bash $0"; exit 1; fi

nom_valide() { [[ "$1" =~ ^[a-z0-9][a-z0-9-]{0,30}$ ]]; }

url_valide() {
  case "$1" in http://*|https://*|rtmp://*|rtsp://*|srt://*|udp://*) ;; *) echo "L'adresse du flux doit commencer par http://, https://, rtmp://, rtsp://, srt:// ou udp://"; return 1;; esac
  case "$1" in *\"*|*\ *) echo "L'adresse du flux ne doit contenir ni espace ni guillemet."; return 1;; esac
}

domaine() { cat "$CONF_DIR/domaine" 2>/dev/null || true; }
protocole() { if [ -f "$CONF_DIR/proxy" ] || [ -d "/etc/letsencrypt/live/$(domaine)" ]; then echo https; else echo http; fi; }
lire_port() { local v; v="$(cat "$CONF_DIR/$1" 2>/dev/null || true)"; echo "${v:-$2}"; }
# Adresse de base du relais, avec le port s'il n'est pas le port habituel (80 en HTTP, 443 en HTTPS).
base_url() {
  local d; d="$(domaine)"
  if [ -f "$CONF_DIR/proxy" ]; then echo "https://$d"  # HTTPS géré par un proxy placé devant (adresse publique, sans port)
  elif [ "$(protocole)" = https ]; then local p; p="$(lire_port port_https 443)"; [ "$p" = 443 ] && echo "https://$d" || echo "https://$d:$p"
  else local p; p="$(lire_port port_http 80)"; [ "$p" = 80 ] && echo "http://$d" || echo "http://$d:$p"; fi
}
# Qui écoute sur ce port (autre que nginx) ? Vide = libre pour nous.
port_occupe() { ss -ltnpH "sport = :$1" 2>/dev/null | grep -v '"nginx"' || true; }

ecrire_unite() {
  cat > "$UNITE" <<'UNIT'
[Unit]
Description=Relais du flux en direct %i (ffmpeg vers HLS)
After=network-online.target
Wants=network-online.target

[Service]
User=www-data
EnvironmentFile=/etc/relais-live/%i.env
ExecStart=/usr/bin/ffmpeg -nostdin -hide_banner -loglevel warning $RECO -i ${STREAM_URL} $EXTRA $CODEC -f hls -hls_time 4 -hls_list_size 10 -hls_flags delete_segments+omit_endlist+append_list+discont_start /var/www/relais-live/%i/index.m3u8
Restart=always
RestartSec=5
UNIT
  systemctl daemon-reload
}

# Le petit service qui démarre un flux quand un lecteur le demande et l'arrête quand plus personne ne regarde.
ecrire_service_demande() {
  cat > "$DEMANDE_BIN" <<'PYTHON'
#!/usr/bin/env python3
"""Service du relais : (1) reçoit du site le flux à diffuser (API /controle, protégée par un secret) ; (2) démarre un flux quand un lecteur le demande et l'arrête
quand plus personne ne regarde (flux « à la demande »).

Le canal du site (nom secret dans /etc/relais-live/canal) change de source selon le calendrier : le site envoie l'adresse du flux voulu (ou « rien »), en mode
« à la demande » (connecté seulement quand quelqu'un regarde) ou « continu » (connecté pendant tout le créneau)."""
import hmac, json, os, re, shutil, signal, subprocess, threading, time
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

CONF, WEB = "/etc/relais-live", "/var/www/relais-live"
IDLE, WAIT = 60, 22
ARCHIVES = "/var/lib/relais-live/archives"
CHEMIN = re.compile(r"^/live/([a-z0-9][a-z0-9-]{0,30})/index\.m3u8$")
archive_process = [None]
archive_current = [None]
archive_generation = [0]
archive_lock = threading.RLock()
# Compatibilité navigateur : un navigateur lit H.264 + AAC. « audio » ne convertit que le son (léger), « full » convertit aussi l'image (demande du processeur).
CODECS = {
    "copy": "-c copy",
    "audio": "-map 0:v:0 -map 0:a:0? -c:v copy -c:a aac -b:a 128k -ac 2 -af aresample=async=1",
    "full": "-map 0:v:0 -map 0:a:0? -c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p -force_key_frames expr:gte(t,n_forced*4) -c:a aac -b:a 128k -ac 2 -af aresample=async=1",
}
URL_OK = re.compile(r"^(https?|rtmp|rtsp|srt|udp)://[^\s\"'\\]+$", re.I)
last, locks, guard = {}, {}, threading.Lock()

# Mode « tout convertir » avec logo : un panneau sans fond (ombre portée seulement) est incrusté dans le coin bas droit : logo des deux équipes, pointage, période et temps restant,
# « Go HABS Go! », logo de Seeduction. Les images (BUG/logo.png = Seeduction, team_mine.png / team_opp.png = les équipes, envoyées par le site) et quatre textes (BUG/score.txt, time.txt,
# cheer.txt, relus à chaque image par ffmpeg) alimentent un graphe ffmpeg. Le panneau glisse depuis la droite à DEBUT s dans chaque cycle de CYCLE s et repart à FIN s.
# Les tailles sont prévues pour une image de 720 lignes.
BUG = "/var/lib/relais-live"
POLICE = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
CYCLE, DEBUT, FIN = 38, 4, 12
CODEC_FULL_LOGO = ("-filter_complex_script " + BUG + "/full.filter -map [v] -map 0:a:0? -c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p "
                   "-force_key_frames expr:gte(t,n_forced*4) -c:a aac -b:a 128k -ac 2 -af aresample=async=1")
EXTRA_LOGO = " ".join("-loop 1 -framerate 2 -i %s/%s" % (BUG, f) for f in ("logo.png", "team_mine.png", "team_opp.png"))
PNG_SIG = b"\x89PNG\r\n\x1a\n"
bug = {"state": "none", "score": "", "period": "", "remaining": None, "running": False, "intermission": False, "cheer": False, "outcome": "", "age": 0.0, "recu": 0.0, "vu": 0.0}
bug_lock = threading.Lock()
textes = {}
dernier_redemarrage = [0.0]
logos_a_relire = [False]  # un logo d'équipe a changé et ffmpeg affiche encore l'ancien
redemarrage_lock = threading.Lock()


def filtre_logo():
    """Graphe ffmpeg : un « canevas » transparent (logos des équipes, filet rouge, textes) auquel on ajoute une ombre portée, puis qu'on glisse par-dessus l'image depuis la droite."""
    c = "mod(t,%d)" % CYCLE
    entree = "clip((%s-%g)/0.6,0,1)" % (c, DEBUT)
    sortie = "clip((%s-%g)/0.6,0,1)" % (c, FIN - 0.6)
    decal = "520*(pow(1-%s,3)+pow(%s,2))" % (entree, sortie)
    actif = "between(%s,%g,%g)" % (c, DEBUT, FIN)

    def txt(fichier, taille, couleur, x, y):
        return ("drawtext=fontfile=%s:textfile=%s/%s:reload=1:expansion=none:fontsize=%d:fontcolor=%s:borderw=2:bordercolor=black@0.9:x='%s':y=%s"
                % (POLICE, BUG, fichier, taille, couleur, x, y))

    etiquette = "drawtext=fontfile=%s:text=SEEDUCTION:expansion=none:fontsize=14:fontcolor=white:borderw=1:bordercolor=black@0.9:x='373-tw/2':y=76" % POLICE
    equipe = "scale=86:58:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=86:58:(ow-iw)/2:(oh-ih)/2:color=0x00000000"
    vide = "color=c=black@0:s=440x150:r=30,format=rgba"
    return (
        vide + "[v0];\n"
        "[1:v]scale=70:70:flags=lanczos,format=rgba[sd];\n"
        "color=c=0xaf1e2d:s=312x4:r=30,format=rgba[ln];\n"
        "[2:v]" + equipe + "[tm];\n"
        "[3:v]" + equipe + "[to];\n"
        "[v0][tm]overlay=x=0:y=4:format=auto[a1];\n"
        "[a1][to]overlay=x=226:y=4:format=auto[a2];\n"
        "[a2][sd]overlay=x=338:y=0:format=auto[a3];\n"
        "[a3][ln]overlay=x=0:y=66:format=auto[a4];\n"
        "[a4]" + txt("score.txt", 52, "white", "96+(120-tw)/2", "2") + ",\n"
        + txt("time.txt", 24, "white", "(312-tw)/2", "76") + ",\n"
        + txt("cheer.txt", 32, "0xff4d5e", "(312-tw)/2", "106") + ",\n"
        + etiquette + "[a5];\n"
        "[a5]split[ca][cb];\n"
        "[cb]colorchannelmixer=rr=0:rg=0:rb=0:gr=0:gg=0:gb=0:br=0:bg=0:bb=0:aa=0.85,boxblur=3:1[sh];\n"
        + vide + "[v1];\n"
        "[v1][sh]overlay=x=3:y=4:format=auto[b1];\n"
        "[b1][ca]overlay=x=0:y=0:format=auto[bug];\n"
        "[0:v][bug]overlay=x='W-w-24+%(d)s':y='H-h-56':enable='%(a)s':shortest=1[v]\n"
    ) % {"d": decal, "a": actif}


def png_vide():
    """PNG transparent d'un pixel : tient la place d'un logo d'équipe tant qu'on n'en a pas reçu (ffmpeg a besoin que le fichier existe)."""
    import struct, zlib

    def morceau(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return PNG_SIG + morceau(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)) + morceau(b"IDAT", zlib.compress(b"\x00\x00\x00\x00\x00")) + morceau(b"IEND", b"")


def ecrire_octets(chemin, data):
    """Écriture atomique ; renvoie True si le contenu a changé."""
    try:
        with open(chemin, "rb") as f:
            if f.read() == data:
                return False
    except OSError:
        pass
    tmp = chemin + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.chmod(tmp, 0o644)
    os.replace(tmp, chemin)
    return True


def ecrire_fichier(chemin, contenu):
    """Texte relu par ffmpeg à chaque image : écriture atomique, sans effet si rien n'a changé."""
    if textes.get(chemin) == contenu:
        return
    ecrire_octets(chemin, contenu.encode("utf-8"))
    textes[chemin] = contenu


def assurer_logos():
    os.makedirs(BUG, exist_ok=True)
    os.chmod(BUG, 0o755)
    for nom in ("team_mine.png", "team_opp.png"):
        if not os.path.exists(os.path.join(BUG, nom)):
            ecrire_octets(os.path.join(BUG, nom), png_vide())


def ecrire_filtre():
    assurer_logos()
    ecrire_fichier(os.path.join(BUG, "full.filter"), filtre_logo())


def nettoyer(t, n=40):
    return "".join(ch for ch in str(t) if ch.isprintable())[:n].strip()


def reste(b, now):
    """Secondes restantes dans la période à l'instant `now` : le chrono avance quand il tourne (âge de la lecture + temps écoulé depuis sa réception)."""
    if b["remaining"] is None:
        return None
    return max(0.0, b["remaining"] - ((b["age"] + now - b["recu"]) if b["running"] else 0.0))


def lignes_bug(maintenant=None):
    """Les trois lignes du panneau : pointage, période et temps restant, « Go HABS Go! ». Sans match (ou si le site n'envoie plus rien depuis 90 s) : « EN DIRECT » seulement."""
    now = maintenant if maintenant is not None else time.time()
    with bug_lock:
        b = dict(bug)
    if b["state"] == "none" or now - b["vu"] > 90:
        return "", "EN DIRECT", ""
    if b["state"] == "pre":
        return "VS", "AVANT-MATCH", ""
    if b["state"] == "final":
        o = b["outcome"].lower()
        return nettoyer(b["score"]), "FINAL" + (" · PROL." if "prolong" in o else " · TB" if ("tirs" in o or "barrage" in o) else ""), ""
    per = nettoyer(b["period"], 12)
    if b["intermission"]:
        temps = "ENTRACTE"
    else:
        r = reste(b, now)
        if r is None:
            temps = per
        else:
            r = int(r)
            clk = "%02d:%02d" % (r // 60, r % 60)
            temps = (per + " · " + clk) if per else clk
    return nettoyer(b["score"]), temps, "GO HABS GO!" if b["cheer"] else ""


def ecrire_bug():
    os.makedirs(BUG, exist_ok=True)
    score, temps, cheer = lignes_bug()
    ecrire_fichier(os.path.join(BUG, "score.txt"), score)
    ecrire_fichier(os.path.join(BUG, "time.txt"), temps)
    ecrire_fichier(os.path.join(BUG, "cheer.txt"), cheer)


def relancer_pour_logos(maintenant=None):
    """ffmpeg ne relit les logos qu'à son démarrage : on le relance (une coupure de quelques secondes), au plus une fois par minute.
    Un changement arrivé pendant cette minute reste en attente, il n'est pas perdu."""
    with redemarrage_lock:
        now = maintenant if maintenant is not None else time.time()
        if not logos_a_relire[0] or now - dernier_redemarrage[0] <= 60:
            return
        logos_a_relire[0] = False
        n = lire("canal")
        if n and actif(n):
            dernier_redemarrage[0] = now
            systemctl("restart", "--no-block", "relais-live@" + n)


def boucle_bug():
    # Cinq fois par seconde : le temps restant change dès que la seconde tourne (et non avec un retard variable), donc il défile régulièrement.
    while True:
        try:
            ecrire_bug()
            relancer_pour_logos()
        except OSError:
            pass
        time.sleep(0.2)


def logo_actif():
    """Le flux du site est-il configuré avec le logo incrusté ? (le site s'en sert pour ne pas afficher un second logo par-dessus)"""
    try:
        with open(os.path.join(CONF, lire("canal") + ".env")) as f:
            return "full.filter" in f.read()
    except OSError:
        return False


def recevoir_bug(c):
    """Lecture envoyée par le site : pointage, chrono, logos des équipes. Renvoie True si un logo a changé (ffmpeg doit alors être relancé pour le relire)."""
    import base64
    st = c.get("state") if c.get("state") in ("none", "pre", "live", "final") else "none"
    rem = c.get("remaining")
    now = time.time()
    nouveau = {
        "state": st, "score": nettoyer(c.get("score", "")), "period": nettoyer(c.get("period", ""), 12), "outcome": nettoyer(c.get("outcome", ""), 40),
        "remaining": int(rem) if isinstance(rem, (int, float)) and not isinstance(rem, bool) and 0 <= rem <= 7200 else None,
        "running": bool(c.get("running")), "intermission": bool(c.get("intermission")), "cheer": bool(c.get("cheer")),
        "age": max(0.0, min(600.0, float(c.get("age") or 0))), "recu": now, "vu": now,
    }
    changed = False
    for cle, nom in (("mineLogo", "team_mine.png"), ("oppLogo", "team_opp.png")):
        data = None
        if st == "none":
            data = png_vide()  # plus de match : les logos disparaissent
        elif isinstance(c.get(cle), str) and len(c[cle]) <= 70000:
            try:
                d = base64.b64decode(c[cle], validate=True)
                data = d if d.startswith(PNG_SIG) and len(d) <= 50000 else None
            except ValueError:
                data = None
        if data is not None:
            changed = ecrire_octets(os.path.join(BUG, nom), data) or changed
    with bug_lock:
        ancien = dict(bug)
        cur, neuf = reste(ancien, now), reste(nouveau, now)
        # Chrono : une petite correction (2,5 s au plus) n'est pas appliquée, pour qu'il ne saute pas à chaque lecture ; un vrai changement (arrêt, reprise, nouvelle période) l'est.
        if (ancien["state"] == "live" and st == "live" and ancien["period"] == nouveau["period"] and ancien["running"] and nouveau["running"]
                and not nouveau["intermission"] and cur is not None and neuf is not None and abs(cur - neuf) <= 2.5):
            for k in ("remaining", "age", "recu"):
                nouveau[k] = ancien[k]
        bug.update(nouveau)
    return changed


def lire(nom, defaut=""):
    try:
        with open(os.path.join(CONF, nom)) as f:
            return f.read().strip()
    except OSError:
        return defaut


def etat():
    try:
        with open(os.path.join(CONF, "etat.json")) as f:
            e = json.load(f)
        return {"url": e.get("url"), "surdemande": bool(e.get("surdemande", True)), "transcode": e.get("transcode") or "audio", "archive": e.get("archive")}
    except (OSError, ValueError):
        return {"url": None, "surdemande": True, "transcode": "audio", "archive": None}


def ecrire_etat(url, surdemande, transcode="audio", archive=None):
    with open(os.path.join(CONF, "etat.json"), "w") as f:
        json.dump({"url": url, "surdemande": surdemande, "transcode": transcode, "archive": archive}, f)


def verrou(n):
    with guard:
        return locks.setdefault(n, threading.RLock())


def systemctl(*args):
    return subprocess.run(["systemctl", *args])


def actif(n):
    return subprocess.run(["systemctl", "is-active", "--quiet", "relais-live@" + n]).returncode == 0


def vider(n):
    d = os.path.join(WEB, n)
    if os.path.isdir(d):
        for f in os.listdir(d):
            try:
                os.remove(os.path.join(d, f))
            except OSError:
                pass


def demarrer(n):
    with verrou(n):
        if not actif(n):
            vider(n)  # pas de vieux morceaux d'une diffusion précédente
            systemctl("start", "--no-block", "relais-live@" + n)


def ecrire_env(n, url, transcode="audio"):
    """Adresse du flux gardée lisible par root seulement (elle peut contenir un jeton)."""
    # Analyse plus longue de la source : dans un flux IPTV (MPEG-TS), la piste audio est souvent repérée trop tard avec les réglages par défaut
    # de ffmpeg, qui la laisse alors tomber sans erreur (vidéo muette, surtout en mode « audio » où sa présence est facultative : 0:a:0?).
    reco = "-analyzeduration 10000000 -probesize 10000000"
    if url.lower().startswith(("http://", "https://")):
        reco += " -reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 10"
    # « Tout convertir » avec le logo incrusté, si le logo et la police sont installés (sinon : conversion sans logo).
    if transcode == "full" and os.path.exists(BUG + "/logo.png") and os.path.exists(POLICE):
        ecrire_filtre()
        codec, extra = CODEC_FULL_LOGO, EXTRA_LOGO
    else:
        codec, extra = CODECS.get(transcode, CODECS["audio"]), ""
    fd = os.open(os.path.join(CONF, n + ".env"), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("STREAM_URL=%s\nRECO=%s\nEXTRA=%s\nCODEC=%s\n" % (url, reco, extra, codec))
    dossier = os.path.join(WEB, n)
    os.makedirs(dossier, exist_ok=True)
    try:
        shutil.chown(dossier, "www-data", "www-data")
    except (LookupError, OSError):
        pass


def arreter_archive():
    """Ferme proprement l'archive HLS pour que FFmpeg écrive ENDLIST."""
    with archive_lock:
        archive_generation[0] += 1
        proc = archive_process[0]
        archive_process[0] = None
        current = archive_current[0]
        archive_current[0] = None
        if proc and proc.poll() is None:
            try:
                proc.send_signal(signal.SIGINT)
                proc.wait(timeout=20)
            except Exception:
                try: proc.terminate()
                except Exception: pass
                try: proc.wait(timeout=5)
                except Exception: pass
        if current:
            try:
                chemin = os.path.join(ARCHIVES, current, "metadata.json")
                with open(chemin) as f: meta = json.load(f)
                meta["endedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
                with open(chemin, "w") as f: json.dump(meta, f, ensure_ascii=False)
            except (OSError, ValueError):
                pass


def demarrer_archive(n, archive):
    """Démarre en arrière-plan l'enregistrement du HLS local, sans seconde connexion à Dispatcharr."""
    if not archive:
        return
    with archive_lock:
        archive_generation[0] += 1
        generation = archive_generation[0]
    threading.Thread(target=_demarrer_archive, args=(n, archive, generation), daemon=True).start()


def _demarrer_archive(n, archive, generation):
    ident = archive["id"]
    dossier = os.path.join(ARCHIVES, ident)
    os.makedirs(dossier, exist_ok=True)
    os.chmod(dossier, 0o755)
    meta = {"id": ident, "title": archive.get("title") or "Diffusion enregistrée", "startedAt": archive.get("startedAt"), "endedAt": None}
    with open(os.path.join(dossier, "metadata.json"), "w") as f:
        json.dump(meta, f, ensure_ascii=False)
    source = os.path.join(WEB, n, "index.m3u8")
    limite = time.time() + 45
    while time.time() < limite:
        with archive_lock:
            if generation != archive_generation[0]: return
        try:
            if os.path.isfile(source) and os.path.getsize(source) > 0 and actif(n):
                break
        except OSError:
            pass
        time.sleep(0.5)
    else:
        return
    sortie = os.path.join(dossier, "index.m3u8")
    segments = os.path.join(dossier, "segment_%06d.ts")
    cmd = ["/usr/bin/ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "warning", "-protocol_whitelist", "file,crypto,data", "-i", source,
           "-map", "0", "-c", "copy", "-f", "hls", "-hls_time", "6", "-hls_list_size", "0", "-hls_playlist_type", "event",
           "-hls_flags", "independent_segments+temp_file", "-hls_segment_filename", segments, sortie]
    with archive_lock:
        if generation != archive_generation[0]: return
        archive_current[0] = ident
        archive_process[0] = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def lister_archives():
    items = []
    try: noms = os.listdir(ARCHIVES)
    except OSError: return {"items": []}
    for ident in noms:
        if not re.fullmatch(r"[a-zA-Z0-9-]{1,100}", ident):
            continue
        dossier = os.path.join(ARCHIVES, ident)
        try:
            with open(os.path.join(dossier, "metadata.json")) as f: meta = json.load(f)
            playlist = os.path.join(dossier, "index.m3u8")
            if not os.path.isfile(playlist): continue
            total = 0
            for nom in os.listdir(dossier):
                if nom.endswith(".ts"):
                    try: total += os.path.getsize(os.path.join(dossier, nom))
                    except OSError: pass
            with open(playlist, errors="replace") as f: ready = "#EXT-X-ENDLIST" in f.read()
            start, end = meta.get("startedAt"), meta.get("endedAt")
            duration = 0
            try:
                if start:
                    a = datetime.fromisoformat(start.replace("Z", "+00:00"))
                    b = datetime.fromisoformat(end.replace("Z", "+00:00")) if end else datetime.now(timezone.utc)
                    duration = max(0, int((b-a).total_seconds()))
            except Exception: pass
            items.append({"id": ident, "title": meta.get("title") or "Diffusion enregistrée", "startedAt": start, "endedAt": end, "durationSeconds": duration, "sizeBytes": total, "ready": ready})
        except (OSError, ValueError, TypeError):
            continue
    items.sort(key=lambda x: x.get("startedAt") or "", reverse=True)
    return {"items": items[:200]}


def appliquer(url, surdemande, transcode="audio", archive=None):
    """Règle le canal du site. Une archive active force le flux continu même si le mode général est « à la demande »."""
    n = lire("canal")
    if not n:
        raise ValueError("canal non initialisé")
    with verrou(n):
        ancien = etat()
        ancien_archive = (ancien.get("archive") or {}).get("id")
        nouvel_id = archive.get("id") if isinstance(archive, dict) else None
        if not url:
            arreter_archive()
            systemctl("stop", "relais-live@" + n)
            vider(n)
            last.pop(n, None)
            try: os.remove(os.path.join(CONF, n + ".env"))
            except OSError: pass
            ecrire_etat(None, surdemande, transcode, None)
            return
        change = ancien["url"] != url or ancien["transcode"] != transcode or not os.path.exists(os.path.join(CONF, n + ".env"))
        archive_change = ancien_archive != nouvel_id
        if archive_change:
            arreter_archive()
        if change:
            ecrire_env(n, url, transcode)
        mode_demande = bool(surdemande and not archive)
        ecrire_etat(url, mode_demande, transcode, archive)
        if actif(n):
            if change or archive_change:
                if archive_change:
                    vider(n)
                systemctl("restart", "relais-live@" + n)
            if mode_demande:
                last.setdefault(n, time.time())
        else:
            if not mode_demande:
                vider(n)
            systemctl("start", "--no-block", "relais-live@" + n)
        if archive and (archive_change or archive_process[0] is None or archive_process[0].poll() is not None):
            demarrer_archive(n, archive)


def couper_les_inactifs():
    while True:
        time.sleep(10)
        for n, t in list(last.items()):
            if n == lire("canal") and not etat()["surdemande"]:
                last.pop(n, None)  # mode continu : jamais coupé faute de spectateurs
                continue
            if time.time() - t > IDLE:
                with verrou(n):
                    if time.time() - last.get(n, 0) > IDLE:
                        systemctl("stop", "relais-live@" + n)
                        vider(n)
                        last.pop(n, None)


class Demande(BaseHTTPRequestHandler):
    def repondre(self, code, corps, type_="text/plain; charset=utf-8", extra=None):
        if isinstance(corps, (dict, list)):
            corps, type_ = json.dumps(corps).encode(), "application/json"
        elif isinstance(corps, str):
            corps = corps.encode()
        self.send_response(code)
        self.send_header("Content-Type", type_)
        self.send_header("Content-Length", str(len(corps)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(corps)

    def autorise(self):
        s = lire("secret")
        fourni = self.headers.get("Authorization", "")
        return bool(s) and hmac.compare_digest(fourni.encode(), ("Bearer " + s).encode())

    def controle(self):
        if not self.autorise():
            return self.repondre(401, "Secret refuse")
        chemin = self.path.split("?")[0]
        if self.command == "GET" and chemin == "/controle/etat":
            n, e = lire("canal"), etat()
            d = last.get(n)
            return self.repondre(200, {"canal": bool(n), "configure": bool(e["url"]), "surdemande": e["surdemande"], "transcode": e["transcode"] or "audio", "logo": logo_actif(), "actif": bool(n) and actif(n), "enregistrement": bool(e.get("archive")), "derniere_demande_il_y_a": None if d is None else int(time.time() - d)})
        if self.command == "GET" and chemin == "/controle/archives":
            return self.repondre(200, lister_archives())
        if self.command == "PUT" and chemin == "/controle/bug":
            longueur = int(self.headers.get("Content-Length") or 0)
            if longueur > 100000:
                return self.repondre(413, "Trop gros")
            try:
                changed = recevoir_bug(json.loads(self.rfile.read(longueur) or b"{}"))
            except (ValueError, AttributeError, TypeError):
                return self.repondre(400, "JSON invalide")
            try:
                ecrire_bug()
            except OSError:
                pass
            # Un logo d'équipe a changé (nouveau match) : ffmpeg doit être relancé pour le lire. Arrêté, il le lira simplement en démarrant.
            if changed:
                n = lire("canal")
                logos_a_relire[0] = bool(n) and actif(n)
                relancer_pour_logos()
            return self.repondre(200, {"ok": True, "logo": logo_actif()})
        if self.command == "PUT" and chemin == "/controle/source":
            longueur = int(self.headers.get("Content-Length") or 0)
            if longueur > 4096:
                return self.repondre(413, "Trop gros")
            try:
                corps = json.loads(self.rfile.read(longueur) or b"{}")
                url, surdemande, transcode = corps.get("url"), bool(corps.get("onDemand", True)), corps.get("transcode", "audio")
                archive = corps.get("archive")
                if archive is not None:
                    if not isinstance(archive, dict) or not re.fullmatch(r"[a-zA-Z0-9-]{1,100}", str(archive.get("id", ""))):
                        return self.repondre(400, "Identifiant d'archive invalide")
                    archive = {"id": str(archive["id"]), "title": str(archive.get("title") or "Diffusion enregistrée")[:120], "startedAt": str(archive.get("startedAt") or "")[:40], "endsAt": str(archive.get("endsAt") or "")[:40]}
            except (ValueError, AttributeError, TypeError):
                return self.repondre(400, "JSON invalide")
            if transcode not in CODECS:
                return self.repondre(400, "Mode de conversion inconnu")
            if url is not None and (not isinstance(url, str) or len(url) > 1000 or not URL_OK.match(url)):
                return self.repondre(400, "Adresse de flux invalide")
            try:
                appliquer(url, surdemande, transcode, archive)
            except ValueError as e:
                return self.repondre(409, str(e))
            return self.repondre(200, {"ok": True, "diffusion": bool(url)})
        self.repondre(404, "Inconnu")

    def do_PUT(self):
        if self.path.startswith("/controle/"):
            return self.controle()
        self.repondre(404, "Inconnu")

    def do_GET(self):
        if self.path.startswith("/controle/"):
            return self.controle()
        m = CHEMIN.match(self.path.split("?")[0])
        if not m or not os.path.exists(os.path.join(CONF, m.group(1) + ".env")):
            return self.repondre(404, "Aucune diffusion en cours")
        n = m.group(1)
        continu = n == lire("canal") and not etat()["surdemande"]
        if not continu:
            last[n] = time.time()
        demarrer(n)  # sans effet si déjà connecté (en mode continu : reprend aussi après un redémarrage du serveur)
        fichier, fin = os.path.join(WEB, n, "index.m3u8"), time.time() + WAIT
        while time.time() < fin:
            if os.path.exists(fichier) and actif(n):
                try:
                    data = open(fichier, "rb").read()
                except OSError:
                    data = b""
                if data:
                    if not continu:
                        last[n] = time.time()
                    return self.repondre(200, data, "application/vnd.apple.mpegurl")
            time.sleep(0.5)
        self.repondre(503, "Flux en cours de demarrage", extra={"Retry-After": "3"})

    do_HEAD = do_GET

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    e = etat()
    try:
        assurer_logos()
        ecrire_bug()
    except OSError:
        pass
    threading.Thread(target=boucle_bug, daemon=True).start()
    if e["url"] and lire("canal"):  # après une mise à jour du script : la configuration du flux reprend les réglages de la nouvelle version
        try:
            ecrire_env(lire("canal"), e["url"], e["transcode"] or "audio")
        except Exception:
            pass
    if e["url"] and (not e["surdemande"] or e.get("archive")):  # après redémarrage : reprendre aussi l'enregistrement
        try:
            appliquer(e["url"], e["surdemande"], e["transcode"] or "audio", e.get("archive"))
        except Exception:
            pass
    threading.Thread(target=couper_les_inactifs, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", 8099), Demande).serve_forever()
PYTHON
  chmod 755 "$DEMANDE_BIN"
  cat > "$DEMANDE_UNITE" <<UNIT
[Unit]
Description=Démarrage des flux en direct à la demande
After=network.target

[Service]
ExecStart=$DEMANDE_BIN
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable --now relais-live-demande >/dev/null 2>&1
  systemctl restart relais-live-demande
}

# Mode « tout convertir » : police et logo du logo incrusté dans la vidéo.
installer_incrustation() {
  DEBIAN_FRONTEND=noninteractive apt-get install -y fonts-dejavu-core >/dev/null 2>&1 || echo "!! Police introuvable (fonts-dejavu-core) : le mode « tout convertir » fonctionnera sans le logo."
  mkdir -p "$BUG_DIR"; chmod 755 "$BUG_DIR"
  base64 -d > "$BUG_DIR/logo.png" <<'LOGO'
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
LOGO
  chmod 644 "$BUG_DIR/logo.png"
  local filtres; filtres="$(ffmpeg -hide_banner -filters 2>/dev/null || true)"
  if [[ "$filtres" == *" drawtext "* ]]; then echo "ffmpeg : logo et pointage incrustés disponibles (mode « tout convertir »)."
  else echo "!! Ce ffmpeg n'a pas le filtre drawtext (libfreetype) : le mode « tout convertir » fonctionnera sans le logo."; fi
}

afficher_proxy() {
  [ -f "$CONF_DIR/proxy" ] || return 0
  echo ""
  echo "=== Réglage de ton proxy (Nginx Proxy Manager) ==="
  echo "Proxy Hosts > Add Proxy Host :"
  echo "  • Domain Names   : $(domaine)"
  echo "  • Scheme         : http"
  echo "  • Forward Host   : l'adresse de CE serveur, vue depuis ton proxy (ex. 192.168.x.x ou son IP)"
  echo "  • Forward Port   : $(lire_port port_http 8080)"
  echo "  • Cache Assets : désactivé · Block Common Exploits : au choix · Websockets : inutile"
  echo "  • Onglet SSL     : demande un certificat (Request a new SSL Certificate) et coche Force SSL"
  echo "  • Onglet Advanced (si le premier spectateur attend trop) : proxy_read_timeout 60s;"
  echo "  Si ce serveur et le proxy sont sur des machines différentes, autorise le port $(lire_port port_http 8080) dans le pare-feu de ce serveur, pour l'adresse du proxy seulement."
}

afficher_infos() {
  local d c; d="$(domaine)"; c="$(cat "$CONF_DIR/canal" 2>/dev/null || true)"
  echo ""
  echo "=== À copier dans le site : Admin > Direct > Relais ==="
  echo "Adresse de contrôle : $(base_url)/controle"
  echo "Secret              : $(cat "$CONF_DIR/secret" 2>/dev/null || echo '(introuvable)')"
  echo "Adresse du flux     : $(base_url)/live/$c/index.m3u8"
  echo "(Garde le secret pour toi : il permet de commander le relais.)"
  afficher_proxy
}

ajouter_flux() { # ajouter_flux NOM URL
  local nom="$1" url="$2"
  nom_valide "$nom" || { echo "Nom invalide « $nom » : lettres minuscules, chiffres et tirets seulement (ex. salle2)."; return 1; }
  url_valide "$url" || return 1
  [ -f "$UNITE" ] || ecrire_unite
  mkdir -p "$DOSSIER_WEB/$nom" "$CONF_DIR"
  chown -R www-data:www-data "$DOSSIER_WEB/$nom"
  # Les options de reconnexion ne valent que pour les flux http(s). L'adresse est gardée lisible par root seulement : elle peut contenir un jeton.
  local reco=""
  case "$url" in http://*|https://*) reco="-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 10";; esac
  ( umask 077; printf 'STREAM_URL=%s\nRECO=%s\nCODEC=-map 0:v:0 -map 0:a:0? -c:v copy -c:a aac -b:a 128k -ac 2\n' "$url" "$reco" > "$CONF_DIR/$nom.env" )
  # Pas de démarrage ici : le flux se connecte à la première demande d'un lecteur.
  systemctl stop "relais-live@$nom" 2>/dev/null || true
  echo "Flux « $nom » prêt (se connecte à la demande) : $(base_url)/live/$nom/index.m3u8"
}

lister_flux() {
  local trouve=0
  for f in "$CONF_DIR"/*.env; do
    [ -e "$f" ] || continue
    trouve=1
    local nom etat; nom="$(basename "$f" .env)"
    if systemctl is-active --quiet "relais-live@$nom"; then etat="connecté (quelqu'un regarde)"; else etat="en veille (se connecte à la demande)"; fi
    local lib="$nom"; [ "$nom" = "$(cat "$CONF_DIR/canal" 2>/dev/null || true)" ] && lib="canal du site"
    echo "$lib : $etat → $(base_url)/live/$nom/index.m3u8"
  done
  [ "$trouve" = 1 ] || echo "Aucun flux connecté en ce moment (le canal du site apparaît ici pendant une diffusion)."
}

case "${1:-}" in
  --ajouter)
    [ $# -eq 3 ] || { echo "Utilisation : $0 --ajouter NOM URL"; exit 1; }
    [ -n "$(domaine)" ] || { echo "Le relais n'est pas encore installé : lance d'abord « sudo bash $0 »."; exit 1; }
    ajouter_flux "$2" "$3"; exit $? ;;
  --retirer)
    [ $# -eq 2 ] || { echo "Utilisation : $0 --retirer NOM"; exit 1; }
    nom_valide "$2" || { echo "Nom invalide."; exit 1; }
    systemctl stop "relais-live@$2" 2>/dev/null || true
    rm -rf "$CONF_DIR/$2.env" "$DOSSIER_WEB/$2"
    echo "Flux « $2 » retiré."; exit 0 ;;
  --lister) lister_flux; exit 0 ;;
  --infos) afficher_infos; exit 0 ;;
  --mettre-a-jour)
    [ -n "$(domaine)" ] || { echo "Le relais n'est pas encore installé : lance d'abord « sudo bash $0 »."; exit 1; }
    apt-get update -y >/dev/null 2>&1 || true
    installer_incrustation
    ecrire_unite
    systemctl daemon-reload
    ecrire_service_demande   # redémarre le service du relais : il remet à jour la configuration du flux en cours avec les réglages de cette version
    # Ancienne limite de 8 ko sur /controle/ : trop petite pour le pointage avec les logos des équipes.
    if [ -f "$CONF_NGINX" ] && grep -q 'client_max_body_size 8k;' "$CONF_NGINX"; then
      sed -i 's/client_max_body_size 8k;/client_max_body_size 128k;/' "$CONF_NGINX"
      nginx -t >/dev/null 2>&1 && systemctl reload nginx || true
    fi
    sleep 2
    systemctl try-restart "relais-live@*" 2>/dev/null || true   # un direct en cours reprend avec une courte coupure
    echo "Relais mis à jour."; exit 0 ;;
  --desinstaller)
    for f in "$CONF_DIR"/*.env; do [ -e "$f" ] && systemctl stop "relais-live@$(basename "$f" .env)" 2>/dev/null || true; done
    systemctl disable --now relais-live-demande 2>/dev/null || true
    rm -f "$UNITE" "$DEMANDE_UNITE" "$DEMANDE_BIN" "$CONF_NGINX"; rm -rf "$CONF_DIR" "$DOSSIER_WEB" "$BUG_DIR"
    systemctl daemon-reload; systemctl reload nginx 2>/dev/null || true
    echo "Relais désinstallé (ffmpeg, nginx et le certificat HTTPS sont laissés en place)."; exit 0 ;;
  "") ;;
  *) echo "Option inconnue : $1 (voir l'en-tête du script)"; exit 1 ;;
esac

demander() { # demander "Question" VARIABLE [défaut]
  local question="$1" var="$2" defaut="${3:-}" reponse=""
  if [ -n "${!var:-}" ]; then return; fi
  if [ -n "$defaut" ]; then read -r -p "$question [$defaut] : " reponse || true; reponse="${reponse:-$defaut}"
  else read -r -p "$question : " reponse || true; fi
  printf -v "$var" '%s' "$reponse"
}

echo "=== Relais de diffusion en direct (à la demande) ==="

# 1. Tailscale (facultatif) : relie ce serveur à ta maison sans ouvrir de port sur ton routeur.
if ! command -v tailscale >/dev/null 2>&1; then
  demander "Installer Tailscale pour joindre ton Dispatcharr sans ouvrir de port ? (o/n)" TAILSCALE "o"
  if [ "${TAILSCALE,,}" = "o" ]; then
    curl -fsSL https://tailscale.com/install.sh | sh
    echo ""
    echo ">>> Ouvre le lien affiché ci-dessous pour autoriser ce serveur (mêmes comptes que la machine de chez toi)."
    tailscale up
    echo ">>> Pour la machine de Dispatcharr, utilise son adresse Tailscale (100.x.y.z) : visible avec « tailscale status »."
  fi
fi

echo ""
demander "Nom de domaine de ce relais (ex. relais.exemple.com, qui doit déjà pointer vers ce serveur)" DOMAINE
if [ -z "${PROXY:-}" ] && [ -z "${DNS_CF:-}" ]; then
  echo ""
  echo "Comment le HTTPS (le cadenas) doit-il être assuré ?"
  echo "  1) Ce relais obtient lui-même son certificat : il faut que les ports 80 et 443 de ce serveur soient libres."
  echo "  2) Un proxy placé devant ce relais s'en charge (ex. Nginx Proxy Manager)."
  echo "  3) Ce relais obtient son certificat par le DNS de Cloudflare : pour un serveur dont les ports 80 et 443 sont déjà pris (le relais sert alors le HTTPS sur un autre port, ex. 8443)."
  read -r -p "Ton choix [1] : " CHOIX || CHOIX=1
  case "${CHOIX:-1}" in 2) PROXY=o;; 3) DNS_CF=o;; esac
fi
PROXY="${PROXY:-n}"; DNS_CF="${DNS_CF:-n}"
if [ "${PROXY,,}" != "o" ]; then demander "Courriel pour le certificat HTTPS (avis d'expiration seulement)" COURRIEL; fi
[ -n "$DOMAINE" ] || { echo "Il faut un nom de domaine."; exit 1; }

# Ports : 80 et 443 par défaut. Si un autre programme (Apache, un autre proxy, un conteneur…) les utilise déjà, le script le signale et on en choisit d'autres.
choisir_port() { # choisir_port "Question" VARIABLE défaut
  local question="$1" var="$2" defaut="$3" rep=""
  if [ -n "${!var:-}" ]; then return; fi
  while true; do
    local qui; qui="$(port_occupe "$defaut" | head -n1)"
    if [ -n "$qui" ]; then echo "   Le port $defaut est déjà utilisé par : $(echo "$qui" | sed -E 's/.*users:\(\("?([^",)]*).*/\1/')"; fi
    read -r -p "$question [$defaut] : " rep || { echo "Pas de réponse : arrêt."; exit 1; }
    rep="${rep:-$defaut}"
    [[ "$rep" =~ ^[0-9]+$ ]] && [ "$rep" -ge 1 ] && [ "$rep" -le 65535 ] || { echo "   Un numéro de port entre 1 et 65535, s'il te plaît."; continue; }
    if [ -n "$(port_occupe "$rep")" ]; then echo "   Le port $rep est déjà utilisé : choisis-en un autre."; case "$rep" in 80) defaut=8080;; 443) defaut=8443;; *) defaut="$((rep+1))";; esac; continue; fi
    printf -v "$var" '%s' "$rep"; return
  done
}
echo ""
mkdir -p "$CONF_DIR"
if [ "${PROXY,,}" = "o" ]; then
  # Le proxy s'occupe du HTTPS et du domaine : le relais écoute seulement en HTTP, sur un port libre que le proxy utilisera.
  choisir_port "Port sur lequel ce relais écoute (ton proxy y enverra le domaine)" PORT_HTTP 8080
  PORT_HTTPS=443; : > "$CONF_DIR/proxy"
elif [ "${DNS_CF,,}" = "o" ]; then
  rm -f "$CONF_DIR/proxy"
  choisir_port "Port HTTPS de ce relais (les ports 80 et 443 sont pris : 8443 par exemple)" PORT_HTTPS 8443
  PORT_HTTP=80  # non utilisé : le relais n'écoute qu'en HTTPS
else
  rm -f "$CONF_DIR/proxy"
  choisir_port "Port HTTP (80 recommandé : nécessaire pour obtenir le certificat HTTPS)" PORT_HTTP 80
  if [ "$PORT_HTTP" = 80 ]; then choisir_port "Port HTTPS" PORT_HTTPS 443; else PORT_HTTPS=443; fi
fi
printf '%s' "$PORT_HTTP" > "$CONF_DIR/port_http"; printf '%s' "$PORT_HTTPS" > "$CONF_DIR/port_https"

# 2. Programmes nécessaires.
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
PAQUETS="ffmpeg nginx python3 curl openssl"
[ "${PROXY,,}" = "o" ] || PAQUETS="$PAQUETS certbot python3-certbot-nginx"
if [ "${DNS_CF,,}" = "o" ]; then PAQUETS="$PAQUETS python3-certbot-dns-cloudflare"; fi
apt-get install -y $PAQUETS

# La conversion à la volée (Admin > Direct > Compatibilité navigateur) demande ces deux encodeurs de ffmpeg : on vérifie qu'ils sont là.
ENCODEURS="$(ffmpeg -hide_banner -encoders 2>/dev/null || true)"
if echo "$ENCODEURS" | grep -q libx264 && echo "$ENCODEURS" | grep -qE ' aac '; then
  echo "ffmpeg : conversion H.264 + AAC disponible ($(nproc) cœur(s) de processeur sur ce serveur)."
else
  echo "!! Ce ffmpeg ne contient pas tous les encodeurs nécessaires à la conversion (libx264 ou aac) : la copie directe fonctionnera, pas la conversion."
fi

# Certificat par le DNS de Cloudflare (aucun port à ouvrir) : le jeton ne sert qu'à modifier les enregistrements DNS de ta zone.
if [ "${DNS_CF,,}" = "o" ]; then
  echo ""
  echo "=== Jeton d'API Cloudflare ==="
  echo "Crée-le sur https://dash.cloudflare.com/profile/api-tokens > Create Token > modèle « Edit zone DNS » > Zone Resources : ta zone (ex. seeduction.org)."
  echo "Il ne donne accès qu'au DNS de cette zone. Il est gardé sur ce serveur seulement (fichier lisible par root)."
  if [ -z "${CF_TOKEN:-}" ]; then read -r -s -p "Jeton d'API Cloudflare (invisible pendant la saisie) : " CF_TOKEN || true; echo; fi
  [ -n "${CF_TOKEN:-}" ] || { echo "Il faut le jeton."; exit 1; }
  ( umask 077; printf 'dns_cloudflare_api_token = %s\n' "$CF_TOKEN" > "$CONF_DIR/cloudflare.ini" )
  if ! certbot certonly --dns-cloudflare --dns-cloudflare-credentials "$CONF_DIR/cloudflare.ini" --dns-cloudflare-propagation-seconds 30 \
      -d "$DOMAINE" --non-interactive --agree-tos -m "${COURRIEL:-admin@$DOMAINE}" --deploy-hook "systemctl reload nginx || true"; then
    echo "!! Certificat refusé : vérifie le jeton (permission « Zone > DNS > Edit » sur la bonne zone) et que le domaine $DOMAINE appartient bien à cette zone."
    exit 1
  fi
fi

# 3. Dossier de diffusion + page de test (lecteur dans le navigateur : /?flux=NOM). La page attend patiemment le démarrage du flux.
mkdir -p "$DOSSIER_WEB" "$CONF_DIR" "$BUG_DIR/archives"
chmod 755 "$BUG_DIR" "$BUG_DIR/archives"
printf '%s' "$DOMAINE" > "$CONF_DIR/domaine"
cat > "$DOSSIER_WEB/index.html" <<'HTML'
<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Direct</title>
<style>body{margin:0;background:#000;display:grid;place-items:center;min-height:100vh;font-family:sans-serif;color:#ccc}video{width:100%;max-height:100vh}</style></head>
<body><video id="v" controls autoplay muted playsinline></video><script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js"></script>
<script>const nom=(new URLSearchParams(location.search).get('flux')||'').replace(/[^a-z0-9-]/g,'')||'event';
const v=document.getElementById('v'),src='/live/'+nom+'/index.m3u8';
if(v.canPlayType('application/vnd.apple.mpegurl')){v.src=src}else if(window.Hls&&Hls.isSupported()){const h=new Hls({liveSyncDuration:24,liveMaxLatencyDuration:60,manifestLoadingTimeOut:30000,manifestLoadingMaxRetry:6,manifestLoadingRetryDelay:2000});h.loadSource(src);h.attachMedia(v)}</script></body></html>
HTML

# Secret de commande (que le site utilise) et nom secret du canal du site : créés une fois, conservés aux réinstallations.
[ -s "$CONF_DIR/secret" ] || ( umask 077; openssl rand -hex 24 > "$CONF_DIR/secret" )
[ -s "$CONF_DIR/canal" ] || openssl rand -hex 10 > "$CONF_DIR/canal"

# 4. Le service de démarrage à la demande.
installer_incrustation
ecrire_service_demande
# Toujours réécrite : une unité posée par une ancienne version du script garderait sa vieille commande ffmpeg (ex. sans $CODEC, donc sans conversion).
ecrire_unite

# 5. Nginx : la liste de lecture (index.m3u8) passe par le service de démarrage à la demande ; les petits morceaux vidéo sont servis directement, sans cache.
cat > "$CONF_NGINX" <<'NGINX'
server {
    listen @PORT_HTTP@;
    server_name @DOMAINE@;
    root @WEB@;

    location /controle/ {
        proxy_pass http://127.0.0.1:8099;
        client_max_body_size 128k;
        proxy_read_timeout 20s;
    }

    location ~ ^/live/[a-z0-9-]+/index\.m3u8$ {
        proxy_pass http://127.0.0.1:8099;
        proxy_read_timeout 40s;
        add_header Cache-Control "no-cache" always;
        add_header Access-Control-Allow-Origin "*" always;
    }

    location /live/ {
        alias @WEB@/;
        add_header Cache-Control "no-cache";
        add_header Access-Control-Allow-Origin "*";
        types { application/vnd.apple.mpegurl m3u8; video/mp2t ts; }
    }

    location /archives/ {
        alias /var/lib/relais-live/archives/;
        add_header Cache-Control "no-cache";
        add_header Access-Control-Allow-Origin "*";
        types { application/vnd.apple.mpegurl m3u8; video/mp2t ts; }
    }
}
NGINX
if [ "${DNS_CF,,}" = "o" ]; then
  sed -i 's#    listen @PORT_HTTP@;#    listen @PORT_HTTPS@ ssl;\n    ssl_certificate /etc/letsencrypt/live/@DOMAINE@/fullchain.pem;\n    ssl_certificate_key /etc/letsencrypt/live/@DOMAINE@/privkey.pem;#' "$CONF_NGINX"
fi
sed -i "s#@DOMAINE@#$DOMAINE#g; s#@WEB@#$DOSSIER_WEB#g; s#@PORT_HTTP@#$PORT_HTTP#g; s#@PORT_HTTPS@#$PORT_HTTPS#g" "$CONF_NGINX"
# Le site par défaut D'ORIGINE de nginx (la page « Welcome to nginx ») écoute aussi sur le port 80 : il empêcherait nginx de démarrer si un autre programme l'occupe, on ne le retire que dans
# ce cas. Un site par défaut personnalisé (seedbox Swizzin : panneau, qBittorrent, etc.) n'est jamais touché.
if [ -e /etc/nginx/sites-enabled/default ] && grep -qs 'index.nginx-debian.html' /etc/nginx/sites-enabled/default && [ -n "$(port_occupe 80)" ]; then rm -f /etc/nginx/sites-enabled/default; fi
nginx -t
# Nginx doit tourner (un « reload » échoue s'il est arrêté, par exemple parce qu'un autre programme occupe déjà le port 80).
systemctl enable nginx >/dev/null 2>&1 || true
if systemctl is-active --quiet nginx; then
  systemctl reload nginx
elif ! systemctl start nginx; then
  echo ""
  echo "!! Nginx n'a pas pu démarrer. Cause la plus fréquente : un autre programme utilise déjà le port 80 ou 443."
  echo "   Qui occupe le port 80 :"
  ss -ltnp 2>/dev/null | grep -E ':(80|443)\s' || echo "   (rien trouvé : regarde le détail avec « journalctl -xeu nginx »)"
  echo "   Détail de l'erreur :"
  journalctl -u nginx --no-pager -n 8 2>/dev/null || true
  echo "   Arrête ou déplace l'autre programme (ex. « systemctl disable --now apache2 »), puis relance ce script : il reprend là où il s'est arrêté."
  exit 1
fi

# 6. HTTPS (si le nom de domaine pointe déjà vers ce serveur ; sinon on continue en HTTP).
if [ "${PROXY,,}" = "o" ]; then
  echo "Mode proxy : aucun certificat à demander ici, ton proxy s'en charge."
elif [ "${DNS_CF,,}" = "o" ]; then
  echo "Certificat obtenu par le DNS de Cloudflare (renouvelé automatiquement). Le relais répond en HTTPS sur le port $PORT_HTTPS."
  echo "À faire : (1) dans Cloudflare > DNS, l'enregistrement $DOMAINE doit pointer vers l'adresse de CE serveur, en « DNS seulement » (nuage gris) ;"
  echo "          (2) ouvrir le port $PORT_HTTPS dans le pare-feu de ce serveur et, s'il y en a un, dans le panneau de ton hébergeur."
elif [ "$PORT_HTTP" = 80 ]; then
  if ! certbot --nginx -d "$DOMAINE" --non-interactive --agree-tos -m "${COURRIEL:-admin@$DOMAINE}" --redirect --https-port "$PORT_HTTPS"; then
    echo "!! Le certificat HTTPS n'a pas pu être obtenu (le nom de domaine pointe-t-il vers ce serveur ?). Relance « certbot --nginx -d $DOMAINE --https-port $PORT_HTTPS » plus tard."
  fi
else
  echo ""
  echo "!! Le port HTTP choisi n'est pas 80 : le certificat HTTPS ne peut pas être obtenu ici (la vérification se fait obligatoirement sur le port 80)."
  echo "   Le relais répond en HTTP sur le port $PORT_HTTP. Les navigateurs bloquent une vidéo HTTP dans un site HTTPS : il faut donc mettre devant lui un proxy HTTPS"
  echo "   (le proxy qui occupe déjà le port 80/443, par exemple Nginx Proxy Manager) qui envoie le domaine $DOMAINE vers http://ADRESSE-DE-CE-SERVEUR:$PORT_HTTP (sans mise en cache et avec un délai de réponse d'au moins 40 s)."
fi

# 7. Les flux (tes podcasts) s'ajoutent dans le site, Admin > Direct : rien à saisir ici. (Flux manuels facultatifs : --ajouter NOM URL, ou STREAM_URL=… à l'installation.)
if [ -n "${STREAM_URL:-}" ]; then ajouter_flux "${NOM_FLUX:-event}" "$STREAM_URL"; fi

echo ""
echo "=== Terminé ==="
lister_flux
afficher_infos
echo ""
echo "Compatibilité navigateur : le son est converti en AAC stéréo par défaut (image copiée sans réencodage) ; réglable dans Admin > Direct."
echo "Les diffusions planifiées sont enregistrées automatiquement, même sans spectateur. Les archives restent sur ce serveur relais."
echo "Les flux manuels restent à la demande : ils se coupent environ une minute après le départ du dernier spectateur."
echo "Page de test d'un flux manuel : $(base_url)/?flux=NOM  (compte quelques secondes avant que l'image apparaisse la première fois)"
echo "Pour ajouter un flux plus tard : sudo bash $0 --ajouter NOM URL"

def couper_les_inactifs():
    while True:
        time.sleep(10)
        for n, t in list(last.items()):
            if n == lire("canal") and not etat()["surdemande"]:
                last.pop(n, None)  # mode continu : jamais coupé faute de spectateurs
                continue
            if time.time() - t > IDLE:
                with verrou(n):
                    if time.time() - last.get(n, 0) > IDLE:
                        systemctl("stop", "relais-live@" + n)
                        vider(n)
                        last.pop(n, None)


class Demande(BaseHTTPRequestHandler):
    def repondre(self, code, corps, type_="text/plain; charset=utf-8", extra=None):
        if isinstance(corps, (dict, list)):
            corps, type_ = json.dumps(corps).encode(), "application/json"
        elif isinstance(corps, str):
            corps = corps.encode()
        self.send_response(code)
        self.send_header("Content-Type", type_)
        self.send_header("Content-Length", str(len(corps)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(corps)

    def autorise(self):
        s = lire("secret")
        fourni = self.headers.get("Authorization", "")
        return bool(s) and hmac.compare_digest(fourni.encode(), ("Bearer " + s).encode())

    def controle(self):
        if not self.autorise():
            return self.repondre(401, "Secret refuse")
        chemin = self.path.split("?")[0]
        if self.command == "GET" and chemin == "/controle/etat":
            n, e = lire("canal"), etat()
            d = last.get(n)
            return self.repondre(200, {"canal": bool(n), "configure": bool(e["url"]), "surdemande": e["surdemande"], "transcode": e["transcode"] or "audio", "logo": logo_actif(), "actif": bool(n) and actif(n), "derniere_demande_il_y_a": None if d is None else int(time.time() - d)})
        if self.command == "PUT" and chemin == "/controle/bug":
            longueur = int(self.headers.get("Content-Length") or 0)
            if longueur > 100000:
                return self.repondre(413, "Trop gros")
            try:
                changed = recevoir_bug(json.loads(self.rfile.read(longueur) or b"{}"))
            except (ValueError, AttributeError, TypeError):
                return self.repondre(400, "JSON invalide")
            try:
                ecrire_bug()
            except OSError:
                pass
            # Un logo d'équipe a changé (nouveau match) : ffmpeg doit être relancé pour le lire. Arrêté, il le lira simplement en démarrant.
            if changed:
                n = lire("canal")
                logos_a_relire[0] = bool(n) and actif(n)
                relancer_pour_logos()
            return self.repondre(200, {"ok": True, "logo": logo_actif()})
        if self.command == "PUT" and chemin == "/controle/source":
            longueur = int(self.headers.get("Content-Length") or 0)
            if longueur > 4096:
                return self.repondre(413, "Trop gros")
            try:
                corps = json.loads(self.rfile.read(longueur) or b"{}")
                url, surdemande, transcode = corps.get("url"), bool(corps.get("onDemand", True)), corps.get("transcode", "audio")
            except (ValueError, AttributeError):
                return self.repondre(400, "JSON invalide")
            if transcode not in CODECS:
                return self.repondre(400, "Mode de conversion inconnu")
            if url is not None and (not isinstance(url, str) or len(url) > 1000 or not URL_OK.match(url)):
                return self.repondre(400, "Adresse de flux invalide")
            try:
                appliquer(url, surdemande, transcode)
            except ValueError as e:
                return self.repondre(409, str(e))
            return self.repondre(200, {"ok": True, "diffusion": bool(url)})
        self.repondre(404, "Inconnu")

    def do_PUT(self):
        if self.path.startswith("/controle/"):
            return self.controle()
        self.repondre(404, "Inconnu")

    def do_GET(self):
        if self.path.startswith("/controle/"):
            return self.controle()
        m = CHEMIN.match(self.path.split("?")[0])
        if not m or not os.path.exists(os.path.join(CONF, m.group(1) + ".env")):
            return self.repondre(404, "Aucune diffusion en cours")
        n = m.group(1)
        continu = n == lire("canal") and not etat()["surdemande"]
        if not continu:
            last[n] = time.time()
        demarrer(n)  # sans effet si déjà connecté (en mode continu : reprend aussi après un redémarrage du serveur)
        fichier, fin = os.path.join(WEB, n, "index.m3u8"), time.time() + WAIT
        while time.time() < fin:
            if os.path.exists(fichier) and actif(n):
                try:
                    data = open(fichier, "rb").read()
                except OSError:
                    data = b""
                if data:
                    if not continu:
                        last[n] = time.time()
                    return self.repondre(200, data, "application/vnd.apple.mpegurl")
            time.sleep(0.5)
        self.repondre(503, "Flux en cours de demarrage", extra={"Retry-After": "3"})

    do_HEAD = do_GET

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    e = etat()
    try:
        assurer_logos()
        ecrire_bug()
    except OSError:
        pass
    threading.Thread(target=boucle_bug, daemon=True).start()
    if e["url"] and lire("canal"):  # après une mise à jour du script : la configuration du flux reprend les réglages de la nouvelle version
        try:
            ecrire_env(lire("canal"), e["url"], e["transcode"] or "audio")
        except Exception:
            pass
    if e["url"] and not e["surdemande"]:  # après un redémarrage du serveur : on reprend le direct en cours
        try:
            appliquer(e["url"], False, e["transcode"] or "audio")
        except Exception:
            pass
    threading.Thread(target=couper_les_inactifs, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", 8099), Demande).serve_forever()
PYTHON
  chmod 755 "$DEMANDE_BIN"
  cat > "$DEMANDE_UNITE" <<UNIT
[Unit]
Description=Démarrage des flux en direct à la demande
After=network.target

[Service]
ExecStart=$DEMANDE_BIN
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
  systemctl daemon-reload
  systemctl enable --now relais-live-demande >/dev/null 2>&1
  systemctl restart relais-live-demande
}

# Mode « tout convertir » : police et logo du logo incrusté dans la vidéo.
installer_incrustation() {
  DEBIAN_FRONTEND=noninteractive apt-get install -y fonts-dejavu-core >/dev/null 2>&1 || echo "!! Police introuvable (fonts-dejavu-core) : le mode « tout convertir » fonctionnera sans le logo."
  mkdir -p "$BUG_DIR"; chmod 755 "$BUG_DIR"
  base64 -d > "$BUG_DIR/logo.png" <<'LOGO'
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
LOGO
  chmod 644 "$BUG_DIR/logo.png"
  local filtres; filtres="$(ffmpeg -hide_banner -filters 2>/dev/null || true)"
  if [[ "$filtres" == *" drawtext "* ]]; then echo "ffmpeg : logo et pointage incrustés disponibles (mode « tout convertir »)."
  else echo "!! Ce ffmpeg n'a pas le filtre drawtext (libfreetype) : le mode « tout convertir » fonctionnera sans le logo."; fi
}

afficher_proxy() {
  [ -f "$CONF_DIR/proxy" ] || return 0
  echo ""
  echo "=== Réglage de ton proxy (Nginx Proxy Manager) ==="
  echo "Proxy Hosts > Add Proxy Host :"
  echo "  • Domain Names   : $(domaine)"
  echo "  • Scheme         : http"
  echo "  • Forward Host   : l'adresse de CE serveur, vue depuis ton proxy (ex. 192.168.x.x ou son IP)"
  echo "  • Forward Port   : $(lire_port port_http 8080)"
  echo "  • Cache Assets : désactivé · Block Common Exploits : au choix · Websockets : inutile"
  echo "  • Onglet SSL     : demande un certificat (Request a new SSL Certificate) et coche Force SSL"
  echo "  • Onglet Advanced (si le premier spectateur attend trop) : proxy_read_timeout 60s;"
  echo "  Si ce serveur et le proxy sont sur des machines différentes, autorise le port $(lire_port port_http 8080) dans le pare-feu de ce serveur, pour l'adresse du proxy seulement."
}

afficher_infos() {
  local d c; d="$(domaine)"; c="$(cat "$CONF_DIR/canal" 2>/dev/null || true)"
  echo ""
  echo "=== À copier dans le site : Admin > Direct > Relais ==="
  echo "Adresse de contrôle : $(base_url)/controle"
  echo "Secret              : $(cat "$CONF_DIR/secret" 2>/dev/null || echo '(introuvable)')"
  echo "Adresse du flux     : $(base_url)/live/$c/index.m3u8"
  echo "(Garde le secret pour toi : il permet de commander le relais.)"
  afficher_proxy
}

ajouter_flux() { # ajouter_flux NOM URL
  local nom="$1" url="$2"
  nom_valide "$nom" || { echo "Nom invalide « $nom » : lettres minuscules, chiffres et tirets seulement (ex. salle2)."; return 1; }
  url_valide "$url" || return 1
  [ -f "$UNITE" ] || ecrire_unite
  mkdir -p "$DOSSIER_WEB/$nom" "$CONF_DIR"
  chown -R www-data:www-data "$DOSSIER_WEB/$nom"
  # Les options de reconnexion ne valent que pour les flux http(s). L'adresse est gardée lisible par root seulement : elle peut contenir un jeton.
  local reco=""
  case "$url" in http://*|https://*) reco="-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 10";; esac
  ( umask 077; printf 'STREAM_URL=%s\nRECO=%s\nCODEC=-map 0:v:0 -map 0:a:0? -c:v copy -c:a aac -b:a 128k -ac 2\n' "$url" "$reco" > "$CONF_DIR/$nom.env" )
  # Pas de démarrage ici : le flux se connecte à la première demande d'un lecteur.
  systemctl stop "relais-live@$nom" 2>/dev/null || true
  echo "Flux « $nom » prêt (se connecte à la demande) : $(base_url)/live/$nom/index.m3u8"
}

lister_flux() {
  local trouve=0
  for f in "$CONF_DIR"/*.env; do
    [ -e "$f" ] || continue
    trouve=1
    local nom etat; nom="$(basename "$f" .env)"
    if systemctl is-active --quiet "relais-live@$nom"; then etat="connecté (quelqu'un regarde)"; else etat="en veille (se connecte à la demande)"; fi
    local lib="$nom"; [ "$nom" = "$(cat "$CONF_DIR/canal" 2>/dev/null || true)" ] && lib="canal du site"
    echo "$lib : $etat → $(base_url)/live/$nom/index.m3u8"
  done
  [ "$trouve" = 1 ] || echo "Aucun flux connecté en ce moment (le canal du site apparaît ici pendant une diffusion)."
}

case "${1:-}" in
  --ajouter)
    [ $# -eq 3 ] || { echo "Utilisation : $0 --ajouter NOM URL"; exit 1; }
    [ -n "$(domaine)" ] || { echo "Le relais n'est pas encore installé : lance d'abord « sudo bash $0 »."; exit 1; }
    ajouter_flux "$2" "$3"; exit $? ;;
  --retirer)
    [ $# -eq 2 ] || { echo "Utilisation : $0 --retirer NOM"; exit 1; }
    nom_valide "$2" || { echo "Nom invalide."; exit 1; }
    systemctl stop "relais-live@$2" 2>/dev/null || true
    rm -rf "$CONF_DIR/$2.env" "$DOSSIER_WEB/$2"
    echo "Flux « $2 » retiré."; exit 0 ;;
  --lister) lister_flux; exit 0 ;;
  --infos) afficher_infos; exit 0 ;;
  --mettre-a-jour)
    [ -n "$(domaine)" ] || { echo "Le relais n'est pas encore installé : lance d'abord « sudo bash $0 »."; exit 1; }
    apt-get update -y >/dev/null 2>&1 || true
    installer_incrustation
    ecrire_unite
    systemctl daemon-reload
    ecrire_service_demande   # redémarre le service du relais : il remet à jour la configuration du flux en cours avec les réglages de cette version
    # Ancienne limite de 8 ko sur /controle/ : trop petite pour le pointage avec les logos des équipes.
    if [ -f "$CONF_NGINX" ] && grep -q 'client_max_body_size 8k;' "$CONF_NGINX"; then
      sed -i 's/client_max_body_size 8k;/client_max_body_size 128k;/' "$CONF_NGINX"
      nginx -t >/dev/null 2>&1 && systemctl reload nginx || true
    fi
    sleep 2
    systemctl try-restart "relais-live@*" 2>/dev/null || true   # un direct en cours reprend avec une courte coupure
    echo "Relais mis à jour."; exit 0 ;;
  --desinstaller)
    for f in "$CONF_DIR"/*.env; do [ -e "$f" ] && systemctl stop "relais-live@$(basename "$f" .env)" 2>/dev/null || true; done
    systemctl disable --now relais-live-demande 2>/dev/null || true
    rm -f "$UNITE" "$DEMANDE_UNITE" "$DEMANDE_BIN" "$CONF_NGINX"; rm -rf "$CONF_DIR" "$DOSSIER_WEB" "$BUG_DIR"
    systemctl daemon-reload; systemctl reload nginx 2>/dev/null || true
    echo "Relais désinstallé (ffmpeg, nginx et le certificat HTTPS sont laissés en place)."; exit 0 ;;
  "") ;;
  *) echo "Option inconnue : $1 (voir l'en-tête du script)"; exit 1 ;;
esac

demander() { # demander "Question" VARIABLE [défaut]
  local question="$1" var="$2" defaut="${3:-}" reponse=""
  if [ -n "${!var:-}" ]; then return; fi
  if [ -n "$defaut" ]; then read -r -p "$question [$defaut] : " reponse || true; reponse="${reponse:-$defaut}"
  else read -r -p "$question : " reponse || true; fi
  printf -v "$var" '%s' "$reponse"
}

echo "=== Relais de diffusion en direct (à la demande) ==="

# 1. Tailscale (facultatif) : relie ce serveur à ta maison sans ouvrir de port sur ton routeur.
if ! command -v tailscale >/dev/null 2>&1; then
  demander "Installer Tailscale pour joindre ton Dispatcharr sans ouvrir de port ? (o/n)" TAILSCALE "o"
  if [ "${TAILSCALE,,}" = "o" ]; then
    curl -fsSL https://tailscale.com/install.sh | sh
    echo ""
    echo ">>> Ouvre le lien affiché ci-dessous pour autoriser ce serveur (mêmes comptes que la machine de chez toi)."
    tailscale up
    echo ">>> Pour la machine de Dispatcharr, utilise son adresse Tailscale (100.x.y.z) : visible avec « tailscale status »."
  fi
fi

echo ""
demander "Nom de domaine de ce relais (ex. relais.exemple.com, qui doit déjà pointer vers ce serveur)" DOMAINE
if [ -z "${PROXY:-}" ] && [ -z "${DNS_CF:-}" ]; then
  echo ""
  echo "Comment le HTTPS (le cadenas) doit-il être assuré ?"
  echo "  1) Ce relais obtient lui-même son certificat : il faut que les ports 80 et 443 de ce serveur soient libres."
  echo "  2) Un proxy placé devant ce relais s'en charge (ex. Nginx Proxy Manager)."
  echo "  3) Ce relais obtient son certificat par le DNS de Cloudflare : pour un serveur dont les ports 80 et 443 sont déjà pris (le relais sert alors le HTTPS sur un autre port, ex. 8443)."
  read -r -p "Ton choix [1] : " CHOIX || CHOIX=1
  case "${CHOIX:-1}" in 2) PROXY=o;; 3) DNS_CF=o;; esac
fi
PROXY="${PROXY:-n}"; DNS_CF="${DNS_CF:-n}"
if [ "${PROXY,,}" != "o" ]; then demander "Courriel pour le certificat HTTPS (avis d'expiration seulement)" COURRIEL; fi
[ -n "$DOMAINE" ] || { echo "Il faut un nom de domaine."; exit 1; }

# Ports : 80 et 443 par défaut. Si un autre programme (Apache, un autre proxy, un conteneur…) les utilise déjà, le script le signale et on en choisit d'autres.
choisir_port() { # choisir_port "Question" VARIABLE défaut
  local question="$1" var="$2" defaut="$3" rep=""
  if [ -n "${!var:-}" ]; then return; fi
  while true; do
    local qui; qui="$(port_occupe "$defaut" | head -n1)"
    if [ -n "$qui" ]; then echo "   Le port $defaut est déjà utilisé par : $(echo "$qui" | sed -E 's/.*users:\(\("?([^",)]*).*/\1/')"; fi
    read -r -p "$question [$defaut] : " rep || { echo "Pas de réponse : arrêt."; exit 1; }
    rep="${rep:-$defaut}"
    [[ "$rep" =~ ^[0-9]+$ ]] && [ "$rep" -ge 1 ] && [ "$rep" -le 65535 ] || { echo "   Un numéro de port entre 1 et 65535, s'il te plaît."; continue; }
    if [ -n "$(port_occupe "$rep")" ]; then echo "   Le port $rep est déjà utilisé : choisis-en un autre."; case "$rep" in 80) defaut=8080;; 443) defaut=8443;; *) defaut="$((rep+1))";; esac; continue; fi
    printf -v "$var" '%s' "$rep"; return
  done
}
echo ""
mkdir -p "$CONF_DIR"
if [ "${PROXY,,}" = "o" ]; then
  # Le proxy s'occupe du HTTPS et du domaine : le relais écoute seulement en HTTP, sur un port libre que le proxy utilisera.
  choisir_port "Port sur lequel ce relais écoute (ton proxy y enverra le domaine)" PORT_HTTP 8080
  PORT_HTTPS=443; : > "$CONF_DIR/proxy"
elif [ "${DNS_CF,,}" = "o" ]; then
  rm -f "$CONF_DIR/proxy"
  choisir_port "Port HTTPS de ce relais (les ports 80 et 443 sont pris : 8443 par exemple)" PORT_HTTPS 8443
  PORT_HTTP=80  # non utilisé : le relais n'écoute qu'en HTTPS
else
  rm -f "$CONF_DIR/proxy"
  choisir_port "Port HTTP (80 recommandé : nécessaire pour obtenir le certificat HTTPS)" PORT_HTTP 80
  if [ "$PORT_HTTP" = 80 ]; then choisir_port "Port HTTPS" PORT_HTTPS 443; else PORT_HTTPS=443; fi
fi
printf '%s' "$PORT_HTTP" > "$CONF_DIR/port_http"; printf '%s' "$PORT_HTTPS" > "$CONF_DIR/port_https"

# 2. Programmes nécessaires.
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
PAQUETS="ffmpeg nginx python3 curl openssl"
[ "${PROXY,,}" = "o" ] || PAQUETS="$PAQUETS certbot python3-certbot-nginx"
if [ "${DNS_CF,,}" = "o" ]; then PAQUETS="$PAQUETS python3-certbot-dns-cloudflare"; fi
apt-get install -y $PAQUETS

# La conversion à la volée (Admin > Direct > Compatibilité navigateur) demande ces deux encodeurs de ffmpeg : on vérifie qu'ils sont là.
ENCODEURS="$(ffmpeg -hide_banner -encoders 2>/dev/null || true)"
if echo "$ENCODEURS" | grep -q libx264 && echo "$ENCODEURS" | grep -qE ' aac '; then
  echo "ffmpeg : conversion H.264 + AAC disponible ($(nproc) cœur(s) de processeur sur ce serveur)."
else
  echo "!! Ce ffmpeg ne contient pas tous les encodeurs nécessaires à la conversion (libx264 ou aac) : la copie directe fonctionnera, pas la conversion."
fi

# Certificat par le DNS de Cloudflare (aucun port à ouvrir) : le jeton ne sert qu'à modifier les enregistrements DNS de ta zone.
if [ "${DNS_CF,,}" = "o" ]; then
  echo ""
  echo "=== Jeton d'API Cloudflare ==="
  echo "Crée-le sur https://dash.cloudflare.com/profile/api-tokens > Create Token > modèle « Edit zone DNS » > Zone Resources : ta zone (ex. seeduction.org)."
  echo "Il ne donne accès qu'au DNS de cette zone. Il est gardé sur ce serveur seulement (fichier lisible par root)."
  if [ -z "${CF_TOKEN:-}" ]; then read -r -s -p "Jeton d'API Cloudflare (invisible pendant la saisie) : " CF_TOKEN || true; echo; fi
  [ -n "${CF_TOKEN:-}" ] || { echo "Il faut le jeton."; exit 1; }
  ( umask 077; printf 'dns_cloudflare_api_token = %s\n' "$CF_TOKEN" > "$CONF_DIR/cloudflare.ini" )
  if ! certbot certonly --dns-cloudflare --dns-cloudflare-credentials "$CONF_DIR/cloudflare.ini" --dns-cloudflare-propagation-seconds 30 \
      -d "$DOMAINE" --non-interactive --agree-tos -m "${COURRIEL:-admin@$DOMAINE}" --deploy-hook "systemctl reload nginx || true"; then
    echo "!! Certificat refusé : vérifie le jeton (permission « Zone > DNS > Edit » sur la bonne zone) et que le domaine $DOMAINE appartient bien à cette zone."
    exit 1
  fi
fi

# 3. Dossier de diffusion + page de test (lecteur dans le navigateur : /?flux=NOM). La page attend patiemment le démarrage du flux.
mkdir -p "$DOSSIER_WEB" "$CONF_DIR"
printf '%s' "$DOMAINE" > "$CONF_DIR/domaine"
cat > "$DOSSIER_WEB/index.html" <<'HTML'
<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Direct</title>
<style>body{margin:0;background:#000;display:grid;place-items:center;min-height:100vh;font-family:sans-serif;color:#ccc}video{width:100%;max-height:100vh}</style></head>
<body><video id="v" controls autoplay muted playsinline></video><script src="https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js"></script>
<script>const nom=(new URLSearchParams(location.search).get('flux')||'').replace(/[^a-z0-9-]/g,'')||'event';
const v=document.getElementById('v'),src='/live/'+nom+'/index.m3u8';
if(v.canPlayType('application/vnd.apple.mpegurl')){v.src=src}else if(window.Hls&&Hls.isSupported()){const h=new Hls({liveSyncDuration:24,liveMaxLatencyDuration:60,manifestLoadingTimeOut:30000,manifestLoadingMaxRetry:6,manifestLoadingRetryDelay:2000});h.loadSource(src);h.attachMedia(v)}</script></body></html>
HTML

# Secret de commande (que le site utilise) et nom secret du canal du site : créés une fois, conservés aux réinstallations.
[ -s "$CONF_DIR/secret" ] || ( umask 077; openssl rand -hex 24 > "$CONF_DIR/secret" )
[ -s "$CONF_DIR/canal" ] || openssl rand -hex 10 > "$CONF_DIR/canal"

# 4. Le service de démarrage à la demande.
installer_incrustation
ecrire_service_demande
# Toujours réécrite : une unité posée par une ancienne version du script garderait sa vieille commande ffmpeg (ex. sans $CODEC, donc sans conversion).
ecrire_unite

# 5. Nginx : la liste de lecture (index.m3u8) passe par le service de démarrage à la demande ; les petits morceaux vidéo sont servis directement, sans cache.
cat > "$CONF_NGINX" <<'NGINX'
server {
    listen @PORT_HTTP@;
    server_name @DOMAINE@;
    root @WEB@;

    location /controle/ {
        proxy_pass http://127.0.0.1:8099;
        client_max_body_size 128k;
        proxy_read_timeout 20s;
    }

    location ~ ^/live/[a-z0-9-]+/index\.m3u8$ {
        proxy_pass http://127.0.0.1:8099;
        proxy_read_timeout 40s;
        add_header Cache-Control "no-cache" always;
        add_header Access-Control-Allow-Origin "*" always;
    }

    location /live/ {
        alias @WEB@/;
        add_header Cache-Control "no-cache";
        add_header Access-Control-Allow-Origin "*";
        types { application/vnd.apple.mpegurl m3u8; video/mp2t ts; }
    }
}
NGINX
if [ "${DNS_CF,,}" = "o" ]; then
  sed -i 's#    listen @PORT_HTTP@;#    listen @PORT_HTTPS@ ssl;\n    ssl_certificate /etc/letsencrypt/live/@DOMAINE@/fullchain.pem;\n    ssl_certificate_key /etc/letsencrypt/live/@DOMAINE@/privkey.pem;#' "$CONF_NGINX"
fi
sed -i "s#@DOMAINE@#$DOMAINE#g; s#@WEB@#$DOSSIER_WEB#g; s#@PORT_HTTP@#$PORT_HTTP#g; s#@PORT_HTTPS@#$PORT_HTTPS#g" "$CONF_NGINX"
# Le site par défaut D'ORIGINE de nginx (la page « Welcome to nginx ») écoute aussi sur le port 80 : il empêcherait nginx de démarrer si un autre programme l'occupe, on ne le retire que dans
# ce cas. Un site par défaut personnalisé (seedbox Swizzin : panneau, qBittorrent, etc.) n'est jamais touché.
if [ -e /etc/nginx/sites-enabled/default ] && grep -qs 'index.nginx-debian.html' /etc/nginx/sites-enabled/default && [ -n "$(port_occupe 80)" ]; then rm -f /etc/nginx/sites-enabled/default; fi
nginx -t
# Nginx doit tourner (un « reload » échoue s'il est arrêté, par exemple parce qu'un autre programme occupe déjà le port 80).
systemctl enable nginx >/dev/null 2>&1 || true
if systemctl is-active --quiet nginx; then
  systemctl reload nginx
elif ! systemctl start nginx; then
  echo ""
  echo "!! Nginx n'a pas pu démarrer. Cause la plus fréquente : un autre programme utilise déjà le port 80 ou 443."
  echo "   Qui occupe le port 80 :"
  ss -ltnp 2>/dev/null | grep -E ':(80|443)\s' || echo "   (rien trouvé : regarde le détail avec « journalctl -xeu nginx »)"
  echo "   Détail de l'erreur :"
  journalctl -u nginx --no-pager -n 8 2>/dev/null || true
  echo "   Arrête ou déplace l'autre programme (ex. « systemctl disable --now apache2 »), puis relance ce script : il reprend là où il s'est arrêté."
  exit 1
fi

# 6. HTTPS (si le nom de domaine pointe déjà vers ce serveur ; sinon on continue en HTTP).
if [ "${PROXY,,}" = "o" ]; then
  echo "Mode proxy : aucun certificat à demander ici, ton proxy s'en charge."
elif [ "${DNS_CF,,}" = "o" ]; then
  echo "Certificat obtenu par le DNS de Cloudflare (renouvelé automatiquement). Le relais répond en HTTPS sur le port $PORT_HTTPS."
  echo "À faire : (1) dans Cloudflare > DNS, l'enregistrement $DOMAINE doit pointer vers l'adresse de CE serveur, en « DNS seulement » (nuage gris) ;"
  echo "          (2) ouvrir le port $PORT_HTTPS dans le pare-feu de ce serveur et, s'il y en a un, dans le panneau de ton hébergeur."
elif [ "$PORT_HTTP" = 80 ]; then
  if ! certbot --nginx -d "$DOMAINE" --non-interactive --agree-tos -m "${COURRIEL:-admin@$DOMAINE}" --redirect --https-port "$PORT_HTTPS"; then
    echo "!! Le certificat HTTPS n'a pas pu être obtenu (le nom de domaine pointe-t-il vers ce serveur ?). Relance « certbot --nginx -d $DOMAINE --https-port $PORT_HTTPS » plus tard."
  fi
else
  echo ""
  echo "!! Le port HTTP choisi n'est pas 80 : le certificat HTTPS ne peut pas être obtenu ici (la vérification se fait obligatoirement sur le port 80)."
  echo "   Le relais répond en HTTP sur le port $PORT_HTTP. Les navigateurs bloquent une vidéo HTTP dans un site HTTPS : il faut donc mettre devant lui un proxy HTTPS"
  echo "   (le proxy qui occupe déjà le port 80/443, par exemple Nginx Proxy Manager) qui envoie le domaine $DOMAINE vers http://ADRESSE-DE-CE-SERVEUR:$PORT_HTTP (sans mise en cache et avec un délai de réponse d'au moins 40 s)."
fi

# 7. Les flux (tes podcasts) s'ajoutent dans le site, Admin > Direct : rien à saisir ici. (Flux manuels facultatifs : --ajouter NOM URL, ou STREAM_URL=… à l'installation.)
if [ -n "${STREAM_URL:-}" ]; then ajouter_flux "${NOM_FLUX:-event}" "$STREAM_URL"; fi

echo ""
echo "=== Terminé ==="
lister_flux
afficher_infos
echo ""
echo "Compatibilité navigateur : le son est converti en AAC stéréo par défaut (image copiée sans réencodage) ; réglable dans Admin > Direct."
echo "Les flux restent en veille : ils se connectent à ton Dispatcharr seulement quand quelqu'un ouvre le lien, et se coupent environ une minute après son départ."
echo "Page de test d'un flux manuel : $(base_url)/?flux=NOM  (compte quelques secondes avant que l'image apparaisse la première fois)"
echo "Pour ajouter un flux plus tard : sudo bash $0 --ajouter NOM URL"