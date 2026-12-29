FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json *.mjs ./
COPY weather-districts.json weather-dongs.json travel-airports.json ./
COPY public ./public
COPY extensions/listener-voice ./extensions/listener-voice
# /extensions/*.zip은 요청 시 원본 파일에서 만든다. 서버에 두 폴더가 모두 있어야 DJ가 내려받을 수 있다.
COPY extensions/profile-bridge ./extensions/profile-bridge
COPY extensions/donation-capture ./extensions/donation-capture
RUN mkdir data && chown -R node:node /app
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4310
EXPOSE 4310
# 데이터는 호스트에서 /app/data에 명시적으로 마운트한다. Railway는 VOLUME 명령을 지원하지 않는다.
# Railway에서는 볼륨 검증을 거쳐야만 서버를 시작한다. 일반 Docker 실행 방식은 유지한다.
CMD ["sh", "-c", "if [ -n \"$RAILWAY_SERVICE_ID$RAILWAY_ENVIRONMENT_ID$RADIOMATE_MODE\" ]; then exec node railway-start.mjs; else exec node server.mjs; fi"]
