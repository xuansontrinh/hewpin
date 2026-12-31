check_release_tag() {
  local ref=$1 sha=$2 tags target
  tags=$(git ls-remote origin "$ref" "$ref^{}") || return
  # https://git-scm.com/docs/git-ls-remote#_output — compare annotated tags by their peeled target.
  target=$(awk -v ref="$ref" '$2 == ref {tag=$1} $2 == ref "^{}" {peeled=$1} END {print peeled ? peeled : tag}' <<< "$tags") || return
  if [ -n "$target" ] && [ "$target" != "$sha" ]; then
    echo "::error::Remote tag ${ref#refs/tags/} points at $target, not $sha. Preserve it and choose a different version." >&2
    return 1
  fi
  printf '%s' "$target"
}
