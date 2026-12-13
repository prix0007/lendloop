# LendLoop n8n on Fly.io. Same pinned image as docker-compose.yml (D19, CC8.1).
# The committed workflows are baked in at /workflows so `scripts/fly-n8n.sh import` can load them.
# No secrets in this image: they come from `fly secrets` at runtime.
FROM n8nio/n8n:2.49.9
COPY --chown=node:node n8n/workflows /workflows
