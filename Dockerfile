FROM node:20-alpine
WORKDIR /app
COPY . .
EXPOSE 8080 25565
CMD ["node", "minemesh-server/dist/index.js"]
