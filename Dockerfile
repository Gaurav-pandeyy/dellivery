FROM node:24-bookworm-slim
WORKDIR /srv/dellivery
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY *.js ./
COPY web/ ./web/
COPY test/ ./test/
COPY scripts/ ./scripts/
RUN npm test
ENV HOST=0.0.0.0 PORT=3000
USER node
EXPOSE 3000
HEALTHCHECK CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","server.js"]
