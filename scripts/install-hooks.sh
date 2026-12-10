#!/bin/sh
# Instala el hook pre-commit: ejecuta lint, typecheck y tests.
set -e

root="$(git rev-parse --show-toplevel)"
hook="$root/.git/hooks/pre-commit"

cat > "$hook" <<'EOF'
#!/bin/sh
# Instalado por scripts/install-hooks.sh
set -e
echo "pre-commit: npm run lint"
npm run lint
echo "pre-commit: npm run typecheck"
npm run typecheck
echo "pre-commit: npm test"
npm test
EOF

chmod +x "$hook"
echo "Hook instalado en $hook"
