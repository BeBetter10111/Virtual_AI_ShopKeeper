FROM node:22-alpine AS build
WORKDIR /shopkeeper
COPY apps/web/package*.json ./apps/web/
COPY packages/shared-contracts ./packages/shared-contracts
WORKDIR /shopkeeper/apps/web
RUN npm ci
COPY apps/web/ ./
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /shopkeeper/apps/web/dist /usr/share/nginx/html
EXPOSE 80
