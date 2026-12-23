# 기존 PC와 Oracle용 Dockerfile의 실행 방식은 그대로 유지합니다.
FROM node:24-bookworm-slim
WORKDIR /app
# 필요한 실행 파일이 없는 이미지라면 빌드 단계에서 바로 실패시킵니다.
RUN command -v flock && command -v setpriv && command -v mountpoint
COPY package.json *.mjs ./
COPY weather-districts.json weather-dongs.json travel-airports.json ./
COPY public ./public
COPY extensions/listener-voice ./extensions/listener-voice
COPY deploy/render-start.sh ./deploy/render-start.sh
# PORT는 플랫폼에서 주입합니다. 앱 실행 전에 디스크 권한만 설정합니다.
ENV NODE_ENV=production HOST=0.0.0.0
CMD ["sh", "deploy/render-start.sh"]
