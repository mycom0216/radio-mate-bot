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
VOLUME ["/app/data"]
CMD ["node", "server.mjs"]
