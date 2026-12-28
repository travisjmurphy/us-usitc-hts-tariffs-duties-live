FROM apify/actor-node:22

COPY package*.json tsconfig.json ./
COPY packages ./packages
RUN npm install --include=dev --no-audit --no-fund

COPY . ./
RUN npm run build

CMD ["node", "--experimental-strip-types", "src/main.ts"]
