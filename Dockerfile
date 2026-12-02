FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Keep a pristine copy so a fresh persistent volume can be seeded on first boot.
RUN cp -a data /opt/swatted-seed

COPY deploy/docker-entrypoint.sh /usr/local/bin/swatted-entrypoint
RUN chmod +x /usr/local/bin/swatted-entrypoint

EXPOSE 3000
ENTRYPOINT ["swatted-entrypoint"]
