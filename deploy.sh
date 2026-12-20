#!/usr/bin/env bash
# Seeduction — déploiement incrémental sur le NAS, sans effacer les données ni les .env.
set -euo pipefail
cd "$(dirname "$0")"

usage() {
  cat <<'HELP'
Usage : ./deploy.sh [--only SERVICE[,SERVICE...]] [--full] [--no-cache]
                   [--since COMMIT] [--no-pull] [--dry-run] [--prune]
Sans option : récupère main et ne redéploie que les services concernés.
Premier lancement sans historique : tous les services actifs (cache Docker).
--since COMMIT : initialise l'historique manquant au commit réellement déployé.
--only : force un ou plusieurs services actifs (frontend, backend, postgres,
         db-backup, files-backup, coturn si le profil turn est activé).
--full : force tous les services actifs ; --no-cache : ignore le cache de build.
--dry-run : affiche le plan du HEAD local, sans pull, build ou modification.
--no-pull : conserve le HEAD local ; --prune : nettoyage des images orphelines.
HELP
}

maintenance() {
  "${DC[@]}" exec -T backend node -e "
    fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/system/maintenance', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: process.argv[1], minutes: 20 }) })
      .then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1));
  " "$1" >/dev/null 2>&1
}

cleanup() {
  local code=$?
  if [ "$NOTICE" = 1 ]; then
    maintenance end && echo "→ Message de maintenance retiré." || true
  fi
  if [ -n "$lockdir" ]; then rmdir "$lockdir" 2>/dev/null || true; fi
  if [ "$code" != 0 ]; then echo "✗ Déploiement interrompu ; les services non validés seront repris au prochain lancement." >&2; fi
}

# L'historique est privé à ce clone, dans .git, et non dans les fichiers du projet.
record() {
  printf '%s %s %s\n' "$head" "$rootenv" "$serviceenv" > "$state/$1.tmp"
  mv "$state/$1.tmp" "$state/$1"
}

# Le backend lit déjà le projet monté en lecture seule (/host/project).
# Le journal n'est publié qu'après validation de tous les services concernés.
publish_changelog() {
  local tmp
  tmp=$(mktemp backend/changelog.txt.XXXXXX)
  if { echo "COUNT=$(git rev-list --count HEAD)"; git log -n 400 --pretty=format:'%H%x1f%aI%x1f%s%x1f%b%x1e'; } > "$tmp"; then
    chmod 644 "$tmp"
    mv "$tmp" backend/changelog.txt
  else
    rm -f "$tmp"
    return 1
  fi
}

