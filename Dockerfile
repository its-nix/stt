FROM node:24-alpine
WORKDIR /app
COPY package.json server.mjs ./
COPY lib ./lib
COPY public ./public
ENV HOST=0.0.0.0 PORT=8097 DATA_DIR=/data NODE_ENV=production
EXPOSE 8097
CMD ["node", "server.mjs"]
