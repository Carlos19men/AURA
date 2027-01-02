FROM postgres:17-alpine

ARG PGVECTOR_VERSION=0.8.1

RUN apk add --no-cache --virtual .build build-base \
  && wget -qO- "https://github.com/pgvector/pgvector/archive/refs/tags/v${PGVECTOR_VERSION}.tar.gz" | tar xz -C /tmp \
  && make -C "/tmp/pgvector-${PGVECTOR_VERSION}" with_llvm=no OPTFLAGS="" \
  && make -C "/tmp/pgvector-${PGVECTOR_VERSION}" with_llvm=no install \
  && rm -rf "/tmp/pgvector-${PGVECTOR_VERSION}" \
  && apk del .build
