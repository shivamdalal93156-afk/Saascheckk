# Dockerfile for SaaSCheck Backend
FROM node:20-alpine

# Set working directory
WORKDIR /app

# Copy package files and install production dependencies
COPY package*.json ./
RUN npm ci --only=production

# Copy source code, database migrations, and scripts
COPY src/ ./src/
COPY database/ ./database/
COPY scripts/ ./scripts/

# Expose port
EXPOSE 5000

# Set default production environment variables
ENV NODE_ENV=production
ENV PORT=5000

# Start server
CMD ["node", "src/app.js"]
