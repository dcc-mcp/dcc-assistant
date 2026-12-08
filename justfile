install:
    npm ci --ignore-scripts

build:
    npm run build

test:
    npm test

validate: install
    npm run validate

smoke:
    npm run smoke
