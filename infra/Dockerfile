FROM node:20-alpine

WORKDIR /app

# Install curl for the database-aware health check.
RUN apk add --no-cache curl

# Install the exact dependency graph from the committed lockfile.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Run the service without root privileges.
COPY --chown=node:node src/ ./src/
ENV NODE_ENV=production
USER node

EXPOSE 8080

CMD ["node", "src/index.js"]
