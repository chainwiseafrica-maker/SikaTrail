# SikaTrail

SikaTrail combines a Soroban smart-contract workspace with an Astro frontend.

## Project structure

```text
contracts/       Soroban smart-contract crates
src/             Astro frontend source
public/          Static frontend assets
packages/        Generated or shared contract TypeScript clients
```

## Soroban contracts

Build all contracts:

```sh
stellar contract build
```

Run host-side tests:

```sh
cargo test
```

Build one contract:

```sh
stellar contract build --package <contract-name>
```

## Astro frontend

Install dependencies and start the development server:

```sh
npm install
npm run dev
```

Useful commands:

```sh
npm run dev       # Start the local development server
npm run build     # Build the frontend
npm run preview   # Preview the production build
```

See https://docs.astro.build for Astro documentation.
