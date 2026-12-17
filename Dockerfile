# Image unique pour l'API et les workers :
#   API    : CMD par défaut
#   Worker : docker run ... node dist/worker.js
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/assets ./assets
COPY package.json ./
EXPOSE 3001
# prisma est en dependencies (pas devDependencies) : le CLI doit survivre au
# prune pour appliquer les migrations au démarrage. Chemin explicite plutôt
# que npx, pour ne jamais télécharger un Prisma non épinglé au lancement.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/main.js"]
