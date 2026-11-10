#!/usr/bin/env bash
# Chạy trên EC2 (do .github/workflows/deploy.yml gọi sau khi đã git reset về origin/main).
# Build lại image, nạp lại .env, khởi động lại container, kiểm tra health, rollback nếu hỏng,
# rồi dọn cache Docker để ổ 16 GiB không đầy.
set -euo pipefail

cd "$(dirname "$0")/.."

COMPOSE="docker compose -f docker-compose.prod.yml"
IMAGE=th-proptech-api
HEALTH_URL=http://127.0.0.1:3001/api/v1/health

[ -f .env ] || { echo "Thiếu .env trong $(pwd)"; exit 1; }

# Giữ image đang chạy để rollback
if docker image inspect "$IMAGE:latest" >/dev/null 2>&1; then
  docker tag "$IMAGE:latest" "$IMAGE:prev"
fi

BUILD_ARGS=""
[ -n "${NO_CACHE:-}" ] && BUILD_ARGS="--no-cache"

echo "==> Build image ($(git rev-parse --short HEAD))"
$COMPOSE build $BUILD_ARGS backend

echo "==> Khởi động lại container (nạp lại .env)"
$COMPOSE up -d --force-recreate backend

wait_healthy() {
  for _ in $(seq 1 30); do
    if curl -fsS -m 3 "$HEALTH_URL" >/dev/null 2>&1; then return 0; fi
    sleep 4
  done
  return 1
}

echo "==> Chờ health check"
if wait_healthy; then
  echo "Deploy OK"
else
  echo "Health check lỗi, in log rồi rollback"
  $COMPOSE logs --tail=80 backend || true
  if docker image inspect "$IMAGE:prev" >/dev/null 2>&1; then
    docker tag "$IMAGE:prev" "$IMAGE:latest"
    $COMPOSE up -d --force-recreate --no-build backend
    echo "Đã rollback về image trước"
  fi
  exit 1
fi

echo "==> Dọn image cũ và build cache"
docker image rm "$IMAGE:prev" >/dev/null 2>&1 || true
docker image prune -f
docker builder prune -af
df -h / | tail -1
