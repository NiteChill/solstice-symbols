#!/bin/sh
# Compiles qml/shaders/*.frag into qml/<name>.qsb (Qt Quick loads only those).
# Uses qsb from qt6-qtshadertools if installed, else the PySide6 copy in
# ~/.cache/solstice-shell/qsb-venv. Run after editing a shader; commit the .qsb too.
set -e
cd "$(dirname "$0")/.."
if command -v qsb >/dev/null 2>&1; then QSB=qsb
elif command -v qsb-qt6 >/dev/null 2>&1; then QSB=qsb-qt6
elif [ -x /usr/lib64/qt6/bin/qsb ]; then QSB=/usr/lib64/qt6/bin/qsb
elif [ -x /usr/lib64/qt6/libexec/qsb ]; then QSB=/usr/lib64/qt6/libexec/qsb
else QSB="$HOME/.cache/solstice-shell/qsb-venv/bin/pyside6-qsb"; fi
for f in qml/shaders/*.frag; do
    [ -e "$f" ] || continue
    "$QSB" --glsl "100 es,120,150" --hlsl 50 --msl 12 -o "qml/$(basename "$f").qsb" "$f"
    echo "built qml/$(basename "$f").qsb"
done
