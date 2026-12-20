FROM node:20-alpine
WORKDIR /app
COPY lan-hub/loop-chat-hub.mjs ./loop-chat-hub.mjs
ENV LOOP_MODE=server \
    PORT=3980 \
    LOOP_DATA_DIR=/data
VOLUME /data
EXPOSE 3980
CMD ["node", "loop-chat-hub.mjs", "--server"]
