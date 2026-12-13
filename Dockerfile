FROM node:22-slim

WORKDIR /app

# Cài dependencies (gồm devDependencies để build Vite)
COPY package.json package-lock.json ./
RUN npm ci

# Copy mã nguồn & build giao diện production vào dist/
COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001

CMD ["npm", "start"]
