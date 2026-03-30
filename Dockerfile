FROM node:20-slim

# Install build deps for better-sqlite3
RUN apt-get update && apt-get install -y \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy package files and install dependencies
COPY package.json ./
RUN npm install --omit=dev

# Copy source
COPY src/ ./src/

# Create data directory
RUN mkdir -p /data

# Non-root user for security
RUN useradd -m -u 1001 savah && chown -R savah:savah /app /data
USER savah

EXPOSE 3000

CMD ["node", "src/index.js"]
