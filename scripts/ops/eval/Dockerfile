# syntax=docker/dockerfile:1.29@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

# Eval trial image. Build context: `repo/` (the repository copy at the base commit, repo-copy.mjs) and `runner/` (the
# runner files). The default Node pin is the app Dockerfile pin (a test binds them); `build` passes the pin of the base
# copy's app Dockerfile as NODE_IMAGE.
ARG NODE_IMAGE=node:26.14.0-trixie-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389

FROM ${NODE_IMAGE}
ARG CLAUDE_CODE_VERSION
ARG INSTALL_COMMAND
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates git \
  && rm -rf /var/lib/apt/lists/*
# pnpm at the copy's packageManager version and the Claude Code CLI at the build argument version, both global and
# outside the repository dependencies.
COPY repo/package.json /tmp/eval-package.json
RUN npm install --global \
    "$(node -p "require('/tmp/eval-package.json').packageManager")" \
    "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
  && npm cache clean --force \
  && rm /tmp/eval-package.json
RUN mkdir -p /work /eval-home /eval-out \
  && chown node:node /work /eval-home /eval-out
COPY --chown=node:node repo/ /work/repo/
COPY runner/ /opt/eval/
USER node
WORKDIR /work/repo
RUN sh -c "${INSTALL_COMMAND}"
