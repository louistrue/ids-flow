#!/usr/bin/env bash
# Fetch the official buildingSMART IDS samples and the schemas to validate against.
#   scripts/fetch-ids-corpus.sh <folder>
# Leaves the samples in <folder>/ids/Documentation and the schema in <folder>/xsd/ids.xsd.
set -euo pipefail

commit=870f9c4e6e8f414e737b4d84ca1aa9b46fc6c8f3
folder=${1:?Usage: fetch-ids-corpus.sh <folder>}

git init -q "$folder/ids"
git -C "$folder/ids" fetch -q --depth 1 https://github.com/buildingSMART/IDS.git "$commit"
git -C "$folder/ids" checkout -q FETCH_HEAD

mkdir -p "$folder/xsd"
cp "$folder/ids/Schema/ids.xsd" "$folder/xsd/"
for file in XMLSchema.xsd xml.xsd XMLSchema.dtd datatypes.dtd; do
  curl -fsSL --retry 5 --retry-all-errors -o "$folder/xsd/$file" "https://www.w3.org/2001/$file"
done
# xmllint runs offline: point the imports at the files next to ids.xsd.
sed -i.bak -E 's#schemaLocation="https?://www.w3.org/2001/#schemaLocation="#g' "$folder/xsd/ids.xsd" "$folder/xsd/XMLSchema.xsd"
rm "$folder"/xsd/*.bak
