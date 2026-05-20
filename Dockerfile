FROM node:20-alpine

WORKDIR /app

# Install build deps for native modules used by Hardhat
RUN apk add --no-cache python3 make g++ bash curl

COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund

COPY hardhat.config.ts tsconfig.json ./
COPY contracts ./contracts
COPY scripts ./scripts
COPY test ./test

RUN npx hardhat compile

EXPOSE 8545

ENV SHARED_DIR=/shared
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
