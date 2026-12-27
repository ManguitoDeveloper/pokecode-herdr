#!/bin/zsh
exec /bin/zsh -lic 'exec node "$0"' "$(dirname "$0")/pokecoded.mjs"
