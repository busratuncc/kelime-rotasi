FROM node:20-alpine
ENV NODE_ENV=production
RUN apk add --no-cache espeak-ng
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY data ./data
COPY public ./public
EXPOSE 3000
CMD ["node", "server/index.js"]