main() {
  full=0; nocache=0; dry=0; nopull=0; prune=0; since=""
  only=()
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --full) full=1; shift;;
      --no-cache) nocache=1; shift;;
      --dry-run) dry=1; nopull=1; shift;;
      --no-pull) nopull=1; shift;;
      --prune) prune=1; shift;;
      --since) [ "$#" -ge 2 ] && [ -n "$2" ] || { usage; exit 2; }; since="$2"; shift 2;;
      --only) [ "$#" -ge 2 ] && [ -n "$2" ] || { usage; exit 2; }; IFS=',' read -r -a values <<< "$2"; only+=("${values[@]}"); shift 2;;
      -h|--help) usage; exit 0;;
      *) echo "Option inconnue : $1" >&2; usage; exit 2;;
    esac
  done
  if [ "$full" = 1 ] && [ "${#only[@]}" -gt 0 ]; then echo "--full et --only sont incompatibles." >&2; exit 2; fi
  for s in "${only[@]}"; do
    case "$s" in frontend|backend|postgres|db-backup|files-backup|coturn) ;; *) echo "Service inconnu : $s" >&2; exit 2;; esac
  done

  if docker compose version >/dev/null 2>&1; then DC=(docker compose); else DC=(docker-compose); fi
  state=$(git rev-parse --git-path seeduction-deploy)
  NOTICE=0; lockdir=""
  if [ "$dry" = 0 ]; then
    mkdir -p "$state"
    # Évite deux déploiements simultanés (SSH et planificateur Synology).
    if command -v flock >/dev/null 2>&1; then
      exec 9>"$state/lock"
      flock -n 9 || { echo "Un déploiement est déjà en cours."; exit 1; }
    else
      mkdir "$state/lock.d" 2>/dev/null || { echo "Déploiement déjà en cours (ou verrou résiduel : $state/lock.d)." >&2; exit 1; }
      lockdir="$state/lock.d"
    fi
    trap cleanup EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    if [ "$nopull" = 0 ]; then
      [ "$(git symbolic-ref --quiet --short HEAD)" = main ] || { echo "Le déploiement automatique doit être lancé depuis main." >&2; exit 1; }
      echo "→ Récupération des dernières modifications..."
      git pull --ff-only origin main
    fi
  fi

  head=$(git rev-parse HEAD)
  if [ -n "$since" ]; then
    since=$(git rev-parse --verify "$since^{commit}")
    git merge-base --is-ancestor "$since" "$head" || { echo "--since doit être un ancêtre du HEAD actuel." >&2; exit 2; }
  fi
  rootenv=absent; backenv=absent
  if [ -f .env ]; then rootenv=$(git hash-object .env); fi
  if [ -f backend/.env ]; then backenv=$(git hash-object backend/.env); fi

  # Compose lui-même interprète les profils, y compris COMPOSE_PROFILES=turn.
  active=$("${DC[@]}" config --services)
  running=$("${DC[@]}" ps --status running --services)
  services=()
  while IFS= read -r s; do
    [ -z "$s" ] || services+=("$s")
  done <<< "$active"
  [ "${#services[@]}" -gt 0 ] || { echo "Aucun service Docker actif." >&2; exit 1; }
  for s in "${only[@]}"; do
    if ! grep -Fxq "$s" <<< "$active"; then echo "Service inactif : $s (pour coturn, activer COMPOSE_PROFILES=turn)." >&2; exit 2; fi
  done

  selected=(); builds=(); pending=0
  for s in "${services[@]}"; do
    old=""; oldroot=""; oldenv=""; serviceenv="-"
    [ "$s" != backend ] || serviceenv="$backenv"
    if [ -f "$state/$s" ]; then
      read -r old oldroot oldenv < "$state/$s" || true
    elif [ -n "$since" ]; then
      old="$since"; oldroot="$rootenv"; oldenv="$serviceenv"
    fi
    deps=(docker-compose.yml compose.yml compose.yaml docker-compose.yaml docker-compose.override.yml docker-compose.override.yaml compose.override.yml compose.override.yaml)
    case "$s" in
      backend) deps+=(backend);;
      frontend) deps+=(frontend);;
      postgres|db-backup|files-backup|coturn) ;;
      *) echo "Service non répertorié : $s ; mettre à jour deploy.sh avant de poursuivre." >&2; exit 1;;
    esac
    due=0; rebuild=0; select=0
    if [ -z "$old" ] || ! git merge-base --is-ancestor "$old" "$head" 2>/dev/null; then
      due=1; rebuild=1
    elif ! git diff --quiet "$old" "$head" -- "${deps[@]}"; then
      due=1; rebuild=1
    elif [ "$oldroot" != "$rootenv" ] || [ "$oldenv" != "$serviceenv" ]; then
      due=1
    fi
    if ! grep -Fxq "$s" <<< "$running"; then due=1; rebuild=1; fi
    if [ "${#only[@]}" -gt 0 ]; then
      for x in "${only[@]}"; do
        if [ "$s" = "$x" ]; then select=1; rebuild=1; fi
      done
    elif [ "$full" = 1 ]; then select=1; rebuild=1
    elif [ "$due" = 1 ]; then select=1
    fi
    if [ "$select" = 1 ]; then
      selected+=("$s")
      case "$s" in backend|frontend) if [ "$rebuild" = 1 ] || [ "$nocache" = 1 ]; then builds+=("$s"); fi;; esac
    elif [ "$due" = 1 ]; then
      pending=1
    elif [ "$dry" = 0 ]; then
      record "$s"
    fi
  done

  if [ "${#selected[@]}" = 0 ]; then
    echo "✓ Aucun service à redéployer."
  else
    echo "→ Services concernés : ${selected[*]}"
    echo "→ Images à reconstruire : ${builds[*]:-aucune}"
  fi
  [ "$dry" = 0 ] || return 0

  if [ "${#selected[@]}" -gt 0 ]; then
    # Docker/Synology exige des dossiers de sauvegarde présents.
    BK="$(grep -E '^BACKUPS_PATH=' .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '\"' | tr -d "'" || true)"
    BK="${BACKUPS_PATH:-${BK:-backups}}"
    mkdir -p "$BK/db" "$BK/files" "$BK/full"

    if maintenance start; then NOTICE=1; echo "→ Message de maintenance affiché."; fi
    echo "→ Instantané de la base avant la mise à jour..."
    if "${DC[@]}" exec -T backend node -e "
      fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/backup/predeploy', { method: 'POST' })
        .then(async (r) => { const j = await r.json().catch(() => ({})); console.log(j.file || ''); process.exit(r.ok && j.ok ? 0 : 1); }).catch(() => process.exit(1));
    " 2>/dev/null; then echo "✓ Instantané enregistré."; else echo "  (pas d'instantané disponible)"; fi

    if [ "${#builds[@]}" -gt 0 ]; then
      build_flags=()
      [ "$nocache" = 0 ] || build_flags+=(--no-cache)
      "${DC[@]}" build "${build_flags[@]}" "${builds[@]}"
    fi
    # Pas de cascade : un changement frontend ne recrée ni backend ni postgres.
    "${DC[@]}" up -d --no-build --no-deps "${selected[@]}"

    if [[ " ${selected[*]} " == *" backend "* || " ${selected[*]} " == *" postgres "* ]]; then
      echo "→ Attente du backend (démarrage et synchronisation Prisma)..."
      ready=0
      for ((i=0; i<60; i++)); do
        if "${DC[@]}" exec -T backend node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/system/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then ready=1; break; fi
        sleep 3
      done
      [ "$ready" = 1 ] || { echo "Le backend ne répond pas après 3 minutes." >&2; exit 1; }
    fi
    running=$("${DC[@]}" ps --status running --services)
    for s in "${selected[@]}"; do
      grep -Fxq "$s" <<< "$running" || { echo "Le service $s n'est pas démarré." >&2; exit 1; }
    done
    for s in "${selected[@]}"; do
      serviceenv="-"; [ "$s" != backend ] || serviceenv="$backenv"
      record "$s"
    done
  fi

  # Une opération --only partielle ne doit pas annoncer une version pas encore déployée.
  if [ "$pending" = 0 ]; then
    if [ ! -f "$state/published" ] || [ "$(cat "$state/published")" != "$head" ] || [ ! -f backend/changelog.txt ]; then
      publish_changelog
      printf '%s\n' "$head" > "$state/published"
    fi
  else
    echo "→ D'autres services restent à mettre à jour ; journal public inchangé."
  fi
  if [ "$NOTICE" = 1 ] && maintenance end; then NOTICE=0; echo "✓ Message de maintenance retiré."; fi
  if [ "$prune" = 1 ]; then docker image prune -f; fi
  echo "✓ Déploiement terminé : $(git log -1 --oneline)"
}

main "$@"
