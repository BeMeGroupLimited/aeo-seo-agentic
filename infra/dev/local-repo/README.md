# Local repository mount point

The dev worker mounts `LOCAL_REPO_DIR` (from `infra/dev/.env`) read-only at `/repos/site`.
When it is unset, this empty folder is mounted instead.
