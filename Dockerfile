# Builds the whole app from source (no local tools needed) and runs it.
# Used by Render, GitHub Actions (image published to GitHub Container Registry) and docker compose.

# ---- 1. React UI ---------------------------------------------------------
FROM node:20-alpine AS ui
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
# npm can crash behind proxies yet exit 0, so verify the install and retry.
RUN npm config set fetch-retries 5 \
 && for i in 1 2 3; do \
      npm ci --no-audit --no-fund && test -x node_modules/.bin/vite && break; \
      rm -rf node_modules; \
      [ "$i" = 3 ] && exit 1; \
    done
COPY frontend/ ./
# vite writes into ../backend/src/main/resources/static
RUN npm run build

# ---- 2. Spring Boot jar --------------------------------------------------
FROM maven:3.9-eclipse-temurin-21 AS api
WORKDIR /src/backend
COPY backend/pom.xml ./
RUN mvn -B -q dependency:go-offline || true
COPY backend/src ./src
COPY --from=ui /src/backend/src/main/resources/static ./src/main/resources/static
# tests run in GitHub Actions; skipped here to keep image builds fast
RUN mvn -B -q package -DskipTests

# ---- 3. Runtime ------------------------------------------------------------
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN addgroup -S poms && adduser -S poms -G poms \
 && mkdir /data && chown poms:poms /data
COPY --from=api /src/backend/target/po-management-system-1.0.0.jar app.jar
USER poms
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s \
  CMD wget -qO- http://localhost:${PORT:-8080}/actuator/health | grep -q UP || exit 1
# Use up to 75% of the container's memory (works on small 512 MB plans too).
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-XX:+UseSerialGC", "-jar", "/app/app.jar"]
