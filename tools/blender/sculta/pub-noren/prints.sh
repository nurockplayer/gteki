#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: GTEki contributors
set -eu
export MAGICK_THREAD_LIMIT=1
src=$(dirname "$0")
out=${OUT:-.qa/pal-k7-noren}
mkdir -p "$out"
for name in noren chochin; do
  magick -background none -density 192 "MSVG:$src/$name.svg" -resize 50% -depth 8 -strip "PNG24:$out/$name.png"
  magick "$out/$name.png" -resize 50% -strip "PNG24:$out/$name-mobile.png"
done
