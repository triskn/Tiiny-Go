FROM alpine:3.22.8
# A signed local mirror can also serve these packages in an isolated build.
ARG ALPINE_MIRROR=https://dl-cdn.alpinelinux.org/alpine
RUN printf '%s/v3.22/main\n%s/v3.22/community\n' "$ALPINE_MIRROR" "$ALPINE_MIRROR" > /tmp/repositories \
    && apk add --no-cache --repositories-file /tmp/repositories python3 py3-cryptography py3-jwt ca-certificates-bundle tzdata '!pyc' \
    && rm /tmp/repositories \
    && mkdir -m 0700 /data && chown 10001:10001 /data
WORKDIR /app
COPY code/ code/
COPY vendor/ vendor/
COPY web/ web/
COPY licenses/ licenses/
COPY THIRD_PARTY_NOTICES.md ./
RUN python3 -IB -c "import cryptography, jwt, sqlite3, ssl, hashlib, pathlib; assert hashlib.sha256(next(pathlib.Path('code').glob('pypdf-*.whl')).read_bytes()).hexdigest() == '50c057d2928b337757944aff50d9da4f72666381f9f94f3684f490f1380bd3f7'"
ENV HOME=/tmp
USER 10001:10001
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 CMD ["python3","-IB","-c","import http.client; c=http.client.HTTPConnection('127.0.0.1',8080,timeout=3); c.request('GET','/healthz'); raise SystemExit(c.getresponse().status!=200)"]
CMD ["python3","-IB","/app/code/store.py"]
