# Local datasets

This public repository intentionally contains no downloaded ocean products, browser profiles, instrument caches, model weights, or credentials.

The API can use its deterministic fixture for software verification. Real-data views require the operator to obtain appropriately licensed Copernicus Marine and other source products, then register local files with `OCEANLENS_DATASET_PATH` and (optionally) `OCEANLENS_ARGO_PATH`. See the root README and the download scripts for the expected formats. Keep all downloaded files under this ignored `data/` directory or another private path.

Do not commit credentials, source data with restricted redistribution terms, or runtime caches.
