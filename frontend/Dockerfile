FROM node:22-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
# Le build Vite recrée parfois les assets copiés depuis public/ avec un
# umask restrictif (600, root:root) — illisibles par le worker nginx
# (non-root), d'où des 403 aléatoires sur certains fichiers statiques.
RUN chmod -R a+rX /usr/share/nginx/html
# Compression faite une seule fois ici, au niveau maximal (nginx « gzip_static ») : plus de processeur dépensé à recompresser les mêmes fichiers.
RUN find /usr/share/nginx/html -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.webmanifest' \) -size +1k -exec sh -c 'gzip -9 -c "$1" > "$1.gz" && chmod a+r "$1.gz"' _ {} \;
# Configuration générée au démarrage : nginx remplace ${TRACKER_HOST} (et seulement les variables
# TRACKER_*) dans le modèle. Valeur par défaut ci-dessous, surchargée par docker-compose.yml.
ENV TRACKER_HOST=tracker.invalid     NGINX_ENVSUBST_FILTER=^TRACKER_
COPY nginx/site.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/tracker-location.conf /etc/nginx/snippets/tracker-location.conf
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
EXPOSE 80 8081
